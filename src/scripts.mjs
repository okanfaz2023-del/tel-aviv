// Finds what could do harm in work that's about to come in: scripts inside Roblox builds, and files
// that control someone's Claude or Codex. It reads the files themselves, so it works without Studio.
// Anything it can't read is reported, never skipped.
import * as zlib from "node:zlib";
import { git } from "./git.mjs";

const limit = 200_000_000;
function lz4(from, size) {
  const to = Buffer.alloc(size);
  let i = 0, o = 0;
  const more = (n) => { if (n === 15) for (let b = 255; b === 255; n += b) { b = from[i++]; if (b === undefined) throw Error("cut off"); } return n; };
  while (i < from.length) {
    const t = from[i++], n = more(t >> 4);
    if (i + n > from.length || o + n > size) throw Error("damaged");
    from.copy(to, o, i, i + n); i += n; o += n;
    if (i >= from.length) break;
    const back = from[i] | (from[i + 1] << 8); i += 2;
    const len = more(t & 15) + 4;
    if (!back || back > o || o + len > size) throw Error("damaged");
    for (let k = 0; k < len; k++, o++) to[o] = to[o - back];
  }
  if (o !== size) throw Error("damaged");
  return to;
}
const unpack = (data, size) => {
  if (data.readUInt32LE(0) !== 0xfd2fb528) return lz4(data, size);
  if (!zlib.zstdDecompressSync) throw Error("needs a newer Node");
  const out = zlib.zstdDecompressSync(data, { maxOutputLength: size });
  if (out.length !== size) throw Error("damaged");
  return out;
};
const reader = (b) => {
  let at = 0;
  const take = (n) => { if (at + n > b.length) throw Error("cut off"); at += n; return b.subarray(at - n, at); };
  const num = () => take(4).readUInt32LE(0), bytes = () => take(num());
  // Numbers are stored a byte column at a time, each as the step from the one before.
  const ids = (n) => { const d = take(n * 4), out = []; let sum = 0; for (let i = 0; i < n; i++) { const v = ((d[i] << 24) | (d[n + i] << 16) | (d[2 * n + i] << 8) | d[3 * n + i]) >>> 0; sum = (sum + ((v >>> 1) ^ -(v & 1))) | 0; out.push(sum); } return out; };
  return { take, num, bytes, ids };
};
const runs = /Script$|^LuaSourceContainer$/;

