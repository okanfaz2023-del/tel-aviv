import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { box, ask, use, hub } from "./world.mjs";

// In a live game anyone can wreck anything, so everything has to be able to come back.
const store = join(box, "studio.json");
process.env.TEL_AVIV_TEST_STUDIO = join(dirname(new URL(import.meta.url).pathname.slice(1)), "fake-studio.mjs"); process.env.FAKE_STUDIO = store;
const b64 = (x) => Buffer.from(x).toString("base64"), state = () => JSON.parse(readFileSync(store, "utf8")), edit = (fn) => { const s = state(); fn(s.games.FUN, s); writeFileSync(store, JSON.stringify(s)); };
const live = '{id:"88",name:"Rush"}', watch = (who = "alice") => use(who, "return net.watch(" + live + ")");
const needs = async (who = "alice") => (await use(who, 'return data.teamData("team/game")')).needs.filter((n) => n.kind === "lost");
const fun = { id: "FUN", name: "Rush", placeId: 88, persistedToCloud: true, mode: "Edit" }, real = { id: "REAL", name: "Big game", placeId: 77, persistedToCloud: true, mode: "Edit" };
const houses = Object.fromEntries(Array.from({ length: 20 }, (_, i) => ["Workspace/Map/House" + i, b64("house " + i)]));
writeFileSync(store, JSON.stringify({ games: { FUN: { ...houses, "Workspace/Map/Tower": b64("tall tower"), "ServerScriptService/Shop": b64("print('shop')") }, REAL: { "Workspace/Town": b64("years") } }, windows: [fun, real], log: [] }));

