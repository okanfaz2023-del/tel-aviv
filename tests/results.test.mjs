import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { hub, box, git, path, ask, agent, job, runs, log } from "./world.mjs";

test("blocked, failing tools, differences and leaks all reach the sender", async () => {
  const go = async (mode) => {
    const s = await ask("alice", "send_job", job());
    await agent("jake99", ["run:codex"], { FAKE_CODEX: mode });
    return { job: s.job, ...(await ask("alice", "get_result", { job: s.job })) };
  };
  const b = await go("blocked");
  assert.equal(b.state, "blocked");
  assert.equal(b.missing[0].fix, "Turn it on in Blender.");
  assert.equal((await ask("alice", "use_result", { job: b.job })).error, true);
  assert.match((await go("toolfail")).problems[0], /Blender isn't answering/);
  assert.deepEqual((await go("different")).differences, ["The sound is 1 second, not 2."]);
  const l = await go("leak");
  assert.equal(l.state, "failed");
  assert.match(l.summary, /key.txt/);
});

test("clashing changes stop without touching anything", async () => {
  const s = await ask("alice", "send_job", job({ areas: ["src"] }));
  await agent("jake99", ["run:codex"], { FAKE_CODEX: "clash" });
  writeFileSync(path("alice", "src/door.lua"), "mine\n");
  const r = await ask("alice", "use_result", { job: s.job });
  assert.match(r.text, /nothing was replaced.*src\/door.lua/);
  assert.equal(readFileSync(path("alice", "src/door.lua"), "utf8"), "mine\n");
});