// Every script in one build: its name, kind and text. Text is null if it's there but can't be read.
export function inside(data, text) {
  const head = data.subarray(0, 8).toString("latin1");
  if (/^<roblox[\s>]/.test(head)) {
    const t = data.toString("utf8"), un = (s) => s.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n) % 0x110000)).replace(/&amp;/g, "&");
    const text = [...t.matchAll(/<\w+\s+name\s*=\s*["']Source["']\s*>([\s\S]*?)<\/\w+>/g)].map((m) => un(m[1]));
    return { scripts: [...t.matchAll(/<Item\s[^>]*class\s*=\s*["'](\w+)["']/g)].filter((m) => runs.test(m[1])).map((m, i) => ({ name: m[1], kind: m[1], source: text[i] ?? "" })), linked: /class\s*=\s*["']PackageLink["']/.test(t) };
  }
  if (head !== "<roblox!") throw Error("not a Roblox build");
  const kinds = new Map(), found = new Map();
  let at = 32, ended = false, linked = false;
  while (!ended) {
    if (at + 16 > data.length) throw Error("cut off");
    const name = data.subarray(at, at + 4).toString("latin1"), packed = data.readUInt32LE(at + 4), size = data.readUInt32LE(at + 8), len = packed || size;
    at += 16;
    if (size > limit || at + len > data.length) throw Error("cut off");
    const raw = data.subarray(at, at + len);
    at += len;
    if (name === "END\0") { ended = true; continue; }
    if (name !== "INST" && name !== "PROP") continue;
    const r = reader(packed ? unpack(raw, size) : raw), id = r.num(), word = r.bytes().toString("utf8");
    if (name === "INST") {
      r.take(1);
      const n = r.num();
      if (kinds.has(id) || n > 5_000_000) throw Error("damaged");
      kinds.set(id, { word, ids: r.ids(n) });
      if (word === "PackageLink" && n) linked = true;
      if (runs.test(word)) for (const x of kinds.get(id).ids) found.set(x, { name: word, kind: word, source: "" });
    } else {
      const k = kinds.get(id);
      if (!k) throw Error("damaged");
      // For finding keys: every piece of text in the build, not only scripts.
      if (text && r.take(1)[0] === 1) { text.push(...k.ids.map(() => r.bytes().toString("utf8"))); continue; }
      if (text || !runs.test(k.word) || !["Name", "Source"].includes(word)) continue;
      // Stored in a way this doesn't know: the text counts as unreadable and is reported.
      if (r.take(1)[0] !== 1) { if (word === "Source") for (const x of k.ids) found.get(x).source = null; continue; }
      for (const x of k.ids) {
        const s = found.get(x), text = r.bytes().toString("utf8");
        if (word === "Name") s.name = text;
        else s.source = s.source ? s.source + "\n" + text : s.source === null ? null : text;
      }
    }
  }
  if (at !== data.length) throw Error("something is hidden after the end");
  return { scripts: [...found.values()], linked };
}

// Honest work has these too, so this is a reason to look, not proof. For one thing, then for several.
const reasons = {
  control: ["can make your Claude or Codex run things on your PC", "can make your Claude or Codex run things on your PC"],
  tells: ["tells your Claude or Codex what to do", "tell your Claude or Codex what to do"],
  opens: ["runs on your PC if someone opens it", "run on your PC if someone opens them"],
  name: ["has a name Windows can mix up with another file", "have names Windows can mix up with other files"],
  closed: ["couldn't be looked into, so there could be scripts hidden in it", "couldn't be looked into, so there could be scripts hidden in them"],
  blank: ["can't be read", "can't be read"],
  linked: ["is linked to a Roblox package, which whoever made it can change later", "are linked to Roblox packages, which whoever made them can change later"],
  outside: ["pulls in code or things from outside your game, which someone can change later", "pull in code or things from outside your game, which someone can change later"],
  load: ["turns text into code and runs it, so what it does can be hidden", "turn text into code and run it, so what they do can be hidden"],
  web: ["can talk to the internet, so it could send things out of your game", "can talk to the internet, so they could send things out of your game"],
  hides: ["is written in a way that hides what it does", "are written in a way that hides what they do"],
};
const signs = {
  outside: /\brequire[\s(]*(?:\d|["'](?:\d|rbx|http))|\brequire\s*\([^)\n]*\.Value\b|\brequire\s*\(\s*tonumber\b|=\s*require\b(?!\s*[("'[])|\bLoadAsset\w*/,
  load: /\bloadstring\b/,
  web: /\bHttpService\b|["']Http|\b(?:Post|Request)Async\b/,
  hides: /\b[gs]etfenv\b|(?:\\(?:\d{2,3}|x[\da-f]{2})){6}/i,
};
// Each sign with the line it's on, so a line that was already in the project isn't brought up again.
// Using the internet is different: once a script does that, only a new way or a new address is news.
function marks(source) {
  const bare = source.replace(/--\[(=*)\[[\s\S]*?\]\1\]/g, " ").replace(/--[^\n]*/g, " "), out = [];
  for (const t of [source, bare]) {
    for (const [why, x] of Object.entries(signs)) {
      if (!x.test(t)) continue;
      const found = why === "web" ? [...t.matchAll(/\bHttpService\b|["']Http\w*|\b(?:Post|Request)Async\b|https?:\/\/[^\s"']+/g)].map((m) => m[0]) : t.split("\n").filter((l) => x.test(l)).map((l) => l.trim());
      out.push(...(found.length ? found : [t]).map((m) => [why, m]));
    }
  }
  // local id = 123456789 ... require(id)
  for (const [line, v] of bare.matchAll(/\brequire\s*\(\s*([A-Za-z_]\w*)\s*\)/g)) {
    const set = new RegExp("\\b" + v + "\\b\\s*(?::[^=\\n]+)?=\\s*(?:0[xX][\\da-fA-F_]{4}|[\\d_]{5}|tonumber\\b)[^\\n]*").exec(bare);
    if (set) out.push(["outside", line + set[0]]);
  }
  return out;
}
export const dangers = (source) => [...new Set(marks(source).map(([why]) => why))];

// What the owner reads is exactly what's there, with tricks that hide text made visible.
export const plain = (t) => t.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, "?").replace(/(?:[ \t]*\n){6,}/g, (m) => "\n\n[" + (m.split("\n").length - 1) + " empty lines]\n\n").replace(/(\S)[ \t]{30,}(?=\S)/g, "$1 [long gap] ");
export const line = (t, n = 70) => { const s = plain(String(t)).replace(/\s+/g, " ").trim() || "no name"; return s.length > n ? s.slice(0, n - 3) + "..." : s; };
const where = { Script: "runs on the server", LocalScript: "runs for each player", ModuleScript: "used by other scripts" };
const count = (n) => (n === 1 ? "1 script" : n + " scripts");
const few = (list, n = 3) => (list.length > n ? list.slice(0, n).join(", ") + " and " + (list.length - n) + " more" : list.length > 1 ? list.slice(0, -1).join(", ") + " and " + list.at(-1) : list[0]);

// things: { label, data } for a build, { label, source } for a script file, { label, why, text } for a file
// that's a reason to look by itself. seen: what was already there, or already said yes to.
export function review(things, seen = new Set()) {
  const has = [], bad = new Map(), text = [], all = new Set();
  const say = (why, who) => bad.set(why, [...new Set([...(bad.get(why) || []), who])]);
  const judge = (x, who, source) => { let hit = false; for (const [why, m] of marks(source)) { const id = x.label + "\0" + why + "\0" + m; all.add(id); if (!seen.has(id)) { say(why, who); hit = true; } } return hit; };
  for (const x of things) {
    const label = line(x.label, 90);
    if (x.why) {
      say(x.why, label);
      text.push("===== " + label + "\n\n" + (x.text === undefined || x.text.includes("\0") ? "[not text, so it can't be shown here]" : plain(x.text)));
      continue;
    }
    if (x.source !== undefined) {
      if (judge(x, label, x.source)) text.push("===== " + label + "\n\n" + plain(x.source));
      continue;
    }
    let got = null;
    try { got = inside(x.data); } catch {}
    if (!got || (x.expect ?? 0) > got.scripts.length) say("closed", label);
    if (!got) continue;
    if (got.linked) say("linked", label);
    if (!got.scripts.length) continue;
    has.push(label + " has " + count(got.scripts.length) + " in it.");
    for (const s of got.scripts) {
      const name = line(s.name);
      if (s.source === null) say("blank", "the script " + name + " in " + label);
      else judge(x, "the script " + name + " in " + label, s.source);
      text.push("===== " + name + ", in " + label + "\n===== " + s.kind + (where[s.kind] ? ", " + where[s.kind] : "") + "\n\n" + (s.source === null ? "[can't be read]" : plain(s.source) || "[empty]"));
    }
  }
  if (!has.length && !bad.size) return all.size ? { warn: "", loud: false, full: "", marks: [...all] } : null;
  let full = text.join("\n\n\n");
  if (full.length > 300000) full = "[Too long to show all of it here. Use see files, or ask your Claude or Codex to read the rest.]\n\n" + full.slice(0, 300000) + "\n\n[cut off here]";
  // Every kind of warning is always shown. Only long lists of names are shortened.
  const warnings = Object.keys(reasons).filter((k) => bad.has(k)).map((k) => "Careful: " + few(bad.get(k)) + " " + reasons[k][bad.get(k).length > 1 ? 1 : 0] + ".");
  return { warn: [...has.slice(0, 3), ...(has.length > 3 ? ["So do " + (has.length - 3) + " more."] : []), ...warnings, bad.size ? "Read it first. Say no if you didn't expect this." : "Read " + (text.length === 1 ? "it" : "them") + " before you say yes."].join("\n"), loud: bad.size > 0, full, marks: [...all] };
}

const builds = /\.rbx[ml]x?$/i, code = /\.luau?$/i;
export const isBuild = (file) => builds.test(file);
export const label = (file) => (/^studio\/.+\.rbxm$/i.test(file) ? file.slice(7, -5) : file);
// Files that act on the computer of whoever gets them, not just in the game.
const reach = (file) => {
  // Windows drops dots and spaces at the end of a name, and knows long names by short ones like CLAUDE~1.
  if (/[:\\\n]|~\d|[. ](?:\/|$)/.test(file)) return "name";
  const f = file.toLowerCase(), last = f.split("/").at(-1);
  if (/^(?:claude(?:\.local)?\.md|agents(?:\.override)?\.md|gemini\.md|\.cursorrules|\.windsurfrules|copilot-instructions\.md)$/.test(last) || /(?:^|\/)\.(?:claude|codex|agents|cursor)\/.*\.(?:md|mdc|txt)$/.test(f)) return "tells";
  if (/(?:^|\/)\.(?:claude|codex|agents|cursor|vscode|devcontainer|husky)\//.test(f) || last === ".mcp.json") return "control";
  if (/\.(?:bat|cmd|ps1|psm1|exe|msi|scr|com|pif|vbs|vbe|jse|wsf|wsh|hta|lnk|url|reg|jar|cpl|dll|application|appref-ms)$/.test(last)) return "opens";
};
async function look(root, commit, files) {
  if (!files.length) return [];
  const all = await git(root, ["cat-file", "--batch"], { input: files.map((f) => commit + ":" + f + "\n").join(""), raw: "bytes" }), out = [];
  let at = 0;
  for (const f of files) {
    const end = all.indexOf(10, at), m = / blob (\d+)$/.exec(all.subarray(at, end).toString());
    at = end + 1;
    if (!m) { out.push([f, null]); continue; }
    out.push([f, all.subarray(at, at + Number(m[1]))]);
    at += Number(m[1]) + 1;
  }
  return out;
}
const thing = (f, data) => { const why = reach(f); return why ? { label: f, why, text: data?.toString("utf8") } : builds.test(f) ? { label: label(f), data } : { label: f, source: data.toString("utf8") }; };
// Everything one change adds or touches, straight from the saved version and not from a folder.
export async function inChange(root, from, to) {
  const list = (...a) => git(root, [...a]).then((x) => x.split("\0").filter(Boolean));
  const files = await list("diff", "--name-only", "--no-renames", "--diff-filter=d", "-z", from, to), mine = files.filter((f) => reach(f) || builds.test(f) || code.test(f)), plainly = mine.filter((f) => !f.includes("\n"));
  const was = new Set((await list("ls-tree", "-r", "--name-only", "-z", from))), low = new Map();
  for (const f of await list("ls-tree", "-r", "--name-only", "-z", to)) low.set(f.toLowerCase(), [...(low.get(f.toLowerCase()) || []), f]);
  const things = [...mine.filter((f) => f.includes("\n")).map((f) => ({ label: f, why: "name" })), ...files.filter((f) => !was.has(f) && low.get(f.toLowerCase())?.length > 1).map((f) => ({ label: f, why: "name" }))];
  for (const [f, data] of await look(root, to, plainly)) things.push(data || reach(f) ? thing(f, data) : { label: label(f), why: "closed" });
  const before = (await look(root, from, plainly.filter((f) => was.has(f) && !reach(f)))).filter(([, d]) => d).map(([f, d]) => thing(f, d));
  const r = review(things, new Set(review(before)?.marks));
  return r?.warn ? r : null;
}
// The same for a script file or folder on its way into Studio.
export function inTree(name, t) {
  const at = name, kids = (t.children || []).flatMap((c) => inTree(at + "/" + c.name, c));
  return [...(t.model ? [{ label: at, data: Buffer.from(t.model, "base64") }] : t.source !== undefined ? [{ label: at, source: t.source }] : []), ...kids];
}
