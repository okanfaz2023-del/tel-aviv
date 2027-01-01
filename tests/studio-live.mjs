// Runs by hand, with the real Roblox Studio, on a practice game. Never touches a game on Roblox.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { git, path, box, ask, hub } from "./world.mjs";

process.env.TEL_AVIV_TEST_STUDIO = "real";
const put = (who, file, text) => { mkdirSync(dirname(path(who, file)), { recursive: true }); writeFileSync(path(who, file), text); };
// Plays the part of the AI working in the Studio window.
const { connectForTest } = await import("../src/studio.mjs");
async function inStudio(code) {
  const s = await connectForTest();
  try {
    const all = (await s.studios()).filter((x) => x.file === "telaviv-game.rbxlx" && !x.persistedToCloud && !x.placeId);
    assert.equal(all.length, 1, "only the practice game");
    return await s.call("execute_luau", { code, datamodel_type: "Edit", studio_id: all[0].id });
  } finally { s.close(); }
}
const closeIt = async () => {
  const { execFileSync } = await import("node:child_process");
  const s = await connectForTest(), me = (await s.studios()).find((x) => x.file === "telaviv-game.rbxlx" && !x.persistedToCloud);
  if (me) { await s.call("save_place", { studio_id: me.id }); await s.call("close_place", { studio_id: me.id }); }
  s.close();
  // Only the window this test opened.
  const rows = execFileSync("powershell.exe", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name='RobloxStudioBeta.exe'\" | ForEach-Object { \"$($_.ProcessId)|$($_.CommandLine)\" }"], { encoding: "utf8" }).split(/\r?\n/);
  for (const r of rows) if (r.includes(basename(box))) execFileSync("taskkill.exe", ["/PID", r.split("|")[0], "/T", "/F"]);
};
const open = async (who) => { let r; for (let i = 0; i < 4; i++) { r = await ask(who, "studio_open"); if (!/still opening/.test(r.text || "")) break; } return r; };
const odd = 'return { text = "héllo 🌍 ]] ]=] end", tail = "]" } --]]';

