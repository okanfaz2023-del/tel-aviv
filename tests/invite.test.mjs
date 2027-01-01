import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { hub, box, ask } from "./world.mjs";

test("an invited friend only has to say connect me", async () => {
  const to = join(box, "sam", "fresh");
  assert.match((await ask("sam", "connect_project", { folder: to })).text, /no invitation waiting for sam.*share this project with sam/);
  hub.db.waiting = [{ id: 7, for: "sam", repository: { full_name: "Team/Game" }, inviter: { login: "alice" } }];
  const found = await ask("sam", "connect_project", { folder: to });
  assert.match(found.text, /Team\/Game from alice.*Ask the user if they want to join/);
  assert.equal(hub.db.waiting.length, 1, "nothing is accepted before they say so");
  assert.match((await ask("sam", "connect_project", { folder: to, repo: "someone/else" })).text, /doesn't have access/);
  assert.equal(hub.db.waiting.length, 1);
  const r = await ask("sam", "connect_project", { folder: to, repo: "Team/Game", name: "Sam" });
  assert.equal(r.project, "team/game", JSON.stringify(r));
  assert.equal(hub.db.waiting.length, 0);
  assert.ok(existsSync(join(to, "src", "door.lua")), "and the project is on their computer");
  rmSync(to, { recursive: true, force: true });
});
