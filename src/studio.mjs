// Lets a group build one Roblox game together. Everyone works in their own copy in Studio, and
// what they build there becomes ordinary project files: claimed, shared and approved like the rest.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, readdirSync, mkdirSync, statSync, rmSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { need, place, folder, readJson, writeJson, wait, log, Problem } from "./util.mjs";
import { project, mainBranch, fetchRef, unfinished, git } from "./git.mjs";
import { secretText } from "./safety.mjs";
import { appPath, same } from "./tools.mjs";
import { rules, setLive } from "./guard.mjs";
import { popup } from "./popup.mjs";
import { review, inTree } from "./scripts.mjs";

const studioName = "Roblox Studio", dir = "studio";
export const usesStudio = (job) => [...(job.tools || []), ...(job.apps || [])].some((n) => same(n, studioName));
export const hasStudio = () => !!(process.env.TEL_AVIV_TEST_API ? process.env.TEL_AVIV_TEST_STUDIO : appPath(studioName));
const setup = "In Roblox Studio open Assistant, then the ... menu, Manage MCP Servers, and turn on Enable Studio as MCP server.";

// Tests use a pretend Studio, or "real" for the real one.
const practice = () => process.env.TEL_AVIV_TEST_STUDIO !== "real" && process.env.TEL_AVIV_TEST_STUDIO;

// ---- Talking to Studio, through the connection Roblox built into it. No AI is involved, so moving
// even a huge map costs no Claude or Codex usage.
export async function connect() {
  const test = practice();
  const c = test ? spawn(process.execPath, [test], { windowsHide: true }) : spawn("cmd.exe", ["/d", "/c", "cd /d %LOCALAPPDATA%\\Roblox && .\\mcp.bat"], { windowsHide: true });
  let rest = Buffer.alloc(0), id = 0, gone = false;
  const waiting = new Map();
  const end = () => { gone = true; for (const w of waiting.values()) w(null); waiting.clear(); };
  c.on("error", end); c.on("close", end); c.stdin.on("error", () => {}); c.stderr.on("data", () => {});
  c.stdout.on("data", (d) => {
    rest = Buffer.concat([rest, d]);
    for (let i; (i = rest.indexOf(10)) >= 0; rest = rest.subarray(i + 1)) {
      let m; try { m = JSON.parse(rest.subarray(0, i).toString("utf8")); } catch { continue; }
      waiting.get(m.id)?.(m); waiting.delete(m.id);
    }
  });
  const ask = (method, params, ms = 120000) => new Promise((ok, no) => {
    const lost = () => no(new Problem("Roblox Studio stopped answering. " + setup));
    if (gone) return lost();
    const mine = ++id, t = setTimeout(() => { waiting.delete(mine); lost(); }, ms);
    waiting.set(mine, (m) => { clearTimeout(t); m ? ok(m) : lost(); });
    c.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: mine, method, params }) + "\n");
  });
  const call = async (name, args) => {
    const m = await ask("tools/call", { name, arguments: args });
    const text = (m.result?.content || []).map((x) => x.text || "").join("\n");
    if (m.error || m.result?.isError) { log("studio", name, text || JSON.stringify(m.error)); throw new Problem("Roblox Studio said: " + (/TELAVIV:(.*)/.exec(text)?.[1] || text || m.error.message).slice(0, 400)); }
    return text;
  };
  try {
    await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "tel-aviv", version: "1" } }, 20000);
    c.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  } catch (e) { c.kill(); throw e; }
  return { call, studios: async () => JSON.parse(await call("list_roblox_studios", {})).studios || [], close: () => { c.stdin.end(); setTimeout(() => c.kill(), 500).unref(); } };
}

