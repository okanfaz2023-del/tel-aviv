import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { hub, box, git, path, ask, agent, job, runs, log } from "./world.mjs";

test("a job goes out, needs one click, and comes back into unfinished work", async () => {
  writeFileSync(path("alice", "src/door.lua"), "one\ntwo changed\nthree\n");
  mkdirSync(path("alice", "private"), { recursive: true });
  writeFileSync(path("alice", "private/ref.txt"), "reference");
  writeFileSync(join(box, "photo.png"), Buffer.from([1, 0, 2]));
  const s = await ask("alice", "send_job", job({ files: ["private/ref.txt", join(box, "photo.png")] }));
  assert.equal(s.sent, true, JSON.stringify(s));
  assert.equal(git(path("alice"), "status", "--porcelain"), "M src/door.lua");

  // Closing the window is not approval.
  const first = await agent("jake99", []);
  assert.equal(first[0].from, "alice sent you a job");
  assert.deepEqual(first[0].buttons.map((b) => b.text), ["Run", "Decline"]);
  assert.match(first[0].full, /private\/ref.txt/);
  assert.equal(runs(), 0);

  await agent("jake99", ["run:codex"]);
  assert.equal(runs(), 1);
  const seen = JSON.parse(readFileSync(log, "utf8").trim());
  assert.match(seen.door, /two changed/);
  assert.match(seen.prompt, /Make a heavy door sound/);
  assert.match(seen.prompt, /Never skip a part/);

  const r = await ask("alice", "get_result", { job: s.job });
  assert.equal(r.state, "ready", JSON.stringify(r));
  assert.deepEqual(r.files, ["sounds/door.wav"]);
  assert.equal(readFileSync(join(r.preview_folder, "sounds/door.wav")).length, 12);
  assert.equal(existsSync(path("alice", "sounds/door.wav")), false);

  // Work done while waiting must survive.
  writeFileSync(path("alice", "src/door.lua"), "one\ntwo changed\nthree and more\n");
  const u = await ask("alice", "use_result", { job: s.job });
  assert.deepEqual(u.brought_in, ["sounds/door.wav"], JSON.stringify(u));
  assert.equal(readFileSync(path("alice", "src/door.lua"), "utf8"), "one\ntwo changed\nthree and more\n");
  assert.deepEqual([...readFileSync(path("alice", "sounds/door.wav"))], [82, 73, 70, 70, 0, 255, 13, 10, 0, 1, 2, 3]);

  await agent("jake99", ["run:codex"]);
  assert.equal(runs(), 1, "a job never runs twice");
});

test("a missing tool is reported before sending, not worked around", async () => {
  const count = hub.db.issues.length;
  const r = await ask("alice", "send_job", job({ tools: ["Roblox_Studio"] }));
  assert.equal(r.sent, false);
  assert.match(JSON.stringify(r.missing), /Roblox_Studio connected to Codex.*Connect the Roblox_Studio tool/);
  assert.equal((await ask("alice", "send_job", job({ ai: "claude" }))).sent, false);
  assert.equal(hub.db.issues.length, count);
});

test("differences must be told to the user before sending", async () => {
  const r = await ask("alice", "send_job", job({ differences: ["Jake doesn't have your sound skill."] }));
  assert.equal(r.reason, "differences");
  const ok = await ask("alice", "send_job", job({ differences: ["Jake doesn't have your sound skill."], differences_accepted: true }));
  assert.equal(ok.sent, true);
  const shown = await agent("jake99", ["decline"]);
  assert.match(shown[0].full, /doesn't have your sound skill/);
  assert.equal((await ask("alice", "get_result", { job: ok.job })).state, "declined");
});
