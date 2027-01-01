// Runs the real background program once, with chosen clicks instead of a person.
import { Agent } from "../src/agent.mjs";
const clicks = JSON.parse(process.argv[2]), shown = [];
const agent = new Agent({
  popup: async (d) => {
    shown.push(d);
    if (d.live) return clicks.includes("stop") ? (await new Promise((r) => setTimeout(r, 2500)), "stop") : "done";
    const want = clicks.find((c) => d.buttons.some((b) => b.value === c));
    return want || "later";
  },
});
if (clicks.includes("recover")) await agent.recover();
await agent.check();
while (agent.active || agent.queue.length) await new Promise((r) => setTimeout(r, 50));
console.log(JSON.stringify(shown));
