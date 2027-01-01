import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { hub, box, git, path, ask, agent, use, job } from "./world.mjs";

const look = (who) => use(who, 'return data.teamData("team/game")');

test("the window shows who is on what, jobs and everything that changed", async () => {
  await ask("jake99", "claim", { title: "Town map", areas: ["maps/town"] });
  const s = await ask("alice", "send_job", job());
  let d = await look("alice");
  const jake = d.people.find((x) => x.login === "jake99");
  assert.deepEqual([jake.name, jake.online, jake.working[0].title], ["Jake", true, "Town map"]);
  assert.equal(d.people[0].name, "you");
  assert.equal(d.people.find((x) => x.login === "sam").set_up, false);
  assert.deepEqual([d.jobs[0].state, d.jobs[0].where, d.jobs[0].mine], ["waiting", "Jake's Codex", false]);
  assert.equal((await look("jake99")).jobs[0].mine, true);

  await agent("jake99", ["run:codex"]);
  writeFileSync(path("alice", "src/door.lua"), "shared\n");
  await ask("alice", "share_work", { title: "Better door", add_to_main: true });
  git(path("jake99"), "pull", "-q", "origin", "main");
  writeFileSync(path("jake99", "typed.txt"), "x");
  git(path("jake99"), "add", "typed.txt"); git(path("jake99"), "commit", "-qm", "by hand"); git(path("jake99"), "push", "-q", "origin", "HEAD:main");
  d = await look("alice");
  assert.equal(d.jobs.length, 0);
  const texts = d.feed.map((f) => f.who + " " + f.text);
  for (const t of ["Jake started Town map", "you sent Jake's Codex a job: Door sounds", "Jake finished Door sounds", "you added to the project: Better door", "T changed the project: by hand"]) assert.ok(texts.includes(t), t + " in " + texts.join(" | "));
  const done = d.feed.find((f) => f.text === "finished Door sounds");
  assert.deepEqual(done.files, ["sounds/door.wav"]);

  const file = await use("alice", "return team.fetchFile(" + JSON.stringify(path("alice")) + "," + JSON.stringify({ commit: done.commit, ref: done.ref, path: "sounds/door.wav" }) + ")");
  assert.equal(readFileSync(file).length, 12, file);
  assert.match((await use("alice", "return team.fetchFile(" + JSON.stringify(path("alice")) + ',{commit:"--upload-pack=x",ref:"x",path:"x"})')).error, /can't be opened/);
  await ask("alice", "cancel_job", { job: s.job });
});

test("a finished job turns up in the sender's chat by itself, with pictures", async () => {
  await ask("alice", "overview");
  const s = await ask("alice", "send_job", job({ title: "Icon" }));
  await agent("jake99", ["run:codex"], { FAKE_CODEX: "picture" });
  const o = await ask("alice", "overview");
  assert.deepEqual(o.news?.map((n) => [n.job, n.meaning]), [[s.job, "finished"]], JSON.stringify(o.news));
  assert.equal((await ask("alice", "overview")).news, undefined, "told once");
  const r = await ask("alice", "get_result", { job: s.job });
  assert.equal(r.pictures, 1);
  assert.ok(r.open.every((f) => readFileSync(f).length));
});

test("what every chat has to read stays small", async () => {
  // As on a computer without Roblox Studio. With it, see roblox.test.mjs.
  process.env.TEL_AVIV_TEST_API ??= "none";
  const { handle, tools } = await import("../src/mcp.mjs");
  const size = (await handle({ method: "initialize" })).instructions.length + JSON.stringify((await handle({ method: "tools/list" })).tools).length;
  assert.ok(size < 10500, "now " + size + " letters");
  assert.ok(!tools.some((t) => /progress/.test(t.name)), "nothing asks the AI to keep notes");
});

test("unchanged answers from GitHub aren't downloaded again", async () => {
  const before = hub.db.unchanged;
  await use("alice", 'await data.teamData("team/game"); await data.teamData("team/game"); return 1');
  assert.ok(hub.db.unchanged - before >= 5);
});

test("needs you lists what is waiting on this person, until it's dealt with", async () => {
  const of = async (who) => (await look(who)).needs.map((n) => [n.kind, n.text]);
  const s = await ask("alice", "send_job", job({ title: "Lamp" }));
  assert.ok((await of("jake99")).some((n) => n[1] === "Alice has a job for your Codex: Lamp"));
  assert.ok(!(await of("alice")).some((n) => n[1].includes("Lamp")), "the sender has nothing to do yet");
  await agent("jake99", ["run:codex"]);
  assert.ok(!(await of("jake99")).some((n) => n[1].includes("Lamp")));
  const done = (await look("alice")).needs.find((n) => n.text === "Jake finished Lamp");
  assert.match(done.say, new RegExp("job " + s.job + ", Lamp"));
  assert.ok(done.commit);
  const used = await ask("alice", "use_result", { job: s.job });
  assert.equal(used.error, false, JSON.stringify(used));
  assert.ok(!(await of("alice")).some((n) => n[1].includes("Lamp")), "gone once it's brought in");

  const no = await ask("alice", "send_job", job({ title: "Fence" }));
  await agent("jake99", ["decline"]);
  assert.ok((await of("alice")).some((n) => n[0] === "problem" && n[1] === "Jake said no to Fence"));
  await ask("alice", "get_result", { job: no.job });
  assert.ok(!(await of("alice")).some((n) => n[1].includes("Fence")), "gone once the user's AI has told them");

  await ask("alice", "send_job", job({ title: "Roof" }));
  await agent("jake99", ["run:codex"], { FAKE_CODEX: "blocked" });
  const roof = (await look("alice")).needs.find((n) => n.text.includes("Roof"));
  assert.match(roof.text, /something was missing/);
  await use("alice", "util.hide(" + JSON.stringify(roof.key) + "," + JSON.stringify(roof.state) + "); return 1");
  assert.ok(!(await of("alice")).some((n) => n[1].includes("Roof")), "gone once hidden");
});
