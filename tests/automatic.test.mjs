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

test("automatic is fast for normal work, but big wipes still need the owner", async () => {
  await use("alice", 'return guard.setRules("team/game", true)');
  await look("alice");
  put("sam", "quick.lua", "quick\n");
  const q = await share("sam", "Quick");
  assert.equal(q.added_to_main, true, JSON.stringify(q));
  await agent("alice", []);
  assert.match(snap(), /quick.lua/);
  const good = snap();
  for (let i = 0; i < 30; i++) put("sam", "game/part" + i + ".lua", String(Math.random()));
  const s = await share("sam", "Tuning");
  assert.equal(s.added_to_main, false, JSON.stringify(s));
  // Or straight through GitHub.
  git(path("sam"), "add", "-A"); git(path("sam"), "commit", "-qm", "x"); git(path("sam"), "push", "-q", "origin", "HEAD:main");
  hub.db.did("sam", "push");
  await agent("alice", []);
  assert.equal(snap(), good);
  const [n] = await wants("outside");
  assert.equal(n.who, "Sam");
  await fix(n);
  // Hiding one bad change behind a flood of others.
  const row = hub.db.activity[0];
  for (let i = 0; i < 120; i++) hub.db.activity.unshift({ ...row, id: 1000 + i, before: row.after, actor: { login: "sam" }, timestamp: new Date(Date.now() + i).toISOString() });
  assert.equal((await wants("outside")).length, 1);
  await agent("alice", []);
  assert.equal(snap(), good);
});

