// The safety net for a game everyone builds in live. While the Team window is open, this computer keeps
// copies of everything in the game, whoever or whatever made it, so anything wrecked can be put back.
// It only reads the game, costs no Claude or Codex usage, and the copies never leave this computer.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, rmdirSync, statSync, renameSync } from "node:fs";
import { join } from "node:path";
import { need, folder, place, readJson, writeJson, wait, newId, log } from "./util.mjs";
import { project } from "./git.mjs";
import { rules } from "./guard.mjs";
import { connect, run, ask, plain, services, liveWindow } from "./studio.mjs";

const spot = (game) => join(folder("safe", "live-" + game), "");
const blob = (at, hash) => join(at, "parts", Buffer.from(hash, "base64").toString("hex"));
const times = (at) => readJson(join(at, "times.json"), []);

// The window and an AI can both get here at once, so they take turns.
async function turn(at, fn) {
  const lock = join(at, "busy");
  for (let i = 0; ; i++) {
    try { mkdirSync(lock); break; } catch (e) {
      if (e.code !== "EEXIST") throw e;
      if (Date.now() - (statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > 300000) { try { rmdirSync(lock); } catch {} continue; }
      need(i < 600, "Tel Aviv is still copying the game. Try again in a minute.");
      await wait(200);
    }
  }
  try { return await fn(); } finally { try { rmdirSync(lock); } catch {} }
}

// Everything in the game, piece by piece. Folders are looked into, and things that share a name are one piece.
const look = `
  local list, missed, t = {}, 0, os.clock()
  local function visit(at, path)
    local by, order = {}, {}
    for _, c in at:GetChildren() do
      if c:IsA("Terrain") or c:IsA("Camera") or not c.Archivable or not utf8.len(c.Name) then continue end
      if not by[c.Name] then by[c.Name] = {} table.insert(order, c.Name) end
      table.insert(by[c.Name], c)
    end
    for _, name in order do
      local g, p = by[name], table.clone(path)
      table.insert(p, name)
      if #g == 1 and #p < 20 and (g[1].ClassName == "Folder" or g[1].ClassName == "StarterPlayerScripts" or g[1].ClassName == "StarterCharacterScripts") then visit(g[1], p)
      else
        local ok, b = pcall(SS.SerializeInstancesAsync, SS, g)
        if ok then table.insert(list, { p, hash(b), buffer.len(b) }) else missed += 1 end
        -- Little bits at a time, so Studio never freezes.
        if os.clock() - t > 0.01 then task.wait() t = os.clock() end
      end
    end
  end
  for _, x in I.services do local ok, at = pcall(game.GetService, game, x) if ok and at then visit(at, { x }) end end
  T.list = answer({ list = list, missed = missed })
  return tostring(#T.list)`;
const grab = `
  local parent = table.clone(I.path)
  local name, at = table.remove(parent), nil
  at = find(parent)
  local g = at and kids(at, name) or {}
  if #g == 0 then return answer({ none = true }) end
  local b = SS:SerializeInstancesAsync(g)
  T.out = buffer.tostring(ES:Base64Encode(b))
  return answer({ size = #T.out, bytes = buffer.len(b), hash = hash(b) })`;
// Many small pieces at once, as many as fit in one answer.
const grabAll = `
  local out, n = {}, 0
  for _, p in I.paths do
    local parent = table.clone(p)
    local name = table.remove(parent)
    local at = find(parent)
    local g = at and kids(at, name) or {}
    if #g == 0 then table.insert(out, { none = true }) continue end
    local b = SS:SerializeInstancesAsync(g)
    local t = buffer.tostring(ES:Base64Encode(b))
    if n + #t > 80000 then break end
    n += #t
    table.insert(out, { data = t, hash = hash(b), bytes = buffer.len(b) })
  end
  return answer({ out = out, n = #out })`;
async function read(s, id, name, size) {
  let out = "";
  for (let i = 0; i < size; i += 90000) out += await run(s, id, "part", { name, from: i + 1, to: i + 90000 }, "return string.sub(T[I.name], I.from, I.to)");
  return out;
}

// One look at the game. Only what's new is copied.
async function copy(s, id, at) {
  mkdirSync(join(at, "parts"), { recursive: true });
  const { list, missed } = JSON.parse(await read(s, id, "list", Number(await run(s, id, "look", { services }, look)))), units = {}, rows = Object.values(list), small = new Map();
  const fresh = rows.filter((r) => r[2] < 40000 && !existsSync(blob(at, r[1])));
  for (let i = 0; i < fresh.length; ) {
    const some = fresh.slice(i, i + 100), got = Object.values((await ask(s, id, "grabs", { paths: some.map((r) => r[0]) }, grabAll)).out);
    got.forEach((g, n) => small.set(some[n], g));
    i += got.length || 1;
  }
  for (const row of rows) {
    let [path, hash, size] = row;
    if (!existsSync(blob(at, hash))) {
      const r = small.get(row) || (await ask(s, id, "grab", { path }, grab));
      if (r.none) continue;
      const data = Buffer.from(r.data ?? (await read(s, id, "out", r.size)), "base64");
      if (createHash("sha256").update(data).digest("base64") !== r.hash) { log("net", "a piece changed while it was copied"); continue; }
      writeFileSync(blob(at, r.hash) + ".new", data);
      renameSync(blob(at, r.hash) + ".new", blob(at, r.hash));
      [hash, size] = [r.hash, r.bytes];
    }
    units[JSON.stringify(path)] = [hash, size];
  }
  return { units, missed };
}
const same = (a, b) => { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((x) => b[x]?.[0] === a[x][0]); };

// Every change for two hours, then one an hour for two weeks. What an open warning needs is always kept.
function save(at, units) {
  const all = times(at), now = Date.now();
  if (all.length && same(all.at(-1).units, units)) return;
  all.push({ at: now, units });
  const held = readJson(join(at, "lost.json"), null)?.from, hours = new Set();
  const kept = all.filter((x, i) => {
    if (i === all.length - 1 || x.at === held || now - x.at < 2 * 3600000) return true;
    const h = Math.floor(x.at / 3600000);
    return now - x.at < 14 * 86400000 && !hours.has(h) && hours.add(h);
  });
  // Never more than 2 GB. The oldest go first.
  const used = () => { const m = new Map(); for (const x of kept) for (const [h, n] of Object.values(x.units)) m.set(h, n); return m; };
  let mine = used();
  while (kept.length > 2 && [...mine.values()].reduce((a, b) => a + b, 0) > 2e9) { kept.shift(); mine = used(); }
  writeJson(join(at, "times.json"), kept);
  const names = new Set([...mine.keys()].map((h) => Buffer.from(h, "base64").toString("hex")));
  for (const f of readdirSync(join(at, "parts"))) if (!names.has(f)) rmSync(join(at, "parts", f), { force: true });
}

const extras = new Set(["Lighting", "SoundService", "MaterialService", "TextChatService", "Teams"]);
// Ordinary deleting is part of building. A big piece of the game vanishing at once isn't.
function lost(before, now) {
  const still = new Set(Object.values(now).map((x) => x[0])), all = Object.entries(before), sum = (l) => l.reduce((n, x) => n + x[1][1], 0);
  const gone = all.filter(([k, [h, n]]) => !still.has(h) && (!now[k] || (n > 4000 && now[k][1] < n * 0.3)));
  if (!gone.length) return [];
  // Lighting and chat settings are in every new game, so what people built is counted without them.
  const made = (l) => l.filter(([k]) => !extras.has(JSON.parse(k)[0])).length;
  const everything = gone.length === all.length || (made(all) > 0 && made(gone) === made(all));
  // One model is one thing however big it is, so its size counts as well.
  const most = (made(gone) >= 3 && made(gone) >= made(all) / 2) || (sum(gone) > 4000 && sum(gone) >= sum(all) / 2);
  const many = all.length >= 8 && (gone.length >= Math.max(5, all.length / 4) || sum(gone) >= sum(all) / 4);
  return everything || most || many ? gone.map((x) => x[0]) : [];
}

export async function watch(live, { again = process.env.TEL_AVIV_TEST_API ? 300 : 15000, find = liveWindow } = {}) {
  const at = spot(live.id), s = await connect();
  try {
    const id = (await find(s, live)).id;
    return await turn(at, async () => {
      const last = times(at).at(-1);
      let now = await copy(s, id, at);
      let gone = last ? lost(last.units, now.units) : [];
      if (gone.length) {
        // Looked at twice, in case the game was still loading or someone was in the middle of moving things.
        await wait(again);
        await find(s, live);
        now = await copy(s, id, at);
        gone = lost(last.units, now.units);
      }
      const file = join(at, "lost.json"), old = readJson(file, null);
      if (gone.length) {
        const more = old && old.keys.some((k) => !now.units[k]) ? old : null;
        writeJson(file, { id: newId(), at: Date.now(), from: more ? more.from : last.at, keys: [...new Set([...(more?.keys || []), ...gone])] });
      } else if (old && old.keys.every((k) => now.units[k])) rmSync(file, { force: true });
      save(at, now.units);
      return { pieces: Object.keys(now.units).length, missed: now.missed, lost: gone.length };
    });
  } finally { s.close(); }
}
export const warning = (live) => { const x = live && readJson(place("safe", "live-" + live.id, "lost.json"), null); return x && { ...x, names: x.keys.map((k) => JSON.parse(k).join("/")) }; };
export const dismiss = (live) => rmSync(join(spot(live.id), "lost.json"), { force: true });

async function back(s, id, at, unit, [hash], deep = []) {
  const data = readFileSync(blob(at, hash));
  need(createHash("sha256").update(data).digest("base64") === hash, "That copy is damaged, so it wasn't used.");
  const text = plain({ model: data.toString("base64") }), size = 2_000_000;
  for (let i = 0; i < text.length; i += size) await run(s, id, "send", { first: !i, text: text.slice(i, i + size) }, "if I.first then T.inn = {} end table.insert(T.inn, I.text) return 1");
  return ask(s, id, "back", { path: unit, deep }, `
    local d = read(table.concat(T.inn)) T.inn = {}
    local all, path = SS:DeserializeInstancesAsync(ES:Base64Decode(buffer.fromstring(d.model))), table.clone(I.path)
    for _, name in I.deep do
      local found = {}
      for _, x in all do for _, c in kids(x, name) do table.insert(found, c) end end
      if #found == 0 then return answer({ none = true }) end
      all = found table.insert(path, name)
    end
    local name = table.remove(path)
    local at = find(path, #I.deep == 0)
    if not at then fail("what " .. name .. " belongs to is gone too. Put that back instead") end
    local now = kids(at, name)
    if #now > 0 and hash(SS:SerializeInstancesAsync(now)) == hash(SS:SerializeInstancesAsync(all)) then return answer({ same = true }) end
    for _, c in now do c.Parent = nil end
    for _, c in all do c.Parent = at end
    return answer({ done = true })`);
}

// Puts things back the way they were. What's there now is copied first, so this can be undone the same way.
export async function putBack(live, { keys, from, parts, minutes_ago, find = liveWindow } = {}) {
  const at = spot(live.id), s = await connect();
  try {
    const id = (await find(s, live)).id;
    return await turn(at, async () => {
      const now = (await copy(s, id, at)).units;
      save(at, now);
      const all = times(at), put = [], not = [], ago = (t) => Math.max(0, Math.round((Date.now() - t) / 60000)), used = new Set();
      let older = [];
      const one = async (snap, k, deep) => {
        const r = await back(s, id, at, JSON.parse(k), snap.units[k], deep), name = [...JSON.parse(k), ...(deep || [])].join("/");
        if (r.done) { put.push(name); used.add(ago(snap.at)); }
        return r.done;
      };
      if (keys) {
        const snap = all.find((x) => x.at === from);
        need(snap, "Those copies aren't here any more.");
        for (const k of keys) if (snap.units[k] && now[k]?.[0] !== snap.units[k][0]) await one(snap, k);
      } else for (const x of parts || []) {
        const p = String(x).replace(/^game[./]/, "").replace(/^studio\//, "").replace(/\.rbxm$/i, "").split(/[\\/]/).filter(Boolean);
        need(services.includes(p[0]), x + " isn't a place in the game. Name it like Workspace/Map/Tower.");
        const within = (k) => { const u = JSON.parse(k); return u.length >= p.length && p.every((n, i) => u[i] === n); };
        const above = (k) => { const u = JSON.parse(k); return u.length < p.length && u.every((n, i) => p[i] === n); };
        const pick = (snap) => Object.keys(snap.units).filter((k) => (within(k) || above(k)) && now[k]?.[0] !== snap.units[k][0]);
        const cut = minutes_ago === undefined ? Infinity : Date.now() - minutes_ago * 60000;
        const snaps = all.filter((t) => t.at <= cut).reverse();
        if (minutes_ago !== undefined) need(snaps.length, "The oldest copy here is from " + ago(all[0].at) + " minutes ago.");
        let done = false;
        for (const snap of minutes_ago === undefined ? snaps : snaps.slice(0, 1)) {
          for (const k of pick(snap)) done = (await one(snap, k, above(k) ? p.slice(JSON.parse(k).length) : [])) || done;
          if (done) { older = [...new Set(snaps.filter((t) => t.at < snap.at && pick(t).length).map((t) => ago(t.at)))].slice(0, 12); break; }
        }
        if (!done) not.push(x);
      }
      const after = (await copy(s, id, at)).units;
      save(at, after);
      const file = join(at, "lost.json"), w = readJson(file, null);
      if (w && w.keys.every((k) => after[k])) rmSync(file, { force: true });
      return { put_back: put, minutes_ago: [...used], not_found_or_already_that_way: not.length ? not : undefined, older_copies_minutes_ago: older.length ? older : undefined };
    });
  } finally { s.close(); }
}
export async function restore(path, { parts, minutes_ago }) {
  const { live } = await rules((await project(path)).repo);
  need(live, "This project isn't building live, so nobody else can change this copy. Use undo_work for work that's in the project.");
  need(parts?.length, "Say what to put back, like Workspace/Map/Tower.");
  need(times(spot(live.id)).length, "This computer has no copies of " + live.name + " yet. They're kept while the Tel Aviv window and the game are open. A teammate's computer may have them: ask them to have their Claude or Codex put it back.");
  return putBack(live, { parts, minutes_ago });
}
