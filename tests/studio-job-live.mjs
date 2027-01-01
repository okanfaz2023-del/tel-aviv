// Runs by hand: one small job with the real Codex and the real Roblox Studio, on a practice game. Uses a little Codex usage.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ask, agent, job, box, path } from "./world.mjs";

test("a real Codex builds in the real Studio and it comes back", async () => {
  const more = { TEL_AVIV_TEST_STUDIO: "real", TEL_AVIV_TEST_CODEX: "" };
  await agent("jake99", [], more);
  const s = await ask("alice", "send_job", job({ title: "Lamp", summary: "Builds a small lamp in a practice game.", instructions: "In Roblox Studio make a Model named Lamp inside a Folder named Map in Workspace. It holds exactly two anchored Parts: Pole, size 1, 6, 1, and Bulb, size 2, 2, 2, Neon, sitting on top of the pole. Don't make anything else, don't playtest, and don't change any files.", done_when: "Workspace.Map.Lamp has Pole and Bulb.", areas: ["studio/Workspace/Map/Lamp.rbxm"], tools: ["Roblox Studio"], background: ["This is a practice game. Keep it quick."] }));
  assert.equal(s.sent, true, JSON.stringify(s));
  const t = Date.now(); await agent("jake99", ["run:codex"], more);
  const r = await ask("alice", "get_result", { job: s.job });
  console.log("RESULT " + Math.round((Date.now() - t) / 1000) + "s " + JSON.stringify({ state: r.state, summary: r.summary, files: r.files, missing: r.missing, differences: r.differences, problems: r.problems }));
  if (r.state !== "ready" && existsSync(join(box, "jake99/home/tel-aviv.log"))) console.log("LOG", readFileSync(join(box, "jake99/home/tel-aviv.log"), "utf8").slice(-1500));
  assert.equal(r.state, "ready"); assert.deepEqual(r.files, ["studio/Workspace/Map/Lamp.rbxm"]);
  await ask("alice", "use_result", { job: s.job }); assert.ok(readFileSync(path("alice", "studio/Workspace/Map/Lamp.rbxm")).length > 200);
});