// Runs in Studio. Everything sent in is data inside a long string, never code.
const lua = `
local SS, ES, HS = game:GetService("SerializationService"), game:GetService("EncodingService"), game:GetService("HttpService")
shared.telaviv = shared.telaviv or { inn = {}, new = {} }
local T = shared.telaviv
local function fail(t) error("TELAVIV:" .. t, 0) end
local function pack(i) return SS:SerializeInstancesAsync({ i }) end
local function hash(b) return buffer.tostring(ES:Base64Encode(ES:ComputeBufferHash(b, Enum.HashAlgorithm.Sha256))) end
local function kids(at, name) local out = {} for _, c in at:GetChildren() do if c.Name == name then table.insert(out, c) end end return out end
local function find(path, make)
  local at = game
  for n, name in path do
    local found = kids(at, name)
    if #found > 1 then fail("there are " .. #found .. " things called " .. name .. " in " .. at:GetFullName() .. ". Give each its own name first.") end
    local nxt = found[1]
    if n == 1 and not nxt then local ok, s = pcall(game.GetService, game, name) nxt = ok and s or nil end
    if not nxt then
      if not make or n == 1 then return nil end
      nxt = Instance.new("Folder") nxt.Name = name nxt.Parent = at
    end
    at = nxt
  end
  return at
end
local function read(s) return HS:JSONDecode(s) end
local function answer(t) return HS:JSONEncode(t) end
`;
// Plain letters only, so nothing can be split in half, and no end mark the text itself contains.
export const plain = (x) => JSON.stringify(x).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
const long = (s) => { let eq = ""; while ((s + "]").includes("]" + eq + "]")) eq += "="; return "[" + eq + "[\n" + s + "]" + eq + "]"; };
export const run = (s, id, op, input, code) => s.call("execute_luau", { code: "--" + op + "\n" + lua + "local I = read(" + long(plain(input)) + ")\n" + code, datamodel_type: "Edit", studio_id: id });
export const ask = async (...a) => JSON.parse(await run(...a));

// Hands one thing to Studio without putting it in the game yet, and says how it compares.
async function offer(s, id, piece) {
  const text = plain(piece.tree ? { tree: piece.tree } : { model: piece.data.toString("base64") }), size = 2_000_000;
  for (let i = 0; i < text.length; i += size)
    await run(s, id, "send", { first: !i, text: text.slice(i, i + size) }, "if I.first then T.inn = {} end table.insert(T.inn, I.text) return 1");
  return ask(s, id, "offer", { path: piece.path }, `
    local d = read(table.concat(T.inn)) T.inn = {}
    local function model(b) local l = SS:DeserializeInstancesAsync(ES:Base64Decode(buffer.fromstring(b))) if #l ~= 1 then fail("a saved file holds " .. #l .. " things instead of one") end return l[1] end
    local function build(t)
      local i if t.model then i = model(t.model) else i = Instance.new(t.class) end
      i.Name = t.name
      if t.source then i.Source = t.source end
      for k, v in t.props or {} do local ok = pcall(function() i[k] = v end) if not ok then fail(t.name .. "'s setting " .. k .. " can't be set") end end
      for _, c in t.children or {} do build(c).Parent = i end
      return i
    end
    local i if d.tree then i = build(d.tree) else i = model(d.model) end
    i.Name = I.path[#I.path]
    T.new[table.concat(I.path, "/")] = i
    local now = find(I.path)
    local n = i:IsA("LuaSourceContainer") and 1 or 0
    for _, x in i:GetDescendants() do if x:IsA("LuaSourceContainer") then n += 1 end end
    return answer({ new = hash(pack(i)), now = now and hash(pack(now)) or nil, scripts = n })`);
}
const putIn = (s, id, path) => ask(s, id, "put", { path }, `
    local key = table.concat(I.path, "/")
    local i, old = T.new[key], find(I.path)
    T.new[key] = nil
    local parent = table.clone(I.path) table.remove(parent)
    local at = find(parent, true)
    if old then old.Parent = nil end
    i.Parent = at
    return answer({ hash = hash(pack(i)) })`);
// Reads something out of Studio, exactly as it is. Changes nothing.
async function takeOut(s, id, path) {
  const r = await ask(s, id, "take", { path }, `
    local i = find(I.path)
    if not i then return answer({ none = true }) end
    local ok, b = pcall(pack, i)
    if not ok then fail(i.Name .. " can't be saved as a file (" .. tostring(b) .. ")") end
    T.out = buffer.tostring(ES:Base64Encode(b))
    local text = {}
    local function look(x) if x:IsA("LuaSourceContainer") then table.insert(text, x.Source) elseif x:IsA("StringValue") then table.insert(text, x.Value) end end
    look(i) for _, x in i:GetDescendants() do look(x) end
    T.text = table.concat(text, "\\n")
    return answer({ size = #T.out, text = #T.text, hash = hash(b), class = i.ClassName })`);
  if (r.none) return null;
  // Studio cuts an answer off at 100,000 letters.
  const all = async (name, size) => { let out = ""; for (let i = 0; i < size; i += 90000) out += await run(s, id, "part", { name, from: i + 1, to: i + 90000 }, "return string.sub(T[I.name], I.from, I.to)"); return out; };
  const data = Buffer.from(await all("out", r.size), "base64");
  need(createHash("sha256").update(data).digest("base64") === r.hash, path.join("/") + " didn't come out of Studio in one piece. Try again.");
  // Text is fetched as base64 so that no letter in a script gets lost on the way.
  let text = "";
  if (r.text) { const n = Number(await run(s, id, "pack", {}, `T.text = buffer.tostring(ES:Base64Encode(buffer.fromstring(T.text))) return tostring(#T.text)`)); text = Buffer.from(await all("text", n), "base64").toString("utf8"); }
  return { data, hash: r.hash, text };
}

