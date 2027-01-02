import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, rmSync, appendFileSync } from "node:fs";
import { git, path, remote, real, box, ask } from "./world.mjs";
import { main, put, read, look, g, at, finish, flow, lines, shared, letIn, begin, switchOn } from "./step-world.mjs";

test("it's off until the owner says yes, and then the owner's finished work reaches friends by itself", async () => {
  await begin();
  assert.equal((await look("alice")).step, "ask"); assert.equal((await look("jake99")).step, null);
  finish("Better hits", { "src/Combat.lua": lines({ 2: "alice's line" }) }); await flow();
  assert.equal(at(remote, "src/Combat.lua") + "\n", lines(), "nothing goes anywhere before she says yes");
  await switchOn(); await flow(); assert.equal(read(path("jake99", "src/Combat.lua")), lines({ 2: "alice's line" }));

  // He's in the middle of something, in the very same file, and has a new file too.
  put(path("jake99", "src/Combat.lua"), lines({ 2: "alice's line", 25: "jake's line" })); put(path("jake99", "knife.txt"), "half a knife\n");
  finish("Even better hits", { "src/Combat.lua": lines({ 2: "alice's line", 8: "alice again" }) });
  const shown = await flow();
  assert.equal(read(path("jake99", "src/Combat.lua")), lines({ 2: "alice's line", 8: "alice again", 25: "jake's line" }), "her work is in his, and his is still there");
  assert.equal(read(path("jake99", "knife.txt")), "half a knife\n"); assert.equal(git(box, "--git-dir=" + remote, "log", "-1", "--no-merges", "--format=%s", "main"), "Owner's latest version: Even better hits");
  assert.ok(!shown.some(([, p]) => /both changed|already changed/.test(p.title)), "nobody is bothered: " + JSON.stringify(shown));
  assert.ok(!existsSync(path("alice", "knife.txt")) && !/knife/.test(shared()), "his unfinished work stays his");
});

test("work she lets in lands in her own folder, and only then", async () => {
  const s = await ask("jake99", "share_work", { title: "Knife", summary: "Adds a knife you can hold. <!-- hidden --> It is sharp." }); assert.equal(s.added_to_main, false, JSON.stringify(s));
  await flow(); assert.ok(!existsSync(main("knife.txt")), "not before her click");
  put(main("notes.txt"), "still typing\n");
  const n = await letIn(); assert.equal(n.about, "Adds a knife you can hold. It is sharp.", "in plain words, as he wrote it");
  await flow();
  assert.equal(read(main("knife.txt")), "half a knife\n"); assert.equal(read(main("src/Combat.lua")), lines({ 2: "alice's line", 8: "alice again", 25: "jake's line" }));
  assert.equal(read(main("notes.txt")), "still typing\n"); assert.equal(g("status", "--porcelain"), "?? notes.txt"); assert.equal(g("rev-parse", "HEAD"), git(box, "--git-dir=" + real, "rev-parse", "main"));
});
