// A pretend Codex. What it does is chosen by FAKE_CODEX.
import { writeFileSync, readFileSync, mkdirSync, appendFileSync } from "node:fs";
import { join } from "node:path";
const a = process.argv.slice(2), mode = process.env.FAKE_CODEX || "sound";
if (a[0] === "login") process.exit(0);
if (a[0] === "mcp") { console.log(JSON.stringify((process.env.FAKE_TOOLS ?? "blender").split(",").filter(Boolean).map((name) => ({ name, enabled: true })))); process.exit(0); }
if (a.includes("--help")) { console.log("--approve-for-me --output-schema --json"); process.exit(0); }
const at = (f) => a[a.indexOf(f) + 1], dir = at("-C");
let prompt = ""; for await (const c of process.stdin) prompt += c;
appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args: a, prompt, door: readFileSync(join(dir, "src/door.lua"), "utf8"), env: Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(GIT|GH|GCM)/.test(k))) }) + "\n");
const say = (x) => console.log(JSON.stringify(x));
say({ type: "item.started", item: { type: "mcp_tool_call", server: "blender", tool: "make" } });
if (mode === "steady") await new Promise((r) => setTimeout(r, 12000));
if (mode === "slow") await new Promise((r) => setTimeout(r, 60000));
if (mode === "toolfail") say({ type: "item.completed", item: { type: "mcp_tool_call", server: "blender", tool: "make", status: "failed", error: { message: "Blender isn't answering" } } });
mkdirSync(join(dir, "sounds"), { recursive: true });
if (!["blocked", "live"].includes(mode)) writeFileSync(join(dir, "sounds/door.wav"), Buffer.from([82, 73, 70, 70, 0, 255, 13, 10, 0, 1, 2, 3]));
if (mode === "picture") writeFileSync(join(dir, "sounds/icon.png"), Buffer.from([137, 80, 78, 71]));
if (mode === "clash") writeFileSync(join(dir, "src/door.lua"), "theirs\n");
if (mode === "leak") writeFileSync(join(dir, "sounds/key.txt"), "ghp_" + "a1B2".repeat(9));
// Builds a tower in the Studio copy Tel Aviv opened for the job, and something it forgets to mention.
const studio = ["build", "forget", "badname", "live"].includes(mode);
if (studio) {
  const all = JSON.parse(readFileSync(process.env.FAKE_STUDIO, "utf8")), live = /open with "[^"]+", place (\d+)/.exec(prompt)?.[1], win = live ? all.windows.find((w) => String(w.placeId) === live).id : /called "([^"]+)"/.exec(prompt)[1];
  Object.assign((all.games[win] ||= {}), { "Workspace/Map/Tower": Buffer.from("tower\0").toString("base64"), ...(mode === "forget" ? { "Workspace/Lamp": "AAAA" } : {}) });
  writeFileSync(process.env.FAKE_STUDIO, JSON.stringify(all));
}
const more = JSON.parse(readFileSync(at("--output-schema"), "utf8")).required.includes("studio_parts") ? { studio_parts: studio ? (mode === "badname" ? ["Workspace/Gone"] : ["Workspace/Map", "Workspace/Map/Tower"]) : [] } : {};
writeFileSync(at("-o"), JSON.stringify(mode === "blocked" ? { ...more, status: "blocked", summary: "Blender isn't answering.", missing: [{ what: "Blender add-on", fix: "Turn it on in Blender." }], differences: [] } : { ...more, status: "done", summary: "Made the door sound.", missing: [], differences: mode === "different" ? ["The sound is 1 second, not 2."] : [] }));