// ---- What the project holds
export const services = ["Workspace", "ReplicatedStorage", "ReplicatedFirst", "ServerStorage", "ServerScriptService", "StarterGui", "StarterPack", "StarterPlayer", "Lighting", "SoundService", "MaterialService", "TextChatService", "Teams"];
const fixed = (path) => path.length === 1 || (path.length === 2 && path[0] === "StarterPlayer" && /^Starter(Player|Character)Scripts$/.test(path[1]));
const key = (path) => path.join("/"), under = (a, b) => a.length <= b.length && a.every((x, i) => x === b[i]);

// Code goes where default.project.json says, by the same file names Rojo uses. Rojo itself isn't needed.
function readCode(root) {
  const map = readJson(join(root, "default.project.json"), null), pieces = [], settings = [], skipped = [];
  if (!map?.tree) return { pieces, settings, skipped };
  const modern = map.emitLegacyScripts === false;
  const script = (name, file, kind) => ({ name, source: readFileSync(file, "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n"), ...(kind === "server" ? { class: "Script", props: modern ? { RunContext: "Server" } : undefined } : kind === "client" ? { class: modern ? "Script" : "LocalScript", props: modern ? { RunContext: "Client" } : undefined } : { class: "ModuleScript" }) });
  const code = /^(.+?)(?:\.(server|client))?\.luau?$/;
  const walk = (file, name) => {
    if (!statSync(file).isDirectory()) {
      const f = basename(file), m = code.exec(f);
      if (m) return script(name ?? m[1], file, m[2]);
      if (/\.rbxm$/i.test(f)) return { name: name ?? f.slice(0, -5), model: readFileSync(file).toString("base64") };
      if (/\.txt$/i.test(f)) return { name: name ?? f.slice(0, -4), class: "StringValue", props: { Value: readFileSync(file, "utf8").replace(/\r\n/g, "\n") } };
      if (/\.(json|toml|csv|rbxmx|ya?ml)$/i.test(f)) skipped.push(relative(root, file).replaceAll("\\", "/"));
      return null;
    }
    const all = readdirSync(file).filter((f) => !f.startsWith(".")).sort(), first = all.find((f) => /^init(\.(server|client))?\.luau?$/.test(f));
    const me = first ? script(name ?? basename(file), join(file, first), code.exec(first)[2]) : { name: name ?? basename(file), class: "Folder" };
    return { ...me, children: all.filter((f) => f !== first).map((f) => walk(join(file, f))).filter(Boolean) };
  };
  const node = (n, name) => {
    let me = { name, class: n.$className || "Folder" };
    if (n.$path) {
      const file = join(root, typeof n.$path === "string" ? n.$path : n.$path.optional || "");
      need(!relative(root, file).startsWith("..") && existsSync(file), "default.project.json points at " + file + ", which isn't in the project.");
      me = walk(file, name);
      need(me, "default.project.json points at a kind of file Tel Aviv can't put in Studio: " + file);
    }
    const kids = Object.entries(n).filter(([k]) => !k.startsWith("$")).map(([k, v]) => node(v, k));
    return { ...me, props: { ...me.props, ...n.$properties }, children: [...(me.children || []), ...kids] };
  };
  const visit = (n, path) => {
    for (const [k, v] of Object.entries(n)) if (!k.startsWith("$") && v && typeof v === "object") {
      const at = [...path, k];
      if (!services.includes(at[0])) { if (v.$properties) settings.push({ path: at, props: v.$properties }); continue; }
      if (fixed(at) && !v.$path) {
        if (v.$properties) settings.push({ path: at, props: v.$properties });
        visit(v, at);
      } else if (fixed(at)) for (const c of node(v, k).children) pieces.push({ path: [...at, c.name], tree: c, code: true });
      else pieces.push({ path: at, tree: node(v, k), code: true });
    }
  };
  visit(map.tree, []);
  return { pieces, settings, skipped };
}
function readBuilt(root) {
  const out = [], top = join(root, dir);
  const visit = (at, path) => {
    for (const f of readdirSync(at, { withFileTypes: true }))
      if (f.isDirectory()) visit(join(at, f.name), [...path, f.name]);
      else if (/\.rbxm$/i.test(f.name)) out.push({ path: [...path, f.name.slice(0, -5)], file: join(at, f.name) });
  };
  if (existsSync(top)) visit(top, []);
  return out.filter((p) => services.includes(p.path[0]) && p.path.length > 1).sort((a, b) => a.path.length - b.path.length || key(a.path).localeCompare(key(b.path)));
}
const stamp = (p) => createHash("sha256").update(p.tree ? JSON.stringify(p.tree) : p.data).digest("hex");

