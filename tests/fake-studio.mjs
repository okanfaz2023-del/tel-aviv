// A pretend Roblox Studio. Each window is a flat list of things and their contents, kept in one file.
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
import { join } from "node:path";
const store = process.env.FAKE_STUDIO, mine = join(process.env.TEL_AVIV_HOME, "studio", "team__game");
const load = () => (existsSync(store) ? JSON.parse(readFileSync(store, "utf8")) : { games: {}, windows: [], log: [] });
const hash = (b64) => createHash("sha256").update(Buffer.from(b64, "base64")).digest("base64");
const T = { inn: "", new: {} };
const key = (p) => p.join("/");
const ops = {
  start: (g, i) => ({ gone: i.paths.map(key).filter((k) => !g[k]), base: [] }),
  set: () => ({}),
  send: (g, i) => ((T.inn = i.first ? i.text : T.inn + i.text), 1),
  offer: (g, i) => { const d = JSON.parse(T.inn), b = d.model || Buffer.from(JSON.stringify(d.tree)).toString("base64"); T.new[key(i.path)] = b; return { new: hash(b), now: g[key(i.path)] && hash(g[key(i.path)]) }; },
  put: (g, i) => ({ hash: hash((g[key(i.path)] = T.new[key(i.path)])) }),
  remove: (g, i) => { const b = g[key(i.path)]; if (b && hash(b) !== i.was) return {}; delete g[key(i.path)]; return { gone: true }; },
  take: (g, i) => { const b = g[key(i.path)]; if (!b) return { none: true }; T.out = b; T.text = ""; return { size: b.length, text: 0, hash: hash(b) }; },
  // Anything here called Folder/Thing is one piece, like the real one.
  look: (g) => String((T.list = JSON.stringify({ list: Object.entries(g).map(([k, v]) => [k.split("/"), hash(v), Buffer.from(v, "base64").length]), missed: 0 })).length),
  grabs: (g, i) => ({ out: i.paths.map((p) => (g[key(p)] ? { data: g[key(p)], hash: hash(g[key(p)]), bytes: Buffer.from(g[key(p)], "base64").length } : { none: true })) }),
  grab: (g, i) => { const b = g[key(i.path)]; if (!b) return { none: true }; T.out = b; return { size: b.length, hash: hash(b), bytes: Buffer.from(b, "base64").length }; },
  back: (g, i) => { const b = JSON.parse(T.inn).model; if (i.deep.length) return { none: true }; if (g[key(i.path)] === b) return { same: true }; g[key(i.path)] = b; return { done: true }; },
  count: (g) => ({ n: Object.keys(g).length }),
  part: (g, i) => T[i.name].slice(i.from - 1, i.to),
  left: (g, i) => ({ list: [...i.known.filter((k) => g[key(k.path)] && hash(g[key(k.path)]) !== k.was).map((k) => key(k.path)), ...Object.keys(g).filter((k) => !i.paths.some((p) => key(p) === k))] }),
};
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line); if (m.id === undefined) return;
  const say = (x) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: x }) + "\n"), text = (t) => say({ content: [{ type: "text", text: typeof t === "string" ? t : JSON.stringify(t) }] });
  if (m.method !== "tools/call") return say({});
  const { name, arguments: a } = m.params, all = load();
  if (name === "list_roblox_studios") return text({ studios: [...(existsSync(mine) ? readdirSync(mine).filter((f) => f.endsWith(".rbxlx")).map((file) => ({ id: file, file, mode: "Edit", persistedToCloud: false })) : []), ...all.windows] });
  const op = /^--(\w+)/.exec(a.code || "")?.[1] || name;
  if (!ops[op]) return all.log.push([a.studio_id, op]), writeFileSync(store, JSON.stringify(all)), text("ok");
  const i = JSON.parse(/local I = read\(\[(=*)\[\n([\s\S]*?)\]\1\]\)/.exec(a.code)[2]), g = (all.games[a.studio_id] ||= {}), r = ops[op](g, i);
  if (["put", "remove", "back"].includes(op)) all.log.push([a.studio_id, op, key(i.path)]);
  if (["put", "remove", "back"].includes(op)) writeFileSync(store, JSON.stringify(all));
  text(r);
}).on("close", () => process.exit(0));
