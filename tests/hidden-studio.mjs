// Runs by hand, with the real Roblox Studio on a practice game: scripts Studio itself saved are found.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { path, box, ask } from "./world.mjs";
import { inside, review } from "../src/scripts.mjs";
process.env.TEL_AVIV_TEST_STUDIO = "real";
const { connectForTest } = await import("../src/studio.mjs");
const mine = (x) => x.file === "telaviv-game.rbxlx" && !x.persistedToCloud && !x.placeId;
test("real Studio's own files", async () => {
  let s;
  try {
    let r; for (let i = 0; i < 4; i++) { r = await ask("alice", "studio_open"); if (!/still opening/.test(r.text || "")) break; }
    s = await connectForTest(); let all = []; for (let i = 0; i < 15 && !all.length; i++) { all = (await s.studios()).filter(mine); if (!all.length) await new Promise((r) => setTimeout(r, 1000)); } assert.equal(all.length, 1, "only the practice game " + JSON.stringify(r));
    await s.call("execute_luau", { studio_id: all[0].id, datamodel_type: "Edit", code: `local m = Instance.new("Model") m.Name = "Tower" for i = 1, 50 do Instance.new("Part", m).Name = "P" .. i end
      local a = Instance.new("Script", m.P7) a.Name = "Shop" a.Source = "local m = require(123456789)\\n" .. string.rep("-- filler\\n", 3000)
      local b = Instance.new("LocalScript", m) b.Name = "Lights" b.Source = "print('h\\u{e9}llo')" Instance.new("ModuleScript", m).Name = "Empty" m.Parent = workspace return 1` });
    const saved = await ask("alice", "studio_save", { parts: ["Workspace/Tower"] }); assert.deepEqual(saved.saved, ["studio/Workspace/Tower.rbxm"], JSON.stringify(saved));
    const data = readFileSync(path("alice", "studio/Workspace/Tower.rbxm")), got = inside(data);
    console.log(got.scripts.map((x) => [x.name, x.kind, x.source?.length]), "\n" + review([{ label: "Workspace/Tower", data }]).warn);
    assert.deepEqual(got.scripts.map((x) => x.name).sort(), ["Empty", "Lights", "Shop"]); assert.match(got.scripts.find((x) => x.name === "Shop").source, /^local m = require\(123456789\)\n/); assert.equal(got.scripts.find((x) => x.name === "Lights").source, "print('héllo')");
    // Going back into Studio uses the same step as the real game, where Studio counts the scripts itself.
    await s.call("execute_luau", { studio_id: all[0].id, datamodel_type: "Edit", code: "workspace.Tower:Destroy() return 1" });
    const again = await ask("alice", "studio_open"); assert.ok(!again.error && !/wrong/.test(again.text || ""), JSON.stringify(again)); console.log("back in:", JSON.stringify(again).slice(0, 200));
  } finally {
    s?.close();
    // Only the window this test opened.
    for (const r of execFileSync("powershell.exe", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name='RobloxStudioBeta.exe'\" | ForEach-Object { \"$($_.ProcessId)|$($_.CommandLine)\" }"], { encoding: "utf8" }).split(/\r?\n/)) if (r.includes(basename(box))) execFileSync("taskkill.exe", ["/PID", r.split("|")[0], "/T", "/F"]);
  }
});
