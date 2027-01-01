import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { git, path, remote, box, ask, agent, use, hub } from "./world.mjs";
import { rbxm } from "./rbxm.mjs";

// Three people, each with their own pretend Studio, on a new game that has no code map at all.
const team = ["alice", "jake99", "sam"], store = (who) => join(box, who + "-studio.json"), win = "telaviv-game.rbxlx";
const env = (who) => ({ TEL_AVIV_TEST_STUDIO: join(dirname(new URL(import.meta.url).pathname.slice(1)), "fake-studio.mjs"), FAKE_STUDIO: store(who) });
const go = (who, tool, args) => ask(who, tool, args, env(who));
const b64 = (x) => rbxm([["Model", x], ["Part", "Base"]]).toString("base64"), saved = (f) => readFileSync(f).toString("base64");
const build = (who, name, what) => { const s = JSON.parse(readFileSync(store(who), "utf8")); (s.games[win] ||= {})[name] = b64(what); writeFileSync(store(who), JSON.stringify(s)); };
const game = (who) => JSON.parse(readFileSync(store(who), "utf8")).games[win];
const ok = (r) => (assert.ok(!r.error, JSON.stringify(r)), r);

test("three people build one game at the same time and all end up with all of it", async () => {
  hub.db.admins = ["alice"];
  ok(await ask("sam", "connect_project", { name: "Sam" }));
  assert.ok(!(await use("alice", 'return guard.setRules("team/game", true)'))?.error);
  for (const w of team) writeFileSync(store(w), JSON.stringify({ games: {}, windows: [], log: [] }));
  await Promise.all(team.map((w) => agent(w, [], env(w))));
  await Promise.all(team.map(async (w) => ok(await go(w, "studio_open"))));

  for (const round of [1, 2, 3]) {
    const part = (w) => "Workspace/Map/" + w + round;
    await Promise.all(team.map(async (w) => ok(await go(w, "claim", { title: w + round, areas: ["studio/" + part(w) + ".rbxm", "code/" + w + round + ".luau"] }))));
    // Somebody else's part is taken while they're on it.
    assert.match((await go("sam", "claim", { title: "Mine now", areas: ["studio/" + part("jake99") + ".rbxm"] })).text, /already on that/);
    const shared = await Promise.all(team.map(async (w) => {
      build(w, part(w), w + " built " + round);
      mkdirSync(path(w, "code"), { recursive: true }); writeFileSync(path(w, "code/" + w + round + ".luau"), "return " + round + "\n");
      ok(await go(w, "studio_save", { parts: [part(w)] }));
      return ok(await go(w, "share_work", { title: w + " round " + round }));
    }));
    assert.deepEqual(shared.map((r) => [r.added_to_main, r.only_in_studio]), team.map(() => [true, undefined]), JSON.stringify(shared));
  }
  await Promise.all(team.map(async (w) => { ok(await go(w, "get_latest")); ok(await go(w, "studio_open")); }));
  const all = [1, 2, 3].flatMap((r) => team.map((w) => ["Workspace/Map/" + w + r, b64(w + " built " + r)])).sort();
  for (const w of team) {
    assert.deepEqual(Object.entries(game(w)).sort(), all, w + "'s Studio has everyone's parts");
    for (const x of team) for (const r of [1, 2, 3]) assert.ok(existsSync(path(w, "code/" + x + r + ".luau")));
  }
  assert.equal(git(box, "--git-dir=" + remote, "ls-tree", "-r", "--name-only", "main", "studio").split("\n").length, 9);
});

test("two people on the very same part: nobody's is lost, and they're told", async () => {
  const part = "Workspace/Map/alice1", file = "studio/" + part + ".rbxm";
  build("jake99", part, "jake's"); build("sam", part, "sam's");
  ok(await go("jake99", "studio_save", { parts: [part] })); ok(await go("sam", "studio_save", { parts: [part] }));
  assert.equal(ok(await go("jake99", "share_work", { title: "Jake's" })).added_to_main, true);
  const r = await go("sam", "share_work", { title: "Sam's" });
  assert.match(r.text, /changed the same lines|clash/, JSON.stringify(r));
  assert.equal(saved(path("sam", file)), b64("sam's"));
  const l = await go("sam", "get_latest");
  assert.equal(l.clash, true); assert.equal(saved(l.files[0].team_version), b64("jake's"), "both versions are there to choose from");
  // Not saved to the project yet: an update leaves it alone and says so.
  build("alice", part, "alice's"); ok(await go("alice", "get_latest"));
  const o = ok(await go("alice", "studio_open"));
  assert.deepEqual(o.not_replaced.parts, [part]); assert.equal(game("alice")[part], b64("alice's"));
});
