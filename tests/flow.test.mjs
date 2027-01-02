import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import { hub, git, path, ask, agent } from "./world.mjs";

const put = (who, file, text) => { mkdirSync(dirname(path(who, file)), { recursive: true }); writeFileSync(path(who, file), text); };
const get = (who, file) => readFileSync(path(who, file), "utf8");
const share = (who, title) => ask(who, "share_work", { title });

test("finished work merges by itself and reaches everyone's folder", async () => {
  await ask("alice", "claim", { title: "Shop", areas: ["shop"] });
  put("alice", "shop/menu.lua", "menu\n");
  const s = await share("alice", "Shop menu");
  assert.equal(s.added_to_main, true, JSON.stringify(s));
  assert.match(hub.db.pulls.at(-1).head.ref, /^tel-aviv\/alice\//, "on its own branch");
  await agent("jake99", []);
  assert.equal(get("jake99", "shop/menu.lua"), "menu\n", "nobody had to ask for it");
});

test("nothing moves while a file is being written, and then it comes by itself", async () => {
  put("jake99", "maps/town.lua", "half done\n");
  put("alice", "shop/prices.lua", "prices\n");
  await share("alice", "Prices");
  const typing = setInterval(() => put("jake99", "maps/town.lua", "half done\n"), 100);
  await agent("jake99", []); clearInterval(typing);
  assert.ok(!existsSync(path("jake99", "shop/prices.lua")));
  await new Promise((r) => setTimeout(r, 1200)); await agent("jake99", []);
  assert.equal(get("jake99", "shop/prices.lua"), "prices\n"); assert.equal(get("jake99", "maps/town.lua"), "half done\n");
  assert.equal((await share("jake99", "Town")).added_to_main, true);
  assert.equal(get("jake99", "shop/prices.lua"), "prices\n", "sharing brings it in");
  await agent("alice", []);
  assert.equal(get("alice", "maps/town.lua"), "half done\n");
});

test("a busy moment on GitHub is retried, and project rules are respected", async () => {
  hub.db.busy = 3;
  put("alice", "a.lua", "a\n");
  assert.equal((await share("alice", "Busy")).added_to_main, true);
  hub.db.rule = "At least 1 approving review is required.";
  put("alice", "b.lua", "b\n");
  const r = await share("alice", "Needs approval");
  hub.db.rule = "";
  assert.deepEqual([r.added_to_main, /approving review/.test(r.note)], [false, true], JSON.stringify(r));
  assert.equal(hub.db.pulls.at(-1).state, undefined, "left open for that approval");
  assert.equal((await share("alice", "Approved now")).added_to_main, true);
});

test("undo takes out one piece and keeps what came after", async () => {
  await ask("jake99", "get_latest");
  put("jake99", "shop/menu.lua", "broken\n"); put("jake99", "shop/bad.lua", "bad\n");
  await share("jake99", "Broken shop");
  await ask("alice", "get_latest");
  put("alice", "later.lua", "later\n");
  await share("alice", "Later thing");
  assert.match((await ask("alice", "undo_work", { title: "nope" })).text, /Recently added: Later thing/);
  const u = await ask("alice", "undo_work", { title: "broken shop" });
  assert.equal(u.undone, "Broken shop", JSON.stringify(u));
  assert.equal(get("alice", "shop/menu.lua"), "menu\n");
  assert.ok(!existsSync(path("alice", "shop/bad.lua")));
  assert.equal(get("alice", "later.lua"), "later\n");
  assert.match((await ask("alice", "undo_work", { title: "broken shop" })).text, /already been taken out|more than one/);
  await agent("jake99", []);
  assert.equal(get("jake99", "shop/menu.lua"), "menu\n", "and for everyone");
  assert.equal(git(path("jake99"), "status", "--porcelain"), "");
});
