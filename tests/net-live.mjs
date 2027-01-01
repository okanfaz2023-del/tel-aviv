// Runs by hand, with the real Roblox Studio, on a practice file. Never touches a game on Roblox.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";

const box = mkdtempSync(join(tmpdir(), "tel-aviv-net-")), file = join(box, "telaviv-net.rbxlx");
process.env.TEL_AVIV_HOME = box;
const { connect } = await import("../src/studio.mjs"), { appPath } = await import("../src/tools.mjs"), net = await import("../src/net.mjs");
writeFileSync(file, '<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" version="4">\n</roblox>\n');
const studio = spawn(appPath("Roblox Studio"), [file], { detached: true, stdio: "ignore" }); studio.unref();
const find = async (s) => { const all = (await s.studios()).filter((x) => x.file === "telaviv-net.rbxlx" && !x.persistedToCloud && !x.placeId); assert.equal(all.length, 1); return all[0]; };
const live = { id: "1", name: "practice" }, watch = () => net.watch(live, { find, again: 500 }), back = (x) => net.putBack(live, { ...x, find });
const lua = async (code) => { const s = await connect(); try { return await s.call("execute_luau", { code, datamodel_type: "Edit", studio_id: (await find(s)).id }); } finally { s.close(); } };
after(() => {
  const line = execFileSync("powershell.exe", ["-NoProfile", "-Command", "(Get-CimInstance Win32_Process -Filter 'ProcessId=" + studio.pid + "').CommandLine"], { encoding: "utf8" });
  if (line.includes(basename(box))) execFileSync("taskkill.exe", ["/PID", String(studio.pid), "/T", "/F"]);
  try { rmSync(box, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 }); } catch {}
});

test("a real game is copied, wrecked and put back", async () => {
  for (let i = 0; i < 40; i++) { try { await lua("return 1"); break; } catch { await new Promise((r) => setTimeout(r, 2000)); } }
  await lua(`local m=Instance.new("Folder") m.Name="Map" m.Parent=workspace for i=1,400 do local h=Instance.new("Model") h.Name="House"..i for j=1,20 do local p=Instance.new("Part") p.Name="Wall" p.Size=Vector3.new(j,i%50+1,1) p.Position=Vector3.new(i*3,j,0) p.Parent=h end local d=Instance.new("Part") d.Name="Door" d.Parent=h h.PrimaryPart=d h:AddTag("house") h.Parent=m end for i=1,300 do local p=Instance.new("Part") p.Name="Part" p.Position=Vector3.new(i,0,0) p.Parent=workspace end local s=Instance.new("Script") s.Name="Shop" s.Source="print('héllo')" s.Parent=game.ServerScriptService return 1`);
  let t = Date.now(); const a = await watch(); console.log("first look", Date.now() - t, "ms", JSON.stringify(a));
  t = Date.now(); assert.equal((await watch()).lost, 0); console.log("nothing changed", Date.now() - t, "ms");
  // A script emptied, a door gone, loose parts gone.
  await lua(`game.ServerScriptService.Shop.Source="" workspace.Map.House7.Door:Destroy() for _,p in workspace:GetChildren() do if p.Name=="Part" and p.Position.X>10 then p:Destroy() end end return 1`);
  await watch();
  const r = await back({ parts: ["ServerScriptService/Shop", "Workspace/Map/House7/Door", "Workspace/Part"] });
  assert.equal(r.put_back.length, 3, JSON.stringify(r));
  assert.equal(await lua(`local n=0 for _,p in workspace:GetChildren() do if p.Name=="Part" then n+=1 end end return game.ServerScriptService.Shop.Source.."|"..n.."|"..tostring(workspace.Map.House7:FindFirstChild("Door")~=nil)`), "print('héllo')|300|true");
  // The whole map goes.
  await lua(`workspace.Map:Destroy() return 1`);
  const w = await watch(); assert.equal(w.lost, 400);
  const warn = net.warning(live); t = Date.now();
  assert.equal((await back({ keys: warn.keys, from: warn.from })).put_back.length, 400); console.log("400 houses back", Date.now() - t, "ms");
  assert.equal(net.warning(live), null);
  assert.equal(await lua(`local h=workspace.Map.House399 return #workspace.Map:GetChildren().."|"..#h:GetChildren().."|"..tostring(h.PrimaryPart).."|"..tostring(h:HasTag("house"))`), "400|21|Door|true");
});
