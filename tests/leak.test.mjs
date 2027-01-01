import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, rmSync } from "node:fs";
import { git, path, remote, box, ask, job } from "./world.mjs";

const key = "sk-proj-" + "a1B2c3D4".repeat(6);
const save = (who, file, text, title) => { if (text === null) rmSync(path(who, file)); else writeFileSync(path(who, file), text); git(path(who), "add", "-A"); git(path(who), "commit", "-qm", title); };
// Everything anyone on the team could read, on every branch and in every old version.
const online = () => git(box, "--git-dir=" + remote, "log", "--all", "-p", "--format=%H %s%n%b");

test("a key that was saved and then deleted never leaves with shared work", async () => {
  save("alice", "config.lua", 'key = "' + key + '"\n', "add key");
  save("alice", "config.lua", "key = nil\n", "remove key");
  save("alice", "good.lua", "good\n", "good part");
  const r = await ask("alice", "share_work", { title: "Good part" });
  assert.equal(r.shared, true, JSON.stringify(r));
  assert.ok(!online().includes(key), "the key is on GitHub");
  assert.match(online(), /good\.lua/);
});

test("a key that was saved and then deleted never leaves with a job", async () => {
  save("alice", "other.lua", 'key = "' + key + '"\n', "add key");
  save("alice", "other.lua", null, "remove key");
  const r = await ask("alice", "send_job", job());
  assert.equal(r.sent, true, JSON.stringify(r));
  assert.ok(!online().includes(key), "the key is on GitHub");
});

test("deleting a key in the folder isn't enough to send the folder while it's still in there", async () => {
  save("alice", "third.lua", 'key = "' + key + '"\n', "add key");
  assert.match((await ask("alice", "share_work", { title: "Oops" })).text, /third\.lua.*real key/);
  assert.match((await ask("alice", "send_job", job())).text, /third\.lua.*real key/);
  save("alice", "third.lua", null, "remove key");
  assert.ok(!online().includes(key));
});

test("work saved here, shared, and then built on by a friend comes back without a clash", async () => {
  await ask("alice", "get_latest"); await ask("jake99", "get_latest");
  save("alice", "src/door.lua", "one\ntwo from alice\nthree\n", "door");
  // Shared on its own branch and added later, so this folder hasn't moved on.
  const a = await ask("alice", "share_work", { title: "Door", add_to_main: false });
  assert.equal(a.shared, true, JSON.stringify(a));
  save("alice", "mine.lua", "more\n", "more");
  const b = path("jake99");
  git(b, "fetch", "-q", "origin"); git(b, "merge", "-q", "--no-ff", "-m", "add door", git(b, "for-each-ref", "--sort=-committerdate", "--count=1", "--format=%(refname)", "refs/remotes/origin/tel-aviv/alice"));
  save("jake99", "src/door.lua", "one\ntwo from alice and jake\nthree\n", "door again");
  git(b, "push", "-q", "origin", "HEAD:main");
  const r = await ask("alice", "get_latest");
  assert.deepEqual(r.updated, ["src/door.lua"], JSON.stringify(r));
  assert.equal(readFileSync(path("alice", "src/door.lua"), "utf8"), "one\ntwo from alice and jake\nthree\n");
  assert.equal(readFileSync(path("alice", "mine.lua"), "utf8"), "more\n", "unshared work is still here");
});