// ---- This person's own copy
const copyName = (repo, job) => "telaviv-" + repo.split("/")[1].replace(/[^\w-]/g, "_") + (job ? "-job-" + job : "") + ".rbxlx";
const spot = (repo, job) => { const d = folder("studio", repo.replace("/", "__")); return { file: join(d, copyName(repo, job)), notes: join(d, copyName(repo, job) + ".json") }; };
// Only ever the window holding this exact file. Anything that lives on Roblox is somebody's real game.
const ours = async (s, file) => {
  const all = (await s.studios()).filter((x) => !x.persistedToCloud && !x.placeId && x.file && basename(x.file) === basename(file));
  need(all.length < 2, "Your Tel Aviv copy is open in two Studio windows. Close one, then try again.");
  return all[0]?.id;
};

// Puts pieces into one open Studio. Something changed there and not saved yet is never replaced.
async function bring(s, id, pieces, known, { fresh = false, replace = [] } = {}) {
  const put = [], kept = [];
  for (const p of pieces) {
    if (p.file) p.data = readFileSync(p.file);
    const k = key(p.path), was = known[k], mark = stamp(p);
    if (!fresh && was?.file === mark && !replace.includes(k)) continue;
    const r = await offer(s, id, p);
    if (r.now === r.new) known[k] = { file: mark, studio: r.now };
    else if (r.now && !fresh && r.now !== was?.studio && !replace.includes(k)) kept.push(k);
    else {
      known[k] = { file: mark, studio: (await putIn(s, id, p.path)).hash };
      put.push(k);
    }
  }
  return { put, kept };
}

export async function openCopy(root, repo, { job, started = () => {}, patience = 60 } = {}) {
  const exe = practice() || appPath(studioName);
  need(exe, "Roblox Studio isn't installed on this computer.");
  const { file, notes } = spot(repo, job), code = readCode(root), built = readBuilt(root), fresh = !existsSync(notes);
  if (!existsSync(file)) writeFileSync(file, '<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" version="4">\n</roblox>\n');
  const s = await connect();
  try {
    let id = await ours(s, file);
    if (!id) {
      const child = practice() ? null : spawn(exe, [file], { detached: true, stdio: "ignore" });
      child?.on("error", () => {}).unref();
      if (child) started(child.pid);
      for (let i = 0; i < patience && !id; i++) { await wait(practice() ? 50 : 2000); id = await ours(s, file); }
      need(id, "Roblox Studio is still opening, or isn't letting Claude and Codex in. Try again in half a minute. If it still doesn't work: " + setup);
    }
    const old = fresh ? {} : readJson(notes, {}), known = old.parts || {};
    // If Studio was closed without saving, some of it may not be there any more.
    const now = await ask(s, id, "start", { paths: Object.keys(known).map((k) => k.split("/")), services }, `
      T.new = {}
      local gone, base = {}, {}
      for _, p in I.paths do if not find(p) then table.insert(gone, table.concat(p, "/")) end end
      for _, x in I.services do local ok, at = pcall(game.GetService, game, x) if ok and at then for _, c in at:GetChildren() do table.insert(base, x .. "/" .. c.Name) end end end
      return answer({ gone = gone, base = base, n = 0 })`);
    for (const k of Object.values(now.gone)) delete known[k];
    const base = old.base || Object.values(now.base);
    if (fresh) for (const x of code.settings) await ask(s, id, "set", x, `local at = find(I.path) for k, v in I.props do pcall(function() at[k] = v end) end return "{}"`);
    const pieces = [...code.pieces, ...built], r = await bring(s, id, pieces, known, { fresh });
    // Something the team took out of the project goes from here too, unless it was changed here.
    const removed = [], names = new Set(pieces.map((p) => key(p.path)));
    for (const k of Object.keys(known)) if (!names.has(k)) {
      const gone = await ask(s, id, "remove", { path: k.split("/"), was: known[k].studio }, `local i = find(I.path) if not i then return '{"gone":true}' end if hash(pack(i)) ~= I.was then return "{}" end i.Parent = nil return '{"gone":true}'`);
      if (gone.gone) { delete known[k]; removed.push(k); } else r.kept.push(k);
    }
    writeJson(notes, { parts: known, base });
    await s.call("save_place", { studio_id: id }).catch((e) => log("studio", e.message));
    return { id, name: basename(file), put_in: r.put, taken_out: removed, kept: r.kept, skipped: code.skipped };
  } finally { s.close(); }
}

