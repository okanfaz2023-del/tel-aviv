import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, rmSync, appendFileSync } from "node:fs";
import { git, path, remote, real, box, ask } from "./world.mjs";
import { main, put, read, look, g, at, finish, flow, lines, shared, letIn, begin, switchOn } from "./step-world.mjs";

test("what she's changing in her own folder is never touched", async () => {
  await begin(); await switchOn(); finish("Start", { "knife.txt": "a knife\n" }); await flow(3); assert.equal(read(path("jake99", "knife.txt")), "a knife\n");

  // Now he changes a file she's halfway through, and something her folder ignores.
  const add = async (title, files) => { for (const [f, t] of Object.entries(files)) put(path("jake99", f), t); await ask("jake99", "share_work", { title }); await letIn(); };
  put(main("knife.txt"), "she's on it\n"); await add("Sharper", { "knife.txt": "a whole knife\n" }); await flow();
  assert.equal(read(main("knife.txt")), "she's on it\n");
  let w = (await look("alice")).needs.find((x) => /waiting for your folder/.test(x.text)); assert.match(w.detail, /knife\.txt/); assert.ok(w.say);
  g("checkout", "-q", "--", "knife.txt"); await flow(); assert.equal(read(main("knife.txt")), "a whole knife\n");
  assert.ok(!(await look("alice")).needs.some((x) => /waiting for your folder/.test(x.text)), "it goes away by itself");
  // Her finished work that isn't on GitHub yet is hers to send.
  put(main("notes.txt"), "still typing\n"); g("add", "notes.txt"); g("commit", "-qm", "Only here so far"); const head = g("rev-parse", "HEAD"); await flow();
  assert.equal(g("rev-parse", "HEAD"), head); assert.ok(!/notes/.test(shared()));
  g("push", "-q", "origin", "HEAD:main"); await flow(); assert.equal(read(path("jake99", "notes.txt")), "still typing\n");
});
