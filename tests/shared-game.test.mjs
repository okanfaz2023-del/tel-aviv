import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { path, box, ask, agent, use, job, hub, log } from "./world.mjs";

// Everyone building live in one Roblox game: only if the owner picks it, and never a game they protect.
const store = join(box, "studio.json"), team = ["alice", "jake99", "sam"];
process.env.TEL_AVIV_TEST_STUDIO = join(dirname(new URL(import.meta.url).pathname.slice(1)), "fake-studio.mjs"); process.env.FAKE_STUDIO = store; process.env.FAKE_TOOLS = "Roblox_Studio";
const b64 = (x) => Buffer.from(x).toString("base64"), state = () => JSON.parse(readFileSync(store, "utf8"));
const edit = (fn) => { const s = state(); fn(s); writeFileSync(store, JSON.stringify(s)); };
const fun = { id: "FUN", name: "Rush", placeId: 88, persistedToCloud: true, mode: "Edit" }, precious = { id: "REAL", name: "Big game", placeId: 77, persistedToCloud: true, mode: "Edit" };
const open = (...w) => edit((s) => { s.windows = w; });
const pick = (who, answer) => use(who, "const seen=[];const r=await studio.goLive(" + JSON.stringify(path(who)) + ',"team/game",async(d)=>{seen.push(d);return ' + JSON.stringify(answer) + "});return {...r,seen}");
const live = async (who) => (await use(who, 'return (await guard.rules("team/game")).live'));
writeFileSync(store, JSON.stringify({ games: { FUN: {}, REAL: { "Workspace/Town": b64("years of work") } }, windows: [], log: [] }));

