import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, rmSync, appendFileSync } from "node:fs";
import { git, path, remote, real, box, ask } from "./world.mjs";
import { main, put, read, look, g, at, finish, flow, lines, shared, letIn, begin, switchOn } from "./step-world.mjs";

test("the same lines are never guessed at, and big mistakes and keys stay home", async () => {
  await begin(); await switchOn(); finish("Start", { "src/Combat.lua": lines({ 2: "alice's line" }), "knife.txt": "a knife\n" }); await flow(3); assert.equal(read(path("jake99", "knife.txt")), "a knife\n");
  const mine = lines({ 2: "alice's line", 25: "jake's second try" });
  put(path("jake99", "src/Combat.lua"), mine); finish("Her line 25", { "src/Combat.lua": lines({ 2: "alice's line", 25: "alice was here" }), "extra.txt": "1\n" });
  await flow();
  assert.equal(read(path("jake99", "src/Combat.lua")), mine, "his is as he left it"); assert.ok(!existsSync(path("jake99", "extra.txt")), "all or nothing");
  const c = (await look("jake99")).needs.find((x) => /same lines/.test(x.text)); assert.match(c.detail, /src\/Combat\.lua/);
  // His Codex is told the moment it shares, and puts the two together.
  const s = await ask("jake99", "share_work", { title: "Second try" }); assert.match(s.text, /get_latest/);
  const l = await ask("jake99", "get_latest"); put(path("jake99", "src/Combat.lua"), lines({ 2: "alice's line", 25: "both of us" }));
  assert.ok(!(await ask("jake99", "get_latest", { combined: ["src/Combat.lua"], version: l.version })).error); await flow();
  assert.equal(read(path("jake99", "extra.txt")), "1\n"); assert.ok(!(await look("jake99")).needs.some((x) => /same lines/.test(x.text)));

  const before = git(box, "--git-dir=" + remote, "rev-parse", "main");
  finish("Oops", { "config.txt": "token = ghp_" + "aB3dE6".repeat(6) + "\n" }); await flow();
  assert.equal(git(box, "--git-dir=" + remote, "rev-parse", "main"), before); assert.match((await look("alice")).needs.find((x) => /didn't go to the team/.test(x.text)).detail, /config\.txt/);
  g("rm", "-q", "config.txt"); finish("Key out", {}); await flow(); assert.ok(!(await look("alice")).needs.some((x) => /didn't go to the team/.test(x.text)));
  g("rm", "-qr", "--", "."); g("commit", "-qm", "gone"); g("push", "-q", "origin", "HEAD:main"); const kept = git(box, "--git-dir=" + remote, "rev-parse", "main"); await flow();
  assert.equal(git(box, "--git-dir=" + remote, "rev-parse", "main"), kept, "wiping everything doesn't spread"); assert.ok(existsSync(path("jake99", "knife.txt")));
  assert.match((await look("alice")).needs.find((x) => /didn't go to the team/.test(x.text)).detail, /deletes \d+ files/);
});

test("an AI that stops without sharing is told what nobody else has yet", async () => {
  await ask("jake99", "get_latest"); const c = await ask("jake99", "claim", { title: "Spear", areas: ["spear.txt", "other"] }); put(path("jake99", "spear.txt"), "done\n");
  const r = await ask("jake99", "release", { number: c.number }); assert.deepEqual(r.not_shared, ["spear.txt"], JSON.stringify(r)); assert.match(r.next, /share_work now/);
  const d = await ask("jake99", "claim", { title: "Spear", areas: ["spear.txt"] }); assert.ok(d.number, JSON.stringify(d)); const sent = await ask("jake99", "share_work", { title: "Spear" }); assert.equal(sent.shared, true, JSON.stringify(sent));
  assert.equal((await ask("jake99", "release", { number: d.number })).not_shared, undefined, "already on its way to the owner");
});