const clean = (x) => {
  const path = String(x).replace(/^game[./]/, "").replace(/^studio\//, "").replace(/\.rbxm$/i, "").split(/[\\/]/).filter(Boolean);
  const p = path.length === 1 ? path[0].split(".") : path;
  need(services.includes(p[0]) && !fixed(p), x + " can't be saved by itself. Name the things inside it, like Workspace/Map/Tower.");
  for (const n of p) need(!/[<>:"|?*\u0000-\u001f]/.test(n) && !/^\.+$|[. ]$/.test(n) && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n), 'Rename "' + n + '" in Studio first. Windows can\'t have a file with that name.');
  return p;
};

// Saves things built in Studio as files in the project.
export async function saveParts(root, repo, parts, { job, game = false } = {}) {
  const { file, notes } = spot(repo, job), code = readCode(root).pieces, built = readBuilt(root);
  let paths = [...new Map(parts.map(clean).map((p) => [key(p), p])).values()];
  // A job's AI often names the folder as well as the thing it put inside. The smaller one is what it made,
  // and anything else in that folder is caught by leftBehind.
  if (job) paths = paths.filter((p) => !code.some((x) => under(x.path, p) || under(p, x.path)) && ![...built.map((b) => b.path), ...paths].some((b) => key(b) !== key(p) && under(p, b)));
  if (job && !paths.length) return { saved: [] };
  need(paths.length, "Say what to save, like Workspace/Map/Tower.");
  for (const p of paths) {
    const c = code.find((x) => under(x.path, p) || under(p, x.path));
    need(!c, key(p) + " is code that lives in the project's files. Change it there instead.");
    const o = [...built.map((b) => b.path), ...paths].find((b) => key(b) !== key(p) && (under(b, p) || under(p, b)));
    need(!o, key(p) + " overlaps with " + key(o || []) + ", which is saved on its own. Save that one, or something beside it.");
  }
  const s = await connect();
  try {
    let id = await ours(s, file), from = basename(file), list = notes;
    const live = job ? null : (await rules(repo)).live;
    if (live) [id, from, list] = [(await liveWindow(s, live)).id, live.name, join(dirname(notes), "live-" + live.id + ".json")];
    else if (game) {
      const real = await realGame(s, repo);
      [id, from, list] = [real.id, real.name, real.notes];
    }
    need(id, "Your Tel Aviv copy isn't open in Studio. Call studio_open first.");
    const all = readJson(list, {}), known = all.parts || {}, got = [];
    // Read everything first, so that one problem doesn't leave half of it saved.
    for (const p of paths) {
      const r = await takeOut(s, id, p);
      need(r, key(p) + " isn't in " + from + ".");
      need(!secretText(r.text), key(p) + " has what looks like a real key or token in one of its scripts. Take it out first.");
      got.push([p, r]);
    }
    for (const [p, r] of got) {
      const to = join(root, dir, ...p) + ".rbxm";
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, r.data);
      known[key(p)] = { file: stamp({ data: r.data }), studio: r.hash };
    }
    writeJson(list, { ...all, parts: known });
    return { saved: got.map(([p]) => dir + "/" + key(p) + ".rbxm"), from };
  } finally { s.close(); }
}

// Things in the copy that the project doesn't have yet, so nothing built is quietly left behind.
export async function leftBehind(root, repo, job) {
  const { file, notes } = spot(repo, job);
  if (!existsSync(file) || (!process.env.TEL_AVIV_TEST_STUDIO && process.env.TEL_AVIV_TEST_API)) return [];
  const s = await connect().catch(() => null);
  try {
    const id = s && (await ours(s, file));
    if (!id) return [];
    const { parts: known = {}, base = [] } = readJson(notes, {}), paths = [...readCode(root).pieces, ...readBuilt(root)].map((p) => p.path);
    return (await ask(s, id, "left", { known: Object.entries(known).map(([k, v]) => ({ path: k.split("/"), was: v.studio })), paths, base, services }, `
      local out, have = {}, {}
      for _, p in I.paths do local t = "" for n, x in p do t ..= (n > 1 and "/" or "") .. x have[t] = have[t] or (n == #p and "all" or "part") end end
      for _, k in I.known do local i = find(k.path) if i and hash(pack(i)) ~= k.was then table.insert(out, table.concat(k.path, "/")) end end
      local function look(at, name, deep)
        for _, c in at:GetChildren() do
          local n = name .. "/" .. c.Name
          if c:IsA("Terrain") then if c:CountCells() > 0 then table.insert(out, n) end
          elseif c:IsA("Camera") or c.ClassName == "StarterPlayerScripts" or c.ClassName == "StarterCharacterScripts" or not c.Archivable then
          elseif have[n] == "part" and deep < 20 then look(c, n, deep + 1)
          elseif not have[n] and not table.find(I.base, n) then table.insert(out, n) end
          if #out >= 30 then return end
        end
      end
      for _, x in I.services do local ok, at = pcall(game.GetService, game, x) if ok and at then look(at, x, 1) end end
      return answer({ list = out, n = #out })`)).list || [];
  } catch (e) { log("studio", e.message); return []; } finally { s?.close(); }
}

// ---- The owner's real game
async function realGame(s, repo, missing = "Open the real game in Roblox Studio first.") {
  need((await rules(repo)).mine, "Only the project's owner can use the real game for this.");
  const all = (await s.studios()).filter((x) => x.persistedToCloud || x.placeId);
  need(all.length, missing);
  need(all.length === 1, "More than one game is open in Studio: " + all.map((x) => x.name || x.placeId).join(", ") + ". Leave only the right one open.");
  need(!/play/i.test(all[0].mode || ""), "Stop the playtest in Studio first.");
  return { id: all[0].id, name: all[0].name || "game " + all[0].placeId, notes: join(folder("studio", repo.replace("/", "__")), "game-" + String(all[0].placeId).replace(/\W/g, "") + ".json") };
}

// ---- Everyone in one shared game, live. Only for a project whose owner picked that.
export async function liveWindow(s, live) {
  const all = (await s.studios()).filter((x) => String(x.placeId) === live.id);
  need(all.length, 'This project builds live in "' + live.name + '" (place ' + live.id + "). Open that game in Roblox Studio first. If it isn't in the list there, its owner has to give this person edit access on Roblox.");
  need(all.length === 1, '"' + live.name + '" is open in two Studio windows. Close one, then try again.');
  need(!/play/i.test(all[0].mode || ""), "Stop the playtest in Studio first.");
  return all[0];
}
const openLive = async (live) => { const s = await connect(); try { return { id: (await liveWindow(s, live)).id, name: live.name, place: live.id, live: true, skipped: [] }; } finally { s.close(); } };
// A job waits here until the person has the game open. Nothing is running yet, so waiting costs nothing.
export async function waitForLive(repo, { stopped = () => false, tries = 200 } = {}) {
  const { live } = await rules(repo);
  for (let i = 0; live; i++) {
    try { return await openLive(live); } catch (e) { if (!(e instanceof Problem) || i >= tries || stopped()) throw e; }
    await wait(practice() ? 50 : 3000);
  }
  return null;
}
export const whereTo = async (path) => { const { live } = await rules((await project(path)).repo); return live ? 'live in "' + live.name + '". Call studio_open if you haven\'t' : "own copy, never the real game"; };

// The owner picks the game by having it open. A game they protect with own copies can never be picked.
const newGame = "There's no game on Roblox open in Studio yet. 1. In Roblox Studio, start a new game. 2. File, then Publish to Roblox. 3. Turn on Team Create and add their friends with edit access. 4. Leave it open and try this again.";
export async function goLive(root, repo, click = popup) {
  need((await rules(repo)).mine, "Only the project's owner can change this.");
  need(!readCode(root).pieces.length, "This project keeps its scripts as files, so it stays on own copies. Live is for a game that's built entirely in Studio. Start a new project for that.");
  const s = await connect();
  try {
    const game = await realGame(s, repo, newGame), all = (await s.studios()).find((x) => x.id === game.id), id = String(all.placeId || "");
    need(/^[1-9]\d*$/.test(id), newGame);
    const held = folder("studio");
    need(!readdirSync(held).some((d) => existsSync(join(held, d, basename(game.notes)))), game.name + " is a game you've kept safe with own copies, so it can't be opened up like this. Make a new game for building live.");
    const { n } = await ask(s, game.id, "count", { services }, `local n = 0 for _, x in I.services do local ok, at = pcall(game.GetService, game, x) if ok and at then n += #at:GetDescendants() end end return answer({ n = n })`);
    const big = n > 500;
    const r = await click({
      from: "build live together", title: "Everyone builds live in " + game.name + "?",
      body: "It has " + n.toLocaleString("en-US") + " things in it. Friends and their AIs change this game directly, and you don't OK anything first.",
      uses: "You still choose who can open it, on Roblox.",
      warn: (big ? "This looks like a game someone has put work into. " : "") + "Anyone you give edit access can change or delete all of it. Don't pick a game you'd hate to lose.",
      buttons: [{ text: "Build live here", value: "yes", main: !big }, { text: "Not this game", value: "no", main: big }],
    });
    if (r !== "yes") return { live: false };
    need((await s.studios()).some((x) => x.id === game.id && String(x.placeId) === id), "A different game is open now, so nothing was changed. Try again.");
    await setLive(repo, { id, name: game.name });
    return { live: true, name: game.name };
  } finally { s.close(); }
}

// Puts the team's approved version into the real game: only for the owner, only after a real click
// that shows what changes, and with a copy of everything it replaces.
export async function toGame(path, click = popup) {
  const { root, repo } = await project(path);
  need(!(await rules(repo)).live, "Everyone builds live in one game on this project, so it's already there.");
  const main = await fetchRef(root, "refs/heads/" + (await mainBranch(root)));
  need((await git(root, ["rev-parse", "HEAD"])) === main && !(await unfinished(root, main)).length, "Only work that's in the project can go into the real game. Share this folder's work and call get_latest first.");
  const s = await connect();
  try {
    const game = await realGame(s, repo), told = readJson(game.notes, {}), known = told.parts || {}, pieces = [...readCode(root).pieces, ...readBuilt(root)], todo = [], changed = [];
    for (const p of pieces) {
      if (p.file) p.data = readFileSync(p.file);
      const k = key(p.path), r = await offer(s, game.id, p);
      if (r.now === r.new) known[k] = { file: stamp(p), studio: r.now };
      // Built on in the real game since it was last saved from there or put in: that's newer work.
      else if (r.now && known[k] && r.now !== known[k].studio) changed.push(k);
      else todo.push({ ...p, k, now: r.now, scripts: r.scripts });
    }
    writeJson(game.notes, { ...told, parts: known });
    if (!todo.length) return { put_in: [], changed_in_game: changed, note: changed.length ? "" : "The real game already has everything." };
    const over = todo.filter((x) => x.now), line = (x) => "- " + x.k;
    // Studio's own count is checked too, so a build can't look empty here and not be.
    const found = review(todo.flatMap((x) => (x.tree ? inTree(x.k, x.tree) : [{ label: x.k, data: x.data, expect: x.scripts }])), new Set(told.seen));
    const r = await click({
      from: "your real game", title: "Put the team's approved work into " + game.name + "?",
      body: todo.slice(0, 7).map((x) => (x.now ? "replaces " : "adds ") + x.k).join("\n") + (todo.length > 7 ? "\nand " + (todo.length - 7) + " more" : ""),
      uses: "Players won't see it until you publish." + (over.length ? " A copy of what it replaces is kept on this computer." : ""),
      warn: [found?.warn, changed.length && "Left alone, because it was changed in the real game: " + changed.join(", ")].filter(Boolean).join("\n"), loud: found?.loud,
      full: todo.map(line).join("\n") + (found?.full ? "\n\n\n" + found.full : ""), read: found?.warn ? "Read what's inside" : "See everything",
      buttons: [{ text: "Put it in", value: "yes", main: !found?.loud }, { text: "Not now", value: "no", main: found?.loud }],
    });
    if (r !== "yes") return { put_in: [], note: "The user didn't click put it in, so the real game wasn't changed." };
    told.seen = [...new Set([...(told.seen || []), ...(found?.marks || [])])].slice(-5000);
    const safe = folder("safe", "studio-" + repo.replace("/", "__"), new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")), put = [];
    for (const x of over) {
      const old = await takeOut(s, game.id, x.path);
      need(old?.hash === x.now, x.k + " changed while you were deciding, so nothing was put in. Try again.");
      mkdirSync(dirname(join(safe, ...x.path)), { recursive: true });
      writeFileSync(join(safe, ...x.path) + ".rbxm", old.data);
    }
    for (const x of todo) {
      const r = await offer(s, game.id, x);
      if (r.now !== x.now) { changed.push(x.k); continue; }
      known[x.k] = { file: stamp(x), studio: (await putIn(s, game.id, x.path)).hash };
      put.push(x.k);
      writeJson(game.notes, { ...told, parts: known });
    }
    return { put_in: put, changed_in_game: changed, backup: over.length ? safe : undefined, note: "It's in " + game.name + " in Studio but not published. Ask the user to look and playtest first. Ctrl+Z in Studio takes it back out." };
  } finally { s.close(); }
}

export const openFor = async (path, { go_live } = {}) => {
  const { root, repo } = await project(path);
  if (go_live === false) await setLive(repo, null);
  else if (go_live && !(await rules(repo)).live && !(await goLive(root, repo)).live) return { live: false, note: "The user didn't click build live here, so nothing was changed." };
  const { live } = await rules(repo);
  if (live) {
    const g = await openLive(live), left = await leftBehind(root, repo);
    return {
      studio: g.name, place: g.place, live: true,
      how: "Everyone is building in this one game right now, so what you change, they see straight away. Work only in this game, and only on what you claimed: scripts and parts alike, as studio/Workspace/Map/Tower or studio/ServerScriptService/Shop. Claim small. Keep scripts in the game, not in project files. Read a script again right before you change it, and change only the lines you need. Never delete, move, rename or replace anything else, never clear a whole folder, and never publish or go back to an older version. Call release as soon as the piece is done, so others can build on it. If something gets wrecked or goes missing, studio_put_back brings it back. Tell the user to keep the Tel Aviv window open: it keeps the copies that makes this possible.",
      still_in_your_own_copy: left.length ? { parts: left, why: "Built earlier in this person's own copy and never saved. Tell them." } : undefined,
    };
  }
  const r = await openCopy(root, repo, { patience: 20 });
  return {
    studio: r.name, put_in: r.put_in, taken_out: r.taken_out,
    not_replaced: r.kept.length ? { parts: r.kept, why: "Changed in this copy and not saved, while the project's version changed too. Tell the user. Save theirs under another name, or ask whose to keep." } : undefined,
    not_put_in: r.skipped.length ? r.skipped : undefined,
  };
};
export const saveFor = async (path, { parts, from_real_game }) => {
  const { root, repo } = await project(path);
  return saveParts(root, repo, parts, { game: !!from_real_game });
};
// A job's own Studio window is closed afterwards. Its files are already on their way back.
export const copyFile = (repo, job) => spot(repo, job).file;
export async function closeCopy(repo, job, pid, keep) {
  const s = await connect().catch(() => null), id = s && (await ours(s, spot(repo, job).file).catch(() => null));
  // Saved and closed first, so Studio doesn't offer to recover it next time.
  if (id) for (const t of ["save_place", "close_place"]) await s.call(t, { studio_id: id }).catch(() => {});
  s?.close();
  if (pid) spawn("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { windowsHide: true }).on("error", () => {});
  if (keep) return;
  const { file, notes } = spot(repo, job);
  setTimeout(() => { for (const f of [file, notes, file + ".lock"]) try { rmSync(f, { force: true }); } catch {} }, 3000).unref();
}
// For the practice tests.
export const connectForTest = () => connect();