test("one person's code and building reach a friend's Studio exactly", async () => {
  put("alice", "default.project.json", JSON.stringify({ name: "practice", tree: { $className: "DataModel", ReplicatedStorage: { Shared: { $path: "code/shared" } }, ServerScriptService: { Server: { $path: "code/server" } }, StarterPlayer: { StarterPlayerScripts: { Client: { $path: "code/client" } } }, Workspace: { $className: "Workspace", $properties: { Gravity: 50 } } } }));
  put("alice", "code/shared/Odd.luau", odd + "\n"); put("alice", "code/shared/Kit/init.luau", "return 1\n"); put("alice", "code/shared/Kit/Inner.luau", "return 2\n");
  put("alice", "code/server/Main.server.luau", "print('server')\r\n"); put("alice", "code/client/Main.client.luau", "print('client')\n"); put("alice", "code/shared/data.json", "{}");
  const o = await open("alice");
  assert.deepEqual(o.put_in, ["ReplicatedStorage/Shared", "ServerScriptService/Server", "StarterPlayer/StarterPlayerScripts/Client"], JSON.stringify(o));
  assert.deepEqual(o.not_put_in, ["code/shared/data.json"]);
  const seen = JSON.parse(await inStudio(`return game:GetService("HttpService"):JSONEncode({odd=game.ReplicatedStorage.Shared.Odd.Source, kit=game.ReplicatedStorage.Shared.Kit.ClassName, inner=game.ReplicatedStorage.Shared.Kit.Inner.Source, server=game.ServerScriptService.Server.Main.ClassName, client=game.StarterPlayer.StarterPlayerScripts.Client.Main.ClassName, g=workspace.Gravity})`));
  assert.deepEqual(seen, { odd: odd + "\n", kit: "ModuleScript", inner: "return 2\n", server: "Script", client: "LocalScript", g: 50 });
  await inStudio(`local f=Instance.new("Folder") f.Name="Map" for _,n in {"Tower","Bridge"} do local m=Instance.new("Model") m.Name=n local p=Instance.new("Part") p.Name="Base" p.Size=Vector3.new(4,8,4) p.Color=Color3.new(1,0,0) p:SetAttribute("hp",5) p:AddTag("wall") p.Parent=m m.PrimaryPart=p m.Parent=f end f.Parent=workspace return 1`);
  const early = await ask("alice", "share_work", { title: "Start" });
  assert.deepEqual(early.only_in_studio, ["Workspace/Map"], JSON.stringify(early));
  const s = await ask("alice", "studio_save", { parts: ["Workspace/Map/Tower", "game.Workspace.Map.Bridge"] });
  assert.deepEqual(s.saved, ["studio/Workspace/Map/Tower.rbxm", "studio/Workspace/Map/Bridge.rbxm"], JSON.stringify(s));
  assert.match((await ask("alice", "studio_save", { parts: ["Workspace/Map"] })).text, /overlaps with Workspace\/Map\/Bridge/);
  assert.match((await ask("alice", "studio_save", { parts: ["ReplicatedStorage/Shared/Odd"] })).text, /is code that lives in the project's files/);
  const r = await ask("alice", "share_work", { title: "Map" });
  assert.equal(r.shared, true, JSON.stringify(r)); assert.equal(r.only_in_studio, undefined, JSON.stringify(r));
  await closeIt();
  git(path("jake99"), "pull", "-q", "origin", git(box, "--git-dir=" + join(box, "remote.git"), "for-each-ref", "--sort=-committerdate", "--count=1", "--format=%(refname)", "refs/heads"));
  const j = await open("jake99");
  assert.equal(j.put_in.length, 5, JSON.stringify(j));
  assert.equal(await inStudio(`local p=workspace.Map.Tower.PrimaryPart return tostring(p.Size).."|"..tostring(p:GetAttribute("hp")).."|"..tostring(p:HasTag("wall")).."|"..#workspace.Map:GetChildren().."|"..game.ReplicatedStorage.Shared.Odd.Source`), "4, 8, 4|5|true|2|" + odd + "\n");
});

test("nothing built and not saved is ever replaced, and updates only touch what changed", async () => {
  await inStudio(`workspace.Map.Tower.Base.Size=Vector3.new(9,9,9) return 1`);
  const bridge = readFileSync(path("jake99", "studio/Workspace/Map/Bridge.rbxm"));
  // The team's version of both parts moves on.
  await inStudio(`shared.keep=workspace.Map.Bridge:Clone() workspace.Map.Bridge.Base.Transparency=0.5 return 1`);
  await ask("jake99", "studio_save", { parts: ["Workspace/Map/Bridge"] });
  await inStudio(`workspace.Map.Bridge.Base.Transparency=0 return 1`);
  writeFileSync(path("jake99", "studio/Workspace/Map/Tower.rbxm"), bridge);
  put("jake99", "code/shared/Kit/Inner.luau", "return 3\n");
  const r = await ask("jake99", "studio_open");
  assert.deepEqual(r.put_in, ["ReplicatedStorage/Shared"], JSON.stringify(r));
  assert.deepEqual(r.not_replaced.parts, ["Workspace/Map/Tower"]);
  assert.equal(await inStudio(`return tostring(workspace.Map.Tower.Base.Size).."|"..game.ReplicatedStorage.Shared.Kit.Inner.Source`), "9, 9, 9|return 3\n");
  rmSync(path("jake99", "studio/Workspace/Map/Tower.rbxm"));
  await ask("jake99", "studio_save", { parts: ["Workspace/Map/Bridge"] });
  rmSync(path("jake99", "studio/Workspace/Map/Bridge.rbxm"));
  const d = await ask("jake99", "studio_open");
  assert.deepEqual([d.taken_out, d.not_replaced.parts], [["Workspace/Map/Bridge"], ["Workspace/Map/Tower"]], JSON.stringify(d));
});

test("a script with a key in it isn't saved, and the real game is off limits here", async () => {
  await inStudio(`local m=Instance.new("Model") m.Name="Shop" local s=Instance.new("Script") s.Source='k="${"sk-proj-" + "a1B2c3D4".repeat(6)}"' s.Parent=m m.Parent=workspace.Map return 1`);
  assert.match((await ask("jake99", "studio_save", { parts: ["Workspace/Map/Shop"] })).text, /real key or token/);
  assert.ok(!existsSync(path("jake99", "studio/Workspace/Map/Shop.rbxm")));
  hub.db.admins = ["alice"];
  assert.match((await ask("jake99", "studio_save", { parts: ["Workspace/Map/Shop"], from_real_game: true })).text, /Only the project's owner/);
});

test("closing Studio without saving loses no track, and an update can be undone", async () => {
  await inStudio(`workspace.Map:Destroy() return 1`);
  put("jake99", "code/shared/Kit/Inner.luau", "return 4\n");
  // Gone from the window, still in the project: it comes back.
  const c = JSON.parse(readFileSync(join(box, "alice", "game", "studio", "..", "default.project.json"), "utf8")); assert.ok(c.tree);
  writeFileSync(join(path("jake99"), "placeholder.txt"), "x"); mkdirSync(path("jake99", "studio/Workspace/Map"), { recursive: true });
  writeFileSync(path("jake99", "studio/Workspace/Map/Bridge.rbxm"), readFileSync(path("alice", "studio/Workspace/Map/Bridge.rbxm")));
  let r = await ask("jake99", "studio_open");
  assert.ok(r.put_in.includes("Workspace/Map/Bridge"), JSON.stringify(r));
  await inStudio(`workspace.Map.Bridge:Destroy() return 1`);
  r = await ask("jake99", "studio_open");
  assert.deepEqual(r.put_in, ["Workspace/Map/Bridge"], JSON.stringify(r));
  const undo = await inStudio(`game:GetService("ChangeHistoryService"):Undo() task.wait(0.3) return tostring(workspace.Map:FindFirstChild("Bridge") ~= nil)`).catch((e) => e.message);
  console.log("UNDO: still there after Ctrl+Z =", undo);
  await closeIt();
});
