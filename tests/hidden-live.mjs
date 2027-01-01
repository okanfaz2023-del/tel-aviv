// The real windows: a friend's build with a script in it, read and refused by clicking. With a pretend Studio.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { box, hub, ask, path } from "./world.mjs";
import { until, start, ended, windows, close, press } from "./windows.mjs";
import { rbxm } from "./rbxm.mjs";

const shot = async (id, name) => process.env.SHOTS && (await import("node:child_process")).execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", process.env.SHOTS, String(id), name]);
test("a hidden script can't be let in without seeing it", async () => {
  hub.db.admins = ["alice"];
  const c = start("alice"), tmp = join(box, "alice/home/tmp"), shown = () => { try { return JSON.parse(readFileSync(join(tmp, readdirSync(tmp).find((f) => /^team-.*json$/.test(f))), "utf8")); } catch { return {}; } };
  const w = await until("the window", () => windows(c).team);
  const f = path("jake99", "studio/Workspace/Map/Tower.rbxm"); mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, rbxm([["Model", "Tower"], ["Script", "Shop", "-- makes the tower glow\nlocal m = require(123456789)\nm()"], ["LocalScript", "Lights", "print('on')"]]));
  await ask("jake99", "share_work", { title: "Tower by the bridge" });
  let p = await until("the popup", () => windows(c).popup, 40000);
  await until("the row", () => shown().data?.needs[0]?.warn);
  assert.equal(shown().data.needs[0].full, undefined);
  press(p, "Read what''s inside"); await new Promise((r) => setTimeout(r, 800));
  await shot(p, "popup"); await shot(w, "team");
  press(p, "Later"); await until("it to close", () => !windows(c).popup);
  // The button in the window leads to the same popup, not straight in.
  press(w, "read it first");
  p = await until("the popup again", () => windows(c).popup);
  assert.equal(hub.db.pulls[0].merged_at, null);
  press(p, "Say no");
  await until("it to be refused", () => hub.db.pulls[0].state === "closed"); assert.equal(hub.db.pulls[0].merged_at, null);
  close(w); await until("it to close", () => ended(c));
});
