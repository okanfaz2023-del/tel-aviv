import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { hub, git, path, remote, real, box, use, agent } from "./world.mjs";

// The owner works in their real project's folder. The team copy's folder is next to it.
export const main = (...p) => join(box, "alice", "main game", ...p), put = (to, text) => { mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, text); };
export const read = (f) => readFileSync(f, "utf8").replaceAll("\r\n", "\n"), look = (who) => use(who, 'return data.teamData("team/game")');
export const g = (...a) => git(main(), "-c", "user.email=alice@example.invalid", ...a), at = (repo, f) => git(box, "--git-dir=" + repo, "show", "main:" + f);
export const finish = (title, files) => { for (const [f, t] of Object.entries(files)) put(main(f), t); g("add", "-A"); g("commit", "-qm", title); g("push", "-q", "origin", "HEAD:main"); };
export const calm = () => new Promise((r) => setTimeout(r, 1200));
// Everyone's window, a few rounds, with nobody typing or clicking anything.
export const flow = async (rounds = 2, who = ["alice", "jake99"]) => { let shown = []; for (let i = 0; i < rounds; i++) { await calm(); shown.push(...(await Promise.all(who.map(async (w) => (await agent(w, [])).map((p) => [w, p])))).flat()); } return shown; };
export const lines = (change = {}) => Array.from({ length: 30 }, (_, i) => change[i] || "line " + i).join("\n") + "\n";
export const shared = () => git(box, "--git-dir=" + remote, "ls-tree", "-r", "--name-only", "main");
export const letIn = async () => { const n = (await look("alice")).needs.find((x) => x.kind === "approve"); await use("alice", "return guard.decide(" + JSON.stringify(path("alice")) + ',"team/game",' + JSON.stringify({ number: n.number, sha: n.state, yes: true }) + ")"); return n; };
export const begin = async () => {
  hub.db.admins = ["alice"];
  put(path("alice", "src/Combat.lua"), lines()); git(path("alice"), "add", "-A"); git(path("alice"), "commit", "-qm", "combat"); git(path("alice"), "push", "-q", "origin", "main"); hub.db.did("alice", "push");
  git(box, "clone", "-q", "--bare", remote, real); git(box, "clone", "-q", real, main()); g("config", "user.email", "alice@example.invalid"); g("config", "core.autocrlf", "false");
  const file = join(box, "alice", "home", "config.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), vault: { "owner/real": "team/game" } }));
  await agent("alice", []); await agent("alice", []); await agent("jake99", []);
};
export const switchOn = () => use("alice", '(await import(' + JSON.stringify(new URL("../src/step.mjs", import.meta.url).href) + ')).setStep("team/game", true);return 1');