test("only the owner can pick, only after a click, and never a game they protect", async () => {
  hub.db.admins = ["alice"];
  await ask("sam", "connect_project", { name: "Sam" });
  assert.equal(await live("alice"), null, "own copies unless the owner says otherwise");
  assert.match((await pick("alice", "yes")).error, /no game on Roblox open in Studio/);
  open(fun);
  assert.match((await pick("jake99", "yes")).error, /Only the project's owner/);
  assert.match((await use("jake99", 'return guard.setLive("team/game",{id:"88",name:"x"})')).error, /Only the project's owner/);
  // A friend writes the owner's note himself.
  await use("jake99", 'return gh.addIssue("team/game",{title:"x",body:(await import(' + JSON.stringify(new URL("../src/jobs.mjs", import.meta.url).href) + ')).pack("settings",{automatic:true,live:{id:"77",name:"Big game"}}),labels:["tel-aviv-settings"]})');
  for (const w of team) assert.equal(await live(w), null, "his own note doesn't count");
  open(fun, precious);
  assert.match((await pick("alice", "yes")).error, /More than one game is open/);
  open({ ...fun, placeId: 0 });
  assert.match((await pick("alice", "yes")).error, /no game on Roblox open in Studio/);
  // The owner has used this one as the real game behind own copies.
  open(precious);
  await ask("alice", "studio_save", { parts: ["Workspace/Town"], from_real_game: true });
  const no = await pick("alice", "yes");
  assert.match(no.error, /kept safe with own copies/);
  rmSync(path("alice", "studio"), { recursive: true });
  // A project whose scripts are files stays on own copies.
  open(fun);
  mkdirSync(path("alice", "code"), { recursive: true }); writeFileSync(path("alice", "code/A.luau"), "return 1"); writeFileSync(path("alice", "default.project.json"), JSON.stringify({ name: "x", tree: { $className: "DataModel", ReplicatedStorage: { Code: { $path: "code" } } } }));
  assert.match((await pick("alice", "yes")).error, /keeps its scripts as files/);
  rmSync(path("alice", "code"), { recursive: true }); rmSync(path("alice", "default.project.json"));
  const later = await pick("alice", "later");
  assert.deepEqual([later.live, await live("alice")], [false, null]); assert.match(later.seen[0].title, /live in Rush/); assert.equal(later.seen[0].buttons[0].main, true);
  // A game with a lot in it gets a stronger warning, and "no" becomes the main button.
  edit((s) => { for (let i = 0; i < 600; i++) s.games.FUN["Workspace/p" + i] = "AAAA"; });
  const big = await pick("alice", "no");
  assert.match(big.seen[0].warn, /someone has put work into/); assert.equal(big.seen[0].buttons.find((b) => b.main).value, "no");
  edit((s) => { s.games.FUN = {}; });
  assert.deepEqual(state().log, [], "asking never changed a game");
});

test("everyone is sent to the same game, and the list keeps them off each other's parts", async () => {
  const yes = await pick("alice", "yes");
  assert.deepEqual([yes.live, yes.name], [true, "Rush"], JSON.stringify(yes));
  for (const w of team) assert.deepEqual(await live(w), { id: "88", name: "Rush" });
  const all = await Promise.all(team.map((w) => ask(w, "studio_open")));
  for (const r of all) { assert.deepEqual([r.studio, r.place, r.live], ["Rush", "88", true], JSON.stringify(r)); assert.match(r.how, /only on what you claimed/); }
  const c = await ask("jake99", "claim", { title: "Tower", areas: ["studio/Workspace/Map/Tower"] });
  assert.match(c.roblox, /live in "Rush"/, JSON.stringify(c));
  for (const a of ["studio/Workspace/Map/Tower.rbxm", "studio/Workspace/Map/Tower", "studio/workspace/map/tower/Door", "studio/Workspace/Map.rbxm"]) assert.match((await ask("sam", "claim", { title: "Mine", areas: [a] })).text || "", /already on that/, a);
  assert.ok(!(await ask("sam", "claim", { title: "Bridge", areas: ["studio/Workspace/Map/Bridge"] })).error);
  assert.match((await ask("alice", "studio_to_game")).text, /builds live in one game/);
  // Anyone can keep a copy of a piece, which only reads the game.
  edit((s) => { s.games.FUN["Workspace/Map/Tower"] = b64("tall"); });
  const s = await ask("jake99", "studio_save", { parts: ["Workspace/Map/Tower"] });
  assert.equal(s.from, "Rush", JSON.stringify(s)); assert.equal(readFileSync(path("jake99", "studio/Workspace/Map/Tower.rbxm"), "utf8"), "tall");
  rmSync(path("jake99", "studio"), { recursive: true });
  // The other switch doesn't undo this one.
  await use("alice", 'return guard.setRules("team/game", true)'); assert.equal((await live("sam"))?.id, "88");
  await use("alice", 'return guard.setRules("team/game", false)'); assert.equal((await live("sam"))?.id, "88");
  // Someone whose Studio has a different game open isn't let loose in it.
  open(precious);
  assert.match((await ask("sam", "studio_open")).text, /builds live in "Rush" \(place 88\)\. Open that game/);
  open(fun, precious); assert.equal((await ask("sam", "studio_open")).studio, "Rush");
  open({ ...fun, mode: "Play" }); assert.match((await ask("sam", "studio_open")).text, /Stop the playtest/);
  open(fun);
});

test("a job waits for the shared game, builds in it, and leaves it open", async () => {
  await agent("jake99", []);
  open(precious);
  const s = await ask("alice", "send_job", job({ tools: ["Roblox Studio"], areas: ["studio/Workspace/Map/Gate"], title: "Gate" }));
  assert.equal(s.sent, true, JSON.stringify(s));
  const before = JSON.stringify(state().games.REAL);
  const running = agent("jake99", ["run:codex"], { FAKE_CODEX: "live" });
  setTimeout(() => open(precious, fun), 4000);
  await running;
  const r = await ask("alice", "get_result", { job: s.job });
  assert.equal(r.state, "ready", JSON.stringify(r)); assert.match(r.summary, /built straight in Rush/); assert.deepEqual(r.files, []);
  assert.equal(JSON.stringify(state().games.REAL), before);
  assert.ok(!state().log.some((l) => /save|close|publish/.test(l[1])), JSON.stringify(state().log));
  const told = JSON.parse(readFileSync(log, "utf8").trim().split("\n").at(-1)).prompt;
  assert.match(told, /only what this job is about/); assert.ok(!/studio_parts/.test(told));
  assert.deepEqual((await ask("alice", "use_result", { job: s.job })).brought_in, []);
});

test("one click goes back to own copies, and so does anyone meddling with the choice", async () => {
  open(fun);
  await use("alice", 'return guard.setLive("team/game", null)');
  for (const w of team) assert.equal(await live(w), null);
  assert.match((await ask("sam", "studio_open")).studio, /^telaviv-game\.rbxlx$/);
  assert.match((await ask("sam", "claim", { title: "Sky", areas: ["studio/Workspace/Sky"] })).roblox, /own copy, never the real game/);
  assert.equal((await pick("alice", "yes")).live, true);
  const note = hub.db.issues.filter((i) => i.state === "open" && i.user.login === "alice" && i.labels.some((l) => l.name === "tel-aviv-settings")).at(-1);
  await use("jake99", 'return gh.editIssue("team/game",' + note.number + ',{body:"x"})');
  for (const w of team) assert.equal(await live(w), null);
});
