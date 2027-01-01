// The real windows, going live and getting a wiped game back, all by clicking. With a pretend Studio.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { box, hub, use } from "./world.mjs";
import { until, start, ended, windows, close, press } from "./windows.mjs";

const store = join(box, "studio.json"), b64 = (x) => Buffer.from(x).toString("base64");
process.env.TEL_AVIV_TEST_STUDIO = join(dirname(new URL(import.meta.url).pathname.slice(1)), "fake-studio.mjs"); process.env.FAKE_STUDIO = store;
const state = () => JSON.parse(readFileSync(store, "utf8")), edit = (fn) => { const s = state(); fn(s.games.FUN, s); writeFileSync(store, JSON.stringify(s)); };

test("the owner goes live with two clicks, and a wiped game comes back with one", async () => {
  hub.db.admins = ["alice"];
  const houses = Object.fromEntries(Array.from({ length: 12 }, (_, i) => ["Workspace/Map/House" + i, b64("house " + i)])), tmp = join(box, "alice/home/tmp");
  writeFileSync(store, JSON.stringify({ games: { FUN: houses }, windows: [], log: [] }));
  const c = start("alice"), shown = () => { try { return JSON.parse(readFileSync(join(tmp, readdirSync(tmp).find((f) => /^team-.*json$/.test(f))), "utf8")); } catch { return {}; } };
  const live = async () => (await use("alice", 'return (await guard.rules("team/game")).live'))?.name;
  const w = await until("the window", () => windows(c).team);
  await until("the project", () => shown().data?.rules?.roblox);
  // No game yet: it says how to make one.
  await new Promise((r) => setTimeout(r, 1500));
  press(w, "roblox: own copies");
  let p = await until("the steps", () => windows(c).popup);
  press(p, "OK");
  await until("it to close", () => !windows(c).popup);
  edit((g, s) => { s.windows = [{ id: "FUN", name: "Rush", placeId: 88, persistedToCloud: true, mode: "Edit" }]; });
  press(w, "roblox: own copies");
  p = await until("the question", () => windows(c).popup);
  assert.equal(await live(), undefined, "nothing happens before the click");
  press(p, "Build live here");
  await until("it to go live", live);
  await until("the first copies", () => /copies are kept/.test(shown().status), 30000);
  // Someone's AI clears the whole map.
  edit((g) => { for (const k of Object.keys(g)) delete g[k]; g["Workspace/Oops"] = b64("oops"); });
  p = await until("the warning", () => windows(c).popup, 30000);
  assert.match(shown().data.needs[0].text, /12 things in Rush/);
  press(p, "Put it back");
  await until("everything to be back", () => Object.keys(houses).every((k) => state().games.FUN[k] === houses[k]));
  assert.equal(state().games.FUN["Workspace/Oops"], b64("oops"), "nothing else is touched");
  await until("the warning to go", () => !shown().data.needs.length, 30000);
  press(w, "roblox: live");
  await until("own copies again", async () => !(await live()));
  close(w);
  await until("it to close", () => ended(c));
});
