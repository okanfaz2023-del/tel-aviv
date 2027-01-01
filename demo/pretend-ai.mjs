// Stands in for Codex in the practice project. It uses no AI and changes one text file.
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
const a = process.argv.slice(2), at = (f) => a[a.indexOf(f) + 1];
if (a[0] === "login" || a[0] === "auth") process.exit(0);
if (a[0] === "mcp") { console.log(JSON.stringify([{ name: "blender", enabled: true }])); process.exit(0); }
if (a.includes("--help")) { console.log("--approve-for-me --output-schema --json"); process.exit(0); }
let prompt = "";
for await (const c of process.stdin) prompt += c;
const title = /^# (.+)$/m.exec(prompt)?.[1] || "job";
for (const text of ["Reading the project", "Working out the changes", "Making: " + title, "Checking it works"]) {
  console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text } }));
  await new Promise((r) => setTimeout(r, process.env.PRETEND_FAST ? 10 : 3000));
}
const dir = join(at("-C"), "practice");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40) + ".txt"), "A pretend result for: " + title + "\n");
writeFileSync(at("-o"), JSON.stringify({ status: "done", summary: "Pretend result for " + title + ".", missing: [], differences: [] }));
