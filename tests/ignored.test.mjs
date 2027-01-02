import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, rmSync, appendFileSync } from "node:fs";
import { git, path, remote, real, box, ask } from "./world.mjs";
import { main, put, read, look, g, at, finish, flow, lines, shared, letIn, begin, switchOn } from "./step-world.mjs";

test("a file only she has, which her folder ignores, is never written over", async () => {
  await begin(); await switchOn(); finish("Start", { "knife.txt": "a knife\n" }); await flow(3); assert.equal(read(path("jake99", "knife.txt")), "a knife\n");

  const add = async (title, files) => { for (const [f, t] of Object.entries(files)) put(path("jake99", f), t); await ask("jake99", "share_work", { title }); await letIn(); };
  appendFileSync(main(".git/info/exclude"), "\nsaves.txt\n"); put(main("saves.txt"), "her only copy\n");
  await add("Saves", { "saves.txt": "jake's\n" }); await flow();
  assert.equal(read(main("saves.txt")), "her only copy\n"); assert.match((await look("alice")).needs.find((x) => /waiting for your folder/.test(x.text)).detail, /saves\.txt/);
  rmSync(main("saves.txt")); await flow(); assert.equal(read(main("saves.txt")), "jake's\n");
});
