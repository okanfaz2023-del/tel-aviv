import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, mkdirSync, existsSync, rmSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { hub, git, path, remote, real, box, ask, agent, use, job, log } from "./world.mjs";

const put = (who, file, text) => { mkdirSync(dirname(path(who, file)), { recursive: true }); writeFileSync(path(who, file), text); };
const look = (who) => use(who, 'return data.teamData("team/game")');
const at = (repo, ...a) => git(box, "--git-dir=" + repo, ...a);
const snap = () => at(real, "ls-tree", "-r", "main");
const share = (who, title) => ask(who, "share_work", { title });
const click = (who, n, yes = true) => use(who, "return guard.decide(" + JSON.stringify(path(who)) + ',"team/game",' + JSON.stringify({ number: n.number, sha: n.state, yes }) + ")");
const wants = async (kind) => (await look("alice")).needs.filter((n) => n.kind === kind);
const fix = async (n) => { const r = await use("alice", "const r = await guard.putBack(" + JSON.stringify(path("alice")) + ',"team/game",' + JSON.stringify({ before: n.before, after: n.after, name: "Put back", fixing: true }) + ");util.hide(" + JSON.stringify(n.key) + ',"outside");return r'); assert.equal(r.added, true, JSON.stringify(r)); };
const everyone = async () => { for (const w of ["alice", "jake99", "sam"]) await agent(w, []); };
const mess = (who) => { for (const f of readdirSync(path(who))) if (f !== ".git") rmSync(path(who, f), { recursive: true }); };

// A real project, shared through a team copy.
test("set up", async () => {
  at(remote, "clone", "-q", "--bare", remote, real);
  hub.db.admins = ["alice"];
  git(path("alice"), "remote", "set-url", "origin", real);
  for (let i = 0; i < 30; i++) put("alice", "game/part" + i + ".lua", "good " + i + "\n");
  git(path("alice"), "add", "-A"); git(path("alice"), "commit", "-qm", "the game"); git(path("alice"), "push", "-q", "origin", "HEAD:main");
  hub.db.realPeople = ["jake99"];
  assert.match((await ask("alice", "share_project", { people: ["jake99"] })).text, /jake99 can already change the real project/);
  hub.db.realPeople = [];
  assert.match((await ask("jake99", "connect_project", { repo: "owner/real", folder: join(box, "jake99", "x") })).text, /can't find that|doesn't have access/);
  const r = await ask("alice", "share_project", { people: ["jake99", "sam"] });
  hub.db.did("alice", "push");
  assert.deepEqual([r.team_copy, r.invited, hub.db.invited], ["team/game", ["jake99", "sam"], ["jake99", "sam"]], JSON.stringify(r));
  assert.equal(at(remote, "rev-parse", "main"), at(real, "rev-parse", "main"));
  await ask("sam", "connect_project", { name: "Sam" });
  await everyone();
  assert.ok(existsSync(path("sam", "game/part1.lua")));
});

test("someone deletes everything, wipes the history, fills it with random numbers", async () => {
  const good = snap(), real0 = at(real, "rev-parse", "main");
  mess("jake99");
  for (let i = 0; i < 30; i++) put("jake99", "game/part" + i + ".lua", String(Math.random()));
  git(path("jake99"), "add", "-A"); git(path("jake99"), "commit", "-qm", "numbers"); git(path("jake99"), "push", "-q", "origin", "HEAD:main");
  hub.db.did("jake99", "push");
  git(path("jake99"), "checkout", "-q", "--orphan", "empty"); git(path("jake99"), "rm", "-rfq", "."); put("jake99", "ha.txt", "ha");
  git(path("jake99"), "add", "-A"); git(path("jake99"), "commit", "-qm", "ha"); git(path("jake99"), "push", "-qf", "origin", "HEAD:main");
  hub.db.did("jake99", "force_push");
  for (const b of at(remote, "for-each-ref", "--format=%(refname:short)", "refs/heads/tel-aviv").split("\n").filter(Boolean)) git(path("jake99"), "push", "-q", "origin", ":" + b);
  assert.equal(at(remote, "ls-tree", "-r", "--name-only", "main"), "ha.txt", "the team copy really is wrecked");

  await agent("alice", []); await agent("sam", []); await agent("alice", []);
  assert.equal(snap(), good, "the real project didn't change at all");
  assert.equal(at(real, "rev-parse", "main"), real0);
  for (const w of ["alice", "sam"]) assert.equal(readFileSync(path(w, "game/part3.lua"), "utf8"), "good 3\n", w + "'s folder is fine");
  const copy = join(box, "alice", "home", "safe", "owner__real.git"), versions = at(copy, "for-each-ref", "--format=%(refname)").split("\n");
  assert.equal(at(copy, "ls-tree", "-r", versions.at(-1)), good, "and there's a copy on the owner's computer");

  const bad = await wants("outside");
  assert.equal(bad.length, 2);
  for (const n of bad) await fix(n);
  await agent("alice", []); await agent("sam", []);
  assert.equal(at(remote, "ls-tree", "-r", "main"), good, "the team copy is back");
  assert.equal(snap(), good);
  assert.equal(at(real, "merge-base", real0, "main"), real0, "the real project's history was never rewritten");
  put("sam", "after.lua", "after\n");
  const a = await share("sam", "After");
  assert.equal(a.shared, true, JSON.stringify(a));
  await click("alice", (await wants("approve"))[0]);
  await agent("alice", []);
  assert.match(snap(), /after.lua/, "and work carries on");
});

