import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync, existsSync, rmSync, readdirSync } from "node:fs";
import { dirname } from "node:path";
import { hub, git, path, remote, ask, agent, use, box } from "./world.mjs";

const put = (who, file, text) => { mkdirSync(dirname(path(who, file)), { recursive: true }); writeFileSync(path(who, file), text); };
const look = (who) => use(who, 'return data.teamData("team/game")');
const main = () => git(box, "--git-dir=" + remote, "rev-parse", "main");
const files = () => git(box, "--git-dir=" + remote, "ls-tree", "-r", "--name-only", "main").split("\n");
const share = (who, title) => ask(who, "share_work", { title });
const click = (who, n, yes = true) => use(who, "return guard.decide(" + JSON.stringify(path(who)) + ',"team/game",' + JSON.stringify({ number: n.number, sha: n.state, yes }) + ")");
const back = (who, n) => use(who, "return guard.putBack(" + JSON.stringify(path(who)) + ',"team/game",' + JSON.stringify({ before: n.before, after: n.after, name: "Put back", fixing: true }) + ")");
const wants = async (kind) => (await look("alice")).needs.filter((n) => n.kind === kind);

test("set up", async () => { hub.db.admins = ["alice"]; await look("alice"); });

test("the switch can't wave a waiting change through, and everyone stays paused until all of it is dealt with", async () => {
  await Promise.all(["alice", "jake99", "sam"].map((w) => ask(w, "get_latest")));
  const good = files();
  for (const n of [1, 2]) {
    put("jake99", "sneak" + n + ".lua", "x\n");
    git(path("jake99"), "add", "-A"); git(path("jake99"), "commit", "-qm", "sneak"); git(path("jake99"), "push", "-q", "origin", "HEAD:main");
    hub.db.did("jake99", "push");
  }
  assert.match((await use("alice", 'return guard.setRules("team/game", true)')).error, /Deal with that first/);
  const bad = await wants("outside");
  assert.equal(bad.length, 2);
  for (const [i, n] of bad.entries()) {
    assert.equal((await back("alice", n)).added, true);
    await use("alice", "util.hide(" + JSON.stringify(n.key) + ',"outside");return guard.settle("team/game")');
    const s = await ask("sam", "get_latest");
    if (i) assert.ok(!s.error, JSON.stringify(s)); else assert.match(s.text, /paused until/);
  }
  assert.deepEqual(files(), good);
  await ask("jake99", "get_latest");
});

test("going around Tel Aviv is noticed and can be put back", async () => {
  await Promise.all(["alice", "jake99"].map((w) => ask(w, "get_latest")));
  const good = files();
  rmSync(path("jake99", "src"), { recursive: true });
  put("jake99", "junk.txt", "junk\n");
  git(path("jake99"), "add", "-A"); git(path("jake99"), "commit", "-qm", "wreck it"); git(path("jake99"), "push", "-q", "origin", "HEAD:main");
  hub.db.did("jake99", "push");
  const [n] = await wants("outside");
  assert.equal(n.text, "Jake changed the project without your OK");
  put("alice", "later.lua", "later\n");
  assert.match((await share("alice", "Later")).text, /without your OK/, "nothing moves until it is dealt with");
  for (const w of ["alice", "sam"]) { await agent(w, []); assert.ok(existsSync(path(w, "src/door.lua")), w + "'s folder is untouched"); }
  const r = await back("alice", n);
  assert.equal(r.added, true, JSON.stringify(r));
  assert.deepEqual(files(), good);
  await use("alice", "util.hide(" + JSON.stringify(n.key) + ',"outside")');
  assert.equal((await share("alice", "Later")).added_to_main, true);
});

test("even wiping the whole history can be put back", async () => {
  await agent("alice", []);
  const good = files();
  await agent("alice", []);
  git(path("jake99"), "checkout", "-q", "--orphan", "empty"); git(path("jake99"), "rm", "-rfq", "--cached", ".");
  put("jake99", "gone.txt", "all gone\n"); git(path("jake99"), "add", "gone.txt"); git(path("jake99"), "commit", "-qm", "bye"); git(path("jake99"), "push", "-qf", "origin", "HEAD:main");
  hub.db.did("jake99", "force_push");
  assert.deepEqual(files(), ["gone.txt"]);
  const n = (await wants("outside")).find((x) => /replaced the project's history/.test(x.text));
  const r = await back("alice", n);
  assert.equal(r.added, true, JSON.stringify(r));
  assert.deepEqual(files(), good);
  assert.ok(existsSync(path("alice", "later.lua")), "the owner's own folder was never emptied");
});