test("anything wrecked comes back, and nobody else's work moves", async () => {
  hub.db.admins = ["alice"];
  assert.match((await ask("alice", "studio_put_back", { parts: ["Workspace/Map/Tower"] })).text, /isn't building live/);
  await use("alice", 'return guard.setLive("team/game",' + live + ")");
  assert.match((await ask("alice", "studio_put_back", { parts: ["Workspace/Map/Tower"] })).text, /no copies of Rush yet/);
  assert.equal((await watch()).pieces, 22);
  // Somebody's AI ruins the tower and the shop. Someone else is building at the same time.
  edit((g) => { g["Workspace/Map/Tower"] = b64("rubble"); delete g["ServerScriptService/Shop"]; g["Workspace/Map/Bridge"] = b64("new bridge"); });
  await watch();
  const r = await ask("alice", "studio_put_back", { parts: ["Workspace/Map/Tower", "ServerScriptService/Shop"] });
  assert.deepEqual(r.put_back, ["Workspace/Map/Tower", "ServerScriptService/Shop"], JSON.stringify(r));
  let g = state().games.FUN;
  assert.deepEqual([g["Workspace/Map/Tower"], g["ServerScriptService/Shop"], g["Workspace/Map/Bridge"]], [b64("tall tower"), b64("print('shop')"), b64("new bridge")]);
  // Changed their mind: what was there before is a copy too.
  await ask("alice", "studio_put_back", { parts: ["Workspace/Map/Tower"] });
  assert.equal(state().games.FUN["Workspace/Map/Tower"], b64("rubble"));
  // Wrecked and never looked at by the watcher: asking still works.
  edit((g) => { delete g["Workspace/Map/House3"]; });
  await ask("alice", "studio_put_back", { parts: ["Workspace/Map/House3"] });
  assert.equal(state().games.FUN["Workspace/Map/House3"], houses["Workspace/Map/House3"]);
  assert.match((await ask("alice", "studio_put_back", { parts: ["Workspace/Map"], minutes_ago: 500 })).text, /oldest copy here/);
  assert.deepEqual((await ask("alice", "studio_put_back", { parts: ["Workspace/Nope"] })).not_found_or_already_that_way, ["Workspace/Nope"]);
});

test("a big wipe is noticed by itself and one click returns it", async () => {
  await watch();
  edit((g) => { delete g["Workspace/Map/House1"]; });
  assert.equal((await watch()).lost, 0, "deleting one thing is normal building");
  edit((g) => { for (let i = 5; i < 20; i++) delete g["Workspace/Map/House" + i]; });
  assert.equal((await watch()).lost, 15);
  const [n] = await needs();
  assert.match(n.text, /15 things in Rush just got deleted/); assert.match(n.detail, /Workspace\/Map\/House5/);
  edit((g) => { g["Workspace/Map/Tower"] = b64("rebuilt meanwhile"); });
  const r = await use("alice", "return net.putBack(" + live + "," + JSON.stringify({ keys: n.keys, from: n.from }) + ")");
  assert.equal(r.put_back.length, 15, JSON.stringify(r));
  const g = state().games.FUN;
  assert.deepEqual([g["Workspace/Map/House7"], g["Workspace/Map/House1"], g["Workspace/Map/Tower"]], [houses["Workspace/Map/House7"], undefined, b64("rebuilt meanwhile")]);
  assert.deepEqual(await needs(), [], "the warning goes away once it's back");
  // Moving everything into another folder isn't a wipe.
  edit((g) => { for (const k of Object.keys(g)) if (/House/.test(k)) { g[k.replace("/Map/", "/Old map/")] = g[k]; delete g[k]; } });
  assert.equal((await watch()).lost, 0);
  // Meant to do it: leave it, and it doesn't come up again.
  edit((g) => { for (const k of Object.keys(g)) if (/House/.test(k)) delete g[k]; });
  assert.ok((await watch()).lost > 10); await use("alice", "net.dismiss(" + live + ");return 1");
  assert.equal((await watch()).lost, 0); assert.deepEqual(await needs(), []);
});

test("small games get the warning too", async () => {
  const look = async (before, after) => {
    edit((g) => { for (const k of Object.keys(g)) delete g[k]; Object.assign(g, before); }); await watch(); await use("alice", "net.dismiss(" + live + ");return 1");
    edit((g) => { for (const k of Object.keys(g)) delete g[k]; Object.assign(g, after); }); return (await watch()).lost;
  };
  const game = (n, more) => ({ ...Object.fromEntries(Array.from({ length: n }, (_, i) => ["Workspace/Thing" + i, b64("thing " + i)])), ...more }), city = { "Workspace/City": b64("city ".repeat(2000)) }, sky = { "Lighting/Sky": b64("sky"), "Lighting/Fog": b64("fog"), "TextChatService/Chat": b64("chat") };
  const before = Object.keys(state().games.FUN).length ? { ...state().games.FUN } : {};
  assert.equal(await look(game(7), {}), 7); assert.match((await needs())[0].text, /^7 things in Rush/);
  assert.equal(await look(game(1), {}), 1); assert.match((await needs())[0].text, /^1 thing in Rush/);
  assert.equal(await look(game(2, sky), sky), 2, "the sky every game has doesn't count as still being there");
  assert.equal(await look(game(4, { "ServerScriptService/Shop": b64("shop") }), { "ServerScriptService/Shop": b64("shop") }), 4, "the whole map, with one script left");
  assert.equal(await look(game(3, city), game(3)), 1, "one model that was most of the game");
  // Ordinary building in a small game stays quiet.
  assert.equal(await look(game(7), game(6)), 0); assert.equal(await look(game(3), game(2)), 0); assert.equal(await look(game(2, sky), game(2)), 0);
  await look(before, before);
});

test("only the live game is ever looked at, and two at once take turns", async () => {
  edit((g, s) => { s.windows = [real]; });
  assert.match((await watch()).error, /Open that game in Roblox Studio first/);
  edit((g, s) => { s.windows = [fun, real]; });
  const all = await Promise.all([watch(), watch(), ask("alice", "studio_put_back", { parts: ["Workspace/Map/Tower"] }), watch()]);
  for (const r of all) assert.ok(!r.error, JSON.stringify(r));
  assert.ok(!state().log.some((l) => l[0] === "REAL")); assert.deepEqual(state().games.REAL, { "Workspace/Town": b64("years") });
  assert.ok(!readdirSync(join(box, "alice/home/safe/live-88")).includes("busy"));
});

test("setup by asking: only the owner, with the steps if there's no game yet", async () => {
  assert.match((await ask("jake99", "studio_open", { go_live: false })).text, /Only the project's owner/);
  const back = await ask("alice", "studio_open", { go_live: false });
  assert.match(back.studio, /^telaviv-game/, JSON.stringify(back));
  assert.match((await ask("jake99", "studio_open", { go_live: true })).text, /Only the project's owner/);
  edit((g, s) => { s.windows = []; });
  assert.match((await ask("alice", "studio_open", { go_live: true })).text, /Publish to Roblox\. 3\. Turn on Team Create/);
});
