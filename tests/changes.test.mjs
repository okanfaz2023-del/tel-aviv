import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { hub, box, git, path, ask, agent, job, runs, log } from "./world.mjs";

test("if a tool disappears later, there is no Run button and the sender is told", async () => {
  const s = await ask("alice", "send_job", job());
  const shown = await agent("jake99", ["run:codex"], { FAKE_TOOLS: "" });
  assert.deepEqual(shown[0].buttons.map((b) => b.value), ["again", "decline"]);
  const r = await ask("alice", "get_result", { job: s.job });
  assert.equal(r.state, "setup");
  assert.match(r.missing[0].what, /Blender connected to Codex/);
  await ask("alice", "cancel_job", { job: s.job });
  const before = runs();
  await agent("jake99", ["run:codex"]);
  assert.equal(runs(), before, "a cancelled job doesn't run");
});

test("a job changed after sending never runs", async () => {
  const s = await ask("alice", "send_job", job());
  const i = hub.db.issues[s.job - 1], before = runs();
  i.body = i.body.replace("heavy", "evil");
  let shown = await agent("jake99", ["run:codex"]);
  assert.match(shown[0].body, /changed after it was sent/);
  i.body = i.body.replace("evil", "heavy"); i.edited = true;
  shown = await agent("jake99", ["run:codex"]);
  assert.match(shown[0].body, /changed after it was sent/);
  assert.equal(runs(), before);
  i.state = "closed";
});

test("Stop ends a job, and a shutdown is reported", async () => {
  const s = await ask("alice", "send_job", job());
  const t = Date.now();
  await agent("jake99", ["run:codex", "stop"], { FAKE_CODEX: "slow" });
  assert.ok(Date.now() - t < 30000);
  assert.match((await ask("alice", "get_result", { job: s.job })).summary, /Stopped by jake99/);
  const ledger = join(box, "jake99", "home", "ledger.json"), all = JSON.parse(readFileSync(ledger, "utf8"));
  const id = Object.keys(all).find((k) => all[k].number === s.job);
  writeFileSync(ledger, JSON.stringify({ ...all, [id]: { ...all[id], state: "running" } }));
  await agent("jake99", ["recover"]);
  assert.match((await ask("alice", "get_result", { job: s.job })).summary, /was closed while this was running/);
});
