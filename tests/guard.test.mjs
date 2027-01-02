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

test("a friend's work waits for the owner's click", async () => {
  hub.db.admins = ["alice"];
  await look("alice");
  const before = main();
  await ask("jake99", "claim", { title: "Town", areas: ["maps"] });
  put("jake99", "maps/town.lua", "town\n");
  const s = await share("jake99", "Town map");
  assert.equal(s.added_to_main, false, JSON.stringify(s));
  assert.match(s.note, /once alice, who owns it, clicks add it/);
  assert.equal(main(), before, "the project didn't change");
  const [n] = await wants("approve");
  assert.deepEqual([n.text, n.detail, n.deletes], ["Jake wants to add: Town map", "adds 1 file. Nothing goes in until you click add it.", 0]);
  assert.equal((await look("jake99")).jobs.find((j) => j.state === "approval").to, "Alice");
  assert.match((await click("jake99", n)).error, /Only the project's owner/);
  assert.match((await click("alice", { ...n, state: "a".repeat(40) })).error, /changed after you looked/);
  assert.equal(main(), before);
  assert.equal(await click("alice", n), "Town map is in the project now");
  assert.ok(files().includes("maps/town.lua"));
  assert.ok(!(await look("jake99")).people.find((p) => p.login === "jake99").working.length, "his part is free again");
  await agent("jake99", []);
  assert.equal(git(path("jake99"), "status", "--porcelain"), "", "his folder caught up by itself");
  assert.equal((await share("alice", "x")).text, "There's nothing new to share.");
  put("alice", "src/own.lua", "mine\n");
  assert.equal((await share("alice", "Own work")).added_to_main, true, "the owner's own work goes straight in");
});

test("deleting everything gets caught and refused", async () => {
  await ask("jake99", "get_latest");
  const before = files();
  for (const f of readdirSync(path("jake99"))) if (f !== ".git") rmSync(path("jake99", f), { recursive: true });
  assert.equal((await share("jake99", "Small cleanup")).added_to_main, false);
  const [n] = await wants("approve");
  assert.equal(n.deletes, before.length);
  assert.match(n.detail, new RegExp("deletes " + before.length + " files"));
  assert.match(await click("alice", n, false), /said no/);
  assert.deepEqual(files(), before);
  const told = (await look("jake99")).needs.find((x) => x.text === "Alice said no to Small cleanup");
  assert.ok(told);
  assert.match((await click("alice", n)).error, /already dealt with/);
  git(path("jake99"), "checkout", "-q", "--", ".");
});

test("a friend can't switch the protection off", async () => {
  assert.match((await use("jake99", 'return guard.setRules("team/game", true)')).error, /Only the project's owner/);
  const fake = '<!-- tel-aviv-settings:' + Buffer.from('{"automatic":true}').toString("base64") + " -->";
  await use("jake99", 'return util.home && gh.addIssue("team/game",' + JSON.stringify({ title: "x", body: fake, labels: ["tel-aviv-settings"] }) + ")");
  assert.equal((await look("jake99")).rules.automatic, false, "his own note doesn't count");
  await use("alice", 'return guard.setRules("team/game", true)');
  assert.equal((await look("jake99")).rules.automatic, true);
  const own = hub.db.issues.filter((i) => i.labels.some((l) => l.name === "tel-aviv-settings")).at(-1);
  await use("jake99", 'return gh.editIssue("team/game",' + own.number + ",{body:" + JSON.stringify(fake) + "})");
  assert.equal((await look("alice")).rules.automatic, false, "touching the owner's note turns protection back on");
  await use("alice", 'return guard.setRules("team/game", false)');
  const { tools } = await import("../src/mcp.mjs");
  assert.ok(!tools.some((t) => /approve|decide|rule|accept|merge/.test(t.name)), "no AI can approve");
});

test("automatic works when the owner picks it", async () => {
  await use("alice", 'return guard.setRules("team/game", true)');
  put("jake99", "src/auto.lua", "auto\n");
  assert.equal((await share("jake99", "Auto")).added_to_main, true);
  await use("alice", 'return guard.setRules("team/game", false)');
  await look("alice");
  put("jake99", "src/auto2.lua", "auto\n");
  assert.equal((await share("jake99", "Auto 2")).added_to_main, false);
  await click("alice", (await wants("approve"))[0]);
  assert.deepEqual(await wants("outside"), [], "allowed work isn't reported as going around the owner");
});

test("a busy automatic project doesn't raise a false alarm", async () => {
  await use("alice", 'return guard.setRules("team/game", true)');
  const real = [...hub.db.activity], top = real[0];
  for (let i = 0; i < 250; i++) {
    hub.db.activity.unshift({ ...top, id: 5000 + i, before: top.after, after: top.after, activity_type: "pr_merge", actor: { login: "jake99" } });
    if (i % 60 === 59) { await use("alice", 'return guard.settle("team/game")'); assert.deepEqual(await wants("outside"), []); }
  }
  const s = await ask("sam", "get_latest");
  assert.ok(!s.error, JSON.stringify(s));
  hub.db.activity = real;
  await use("alice", 'return guard.setRules("team/game", false)');
});

