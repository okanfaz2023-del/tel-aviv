import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { hub, box, git, path, ask, agent, job, runs, log } from "./world.mjs";

test("two people can't claim the same part", async () => {
  const c = await ask("alice", "claim", { title: "Maps", areas: ["maps/town"] });
  assert.ok(c.number, JSON.stringify(c));
  assert.match((await ask("jake99", "claim", { title: "Town", areas: ["Maps/Town/shop.rbxm"] })).text, /alice has maps\/town/);
  assert.ok((await ask("jake99", "claim", { title: "Other", areas: ["maps/townhall"] })).number);
  assert.match((await ask("jake99", "release", { number: c.number })).text, /belongs to alice/);
  assert.equal((await ask("alice", "release", { number: c.number })).error, false);
  assert.ok((await ask("jake99", "claim", { title: "Town", areas: ["maps/town"] })).number, "a finished part is free again");
  // Both at the same moment: the earlier one wins.
  hub.db.afterAdd = (i) => { hub.db.afterAdd = null; hub.db.issues.splice(-1, 0, { ...i, number: i.number, user: { login: "sam" } }); i.number++; };
  assert.match((await ask("alice", "claim", { title: "UI", areas: ["ui"] })).text, /a moment before you/);
});

test("work is shared, added, and picked up without losing unfinished work", async () => {
  writeFileSync(path("alice", "src/door.lua"), "one\ntwo changed\nthree\n");
  const s = await ask("alice", "share_work", { title: "Door", add_to_main: true });
  assert.equal(s.added_to_main, true, JSON.stringify(s));
  writeFileSync(path("jake99", "notes.txt"), "jake's unfinished work");
  const g = await ask("jake99", "get_latest");
  assert.ok(g.updated?.includes("src/door.lua"), JSON.stringify(g));
  assert.match(readFileSync(path("jake99", "src/door.lua"), "utf8"), /two changed/);
  assert.equal(git(path("jake99"), "status", "--porcelain"), "?? notes.txt");
  assert.equal((await ask("alice", "get_latest")).already_latest, true, "sharing already moved her folder on");
  assert.equal(git(path("alice"), "status", "--porcelain"), "");
  writeFileSync(path("alice", "src/door.lua"), "alice\n");
  await ask("alice", "share_work", { title: "Door 2", add_to_main: true });
  writeFileSync(path("jake99", "src/door.lua"), "jake\n");
  const c = await ask("jake99", "get_latest");
  assert.deepEqual([c.clash, c.files[0].file, readFileSync(c.files[0].team_version, "utf8")], [true, "src/door.lua", "alice\n"], JSON.stringify(c));
  assert.equal(readFileSync(path("jake99", "src/door.lua"), "utf8"), "jake\n");
});

test("passwords and keys never leave the computer", async () => {
  writeFileSync(path("sam", "config.pem"), "x");
  await ask("sam", "connect_project", { name: "Sam" });
  assert.match((await ask("sam", "send_job", job())).text, /config.pem/);
  assert.equal((await ask("sam", "send_job", job({ leave_out: ["config.pem"] }))).sent, true);
  assert.match((await ask("sam", "share_work", { title: "x" })).text, /config.pem/);
  assert.match((await ask("sam", "send_job", job({ instructions: "use ghp_" + "a1B2".repeat(9) }))).text, /real key/);
});
