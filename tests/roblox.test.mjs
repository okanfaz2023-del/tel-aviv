import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { git, path, remote, real, box, ask, agent, use, job, hub, log } from "./world.mjs";

const here = dirname(new URL(import.meta.url).pathname.slice(1)), store = join(box, "studio.json");
process.env.TEL_AVIV_TEST_STUDIO = join(here, "fake-studio.mjs"); process.env.FAKE_STUDIO = store; process.env.FAKE_TOOLS = "Roblox_Studio";
const put = (who, file, text) => { mkdirSync(dirname(path(who, file)), { recursive: true }); writeFileSync(path(who, file), text); };
const state = () => JSON.parse(readFileSync(store, "utf8")), edit = (fn) => { const s = state(); fn(s); writeFileSync(store, JSON.stringify(s)); };
const b64 = (x) => Buffer.from(x).toString("base64");
writeFileSync(store, JSON.stringify({ games: {}, windows: [], log: [] }));

test("a job builds in its own copy, and what it built comes back as files", async () => {
  await agent("jake99", []);
  const need = { tools: ["Roblox Studio"], areas: ["studio/Workspace/Map/Tower.rbxm"] };
  const s = await ask("alice", "send_job", job(need));
  assert.equal(s.sent, true, JSON.stringify(s));
  // The real game is open on that computer too. The job must not go near it.
  edit((x) => { x.windows = [{ id: "REAL", name: "my game", placeId: 77, persistedToCloud: true, mode: "Edit" }]; x.games.REAL = { "Workspace/Map/Old": b64("old") }; });
  await agent("jake99", ["run:codex"], { FAKE_CODEX: "build" });
  const r = await ask("alice", "get_result", { job: s.job });
  assert.equal(r.state, "ready", JSON.stringify(r));
  assert.ok(r.files.includes("studio/Workspace/Map/Tower.rbxm"), JSON.stringify(r.files)); assert.deepEqual(r.differences, []);
  const told = JSON.parse(readFileSync(log, "utf8").trim().split("\n").at(-1)).prompt;
  assert.match(told, /called "telaviv-game-job-\w+\.rbxlx"\. Use only that one/);
  assert.ok(!state().log.some((l) => l[0] === "REAL")); assert.deepEqual(state().games.REAL, { "Workspace/Map/Old": b64("old") });
  await ask("alice", "use_result", { job: s.job });
  assert.equal(readFileSync(path("alice", "studio/Workspace/Map/Tower.rbxm"), "utf8"), "tower\0");
  // Anything built but not handed over is said out loud.
  const t = await ask("alice", "send_job", job({ ...need, areas: ["studio/Workspace/Map/Tower.rbxm"], title: "Again" }));
  await agent("jake99", ["run:codex"], { FAKE_CODEX: "forget" });
  assert.match((await ask("alice", "get_result", { job: t.job })).differences.join(), /not sent back: Workspace\/Lamp/);
  // If it can't be saved, the sender hears where it is, and it stays there.
  const u = await ask("alice", "send_job", job({ ...need, title: "Lost" }));
  await agent("jake99", ["run:codex"], { FAKE_CODEX: "badname" });
  const v = await ask("alice", "get_result", { job: u.job });
  assert.equal(v.state, "blocked"); assert.match(v.summary, /Workspace\/Gone isn't in/);
  await new Promise((r) => setTimeout(r, 3500)); assert.ok(existsSync(v.missing[0].fix.split(", in ")[1]), v.missing[0].fix);
});

test("only the owner, only approved work, and only after a click reaches the real game", async () => {
  git(box, "--git-dir=" + remote, "clone", "-q", "--bare", remote, real);
  hub.db.admins = ["alice"];
  const go = (who, answer) => use(who, "const seen=[];const r=await studio.toGame(" + JSON.stringify(path(who)) + ",async(d)=>{seen.push(d);return " + JSON.stringify(answer) + "});return {...r,seen}");
  put("alice", "studio/Workspace/Map/Tower.rbxm", "tower 2\0");
  assert.match((await go("alice", "yes")).error, /Only work that's in the project/);
  assert.ok(!state().games.REAL["Workspace/Map/Tower"]);
  const s = await ask("alice", "share_work", { title: "Tower" });
  assert.equal(s.added_to_main, true, JSON.stringify(s));
  await ask("jake99", "get_latest");
  assert.match((await go("jake99", "yes")).error, /Only the project's owner/);
  const no = await go("alice", "later");
  assert.deepEqual(no.put_in, []); assert.match(no.seen[0].body, /adds Workspace\/Map\/Tower/); assert.match(no.seen[0].title, /my game/);
  assert.ok(!state().games.REAL["Workspace/Map/Tower"], "closing the popup isn't a yes");
  const yes = await go("alice", "yes");
  assert.deepEqual(yes.put_in, ["Workspace/Map/Tower"], JSON.stringify(yes));
  assert.equal(state().games.REAL["Workspace/Map/Tower"], b64("tower 2\0")); assert.equal(state().games.REAL["Workspace/Map/Old"], b64("old"), "nothing else moved");
  assert.ok(!state().log.some((l) => l[0] === "REAL" && /save|publish|close/.test(l[1])));
  assert.match((await go("alice", "yes")).note, /already has everything/);

  // A newer version replaces it, and the one before is kept.
  put("alice", "studio/Workspace/Map/Tower.rbxm", "tower 3\0"); await ask("alice", "share_work", { title: "Taller" });
  const again = await go("alice", "yes");
  assert.match(again.seen[0].body, /replaces Workspace\/Map\/Tower/);
  assert.equal(readFileSync(join(again.backup, "Workspace/Map/Tower.rbxm"), "utf8"), "tower 2\0");
  // Work done straight in the real game since then is never replaced.
  edit((x) => { x.games.REAL["Workspace/Map/Tower"] = b64("by hand"); });
  put("alice", "studio/Workspace/Map/Tower.rbxm", "tower 4\0"); await ask("alice", "share_work", { title: "Tallest" });
  const held = await go("alice", "yes");
  assert.deepEqual([held.put_in, held.changed_in_game], [[], ["Workspace/Map/Tower"]]); assert.equal(state().games.REAL["Workspace/Map/Tower"], b64("by hand"));
  // The owner can bring that into the project, without the game changing.
  const got = await ask("alice", "studio_save", { parts: ["Workspace/Map/Tower"], from_real_game: true });
  assert.equal(got.from, "my game", JSON.stringify(got)); assert.equal(readFileSync(path("alice", "studio/Workspace/Map/Tower.rbxm"), "utf8"), "by hand");
  edit((x) => x.windows.push({ id: "B", name: "other", placeId: 78, persistedToCloud: true }));
  await ask("alice", "share_work", { title: "By hand" });
  assert.match((await go("alice", "yes")).error, /More than one game is open/);
});

test("names Windows can't keep, and places outside the game, are refused", async () => {
  await ask("alice", "studio_open");
  for (const p of ["Workspace", "Workspace/a:b", "Workspace/../../x", "ServerStorage/con", "CoreGui/X", "..\\..\\x"]) assert.ok((await ask("alice", "studio_save", { parts: [p] })).error, p);
  assert.ok(!existsSync(join(box, "alice", "x.rbxm")));
  assert.deepEqual(readdirSync(path("alice", "studio")), ["Workspace"]);
});

test("people without Roblox don't pay for it", async () => {
  const size = async (more) => { const r = await use("alice", 'const m = await import(' + JSON.stringify(new URL("../src/mcp.mjs", import.meta.url).href) + '); return [(await m.handle({method:"initialize"})).instructions.length + JSON.stringify((await m.handle({method:"tools/list"})).tools).length, m.tools.filter(t => /^studio/.test(t.name)).length]', more); return r; };
  const [without, none] = await size({ TEL_AVIV_TEST_STUDIO: "" }), [withIt, three] = await size({});
  assert.deepEqual([none, three], [0, 3]); assert.ok(without < 10500 && withIt < 12600, without + " " + withIt);
});
