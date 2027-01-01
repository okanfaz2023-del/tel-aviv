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

test("sharing makes a separate copy, and the real project stays with its owner", async () => {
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

test("only approved work reaches the real project", async () => {
  const before = snap();
  put("jake99", "maps/town.lua", "town\n");
  await share("jake99", "Town");
  await everyone();
  assert.equal(snap(), before, "waiting work isn't there");
  await click("alice", (await wants("approve"))[0]);
  await everyone();
  assert.match(snap(), /maps\/town.lua/);
  assert.equal((await look("alice")).safe.state, "safe");
});

test("the owner is told if someone gets access to the real project", async () => {
  hub.db.realPeople = ["jake99"];
  await agent("alice", []);
  assert.ok((await look("alice")).needs.some((n) => n.text === "jake99 can change your real project directly"), JSON.stringify((await look("alice")).needs));
  hub.db.realPeople = [];
  await agent("alice", []);
  assert.equal((await look("alice")).safe.state, "safe");
});

test("a friend's job can't use the owner's GitHub sign-in", async () => {
  await use("alice", 'return guard.setRules("team/game", false)');
  await look("alice");
  git(path("jake99"), "fetch", "-q", "origin"); git(path("jake99"), "checkout", "-qf", "-B", "main", "origin/main");
  const s = await ask("jake99", "send_job", job({ to: "alice", tools: [], areas: ["sounds"] }));
  assert.equal(s.sent, true, JSON.stringify(s));
  const ran = await agent("alice", ["run:codex"], { GH_TOKEN: "secret", GITHUB_TOKEN: "secret" });
  assert.ok(existsSync(log), JSON.stringify(ran));
  const env = JSON.parse(readFileSync(log, "utf8").trim().split("\n").at(-1)).env;
  assert.equal(env.GH_TOKEN, undefined); assert.equal(env.GITHUB_TOKEN, undefined);
  assert.deepEqual([env.GIT_CONFIG_KEY_0, env.GIT_CONFIG_VALUE_0, env.GIT_TERMINAL_PROMPT], ["credential.helper", "", "0"]);
});
