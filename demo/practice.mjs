// A practice project with two pretend teammates. Everything stays on this computer:
// no real GitHub, no Claude or Codex usage, and no real project.
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fakeGitHub, mergeLikeGitHub } from "../tests/fake-github.mjs";

const here = dirname(fileURLToPath(import.meta.url)), src = join(here, "..", "src");
const box = process.env.PRACTICE_FOLDER || join(homedir(), ".tel-aviv-practice"), remote = join(box, "pretend-github.git"), real = join(box, "pretend-real-project.git");
rmSync(box, { recursive: true, force: true, maxRetries: 5 });
mkdirSync(box, { recursive: true });
const git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=Sam", "-c", "user.email=practice@example.invalid", "-c", "core.autocrlf=false", ...a], { cwd, encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim();
const bare = (...a) => git(box, "--git-dir=" + remote, ...a);
const game = (who, ...p) => join(box, who, "game", ...p);
const put = (who, file, text) => { mkdirSync(dirname(game(who, file)), { recursive: true }); writeFileSync(game(who, file), text); };

const hub = await fakeGitHub(["okan", "jake", "sam"]);
hub.db.merge = mergeLikeGitHub(bare);
hub.db.describe = (ref) => ({ head: { ref, sha: bare("rev-parse", "refs/heads/" + ref) }, files: bare("diff", "--name-status", "--no-renames", "main...refs/heads/" + ref).split("\n").filter(Boolean).map((l) => ({ status: { A: "added", D: "removed" }[l[0]] || "modified", filename: l.slice(2) })) });
  // Who changed the project and when, the way GitHub keeps track of it.
  let last = "";
  hub.db.did = (who, type) => { const after = bare("rev-parse", "main"); if (after !== last) hub.db.activity.unshift({ id: hub.db.activity.length + 1, before: last || after, after, timestamp: new Date().toISOString(), activity_type: type, actor: { login: who } }); last = after; };
hub.db.commits = () => bare("log", "--format=%H|%P|%an|%aI|%s", "main").split("\n").map((l) => { const [sha, p, name, date, message] = l.split("|"); return { sha, parents: p.split(" ").filter(Boolean), commit: { author: { name, date }, message } }; });

const env = (who) => ({ ...process.env, TEL_AVIV_HOME: join(box, who, "home"), TEL_AVIV_TEST_API: hub.url, TEL_AVIV_TEST_USER: who, TEL_AVIV_TEST_REMOTE: remote, TEL_AVIV_TEST_REAL: real, TEL_AVIV_TEST_CODEX: join(here, "pretend-ai.mjs"), TEL_AVIV_TEST_CLAUDE: join(here, "pretend-ai.mjs"), TEL_AVIV_PRACTICE: "1" });
const children = new Set();
function start(who, file, args = [], input) {
  const c = spawn(process.execPath, [file, ...args], { env: env(who), cwd: box, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  children.add(c);
  let out = "";
  c.stdout.on("data", (d) => (out += d));
  c.stdin.end(input);
  return Object.assign(c, { done: new Promise((ok) => c.on("close", () => (children.delete(c), ok(out)))) });
}
async function ask(who, name, args = {}) {
  const r = JSON.parse(await start(who, join(src, "mcp.mjs"), [], JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { folder: game(who), ...args } } }) + "\n").done).result;
  if (r.isError) throw Error(name + ": " + r.content[0].text);
}

execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote], { windowsHide: true });
put("sam", "src/shop/menu.lua", "-- shop menu\n"); put("sam", "src/player.lua", "-- player\n"); put("sam", "maps/town/layout.txt", "town\n");
git(game("sam"), "init", "-q", "-b", "main"); git(game("sam"), "add", "-A"); git(game("sam"), "commit", "-qm", "First version of the practice project");
git(game("sam"), "remote", "add", "origin", remote); git(game("sam"), "push", "-q", "origin", "main");
git(box, "clone", "-q", "--bare", remote, real);
for (const [who, from] of [["okan", real], ["jake", remote]]) { mkdirSync(join(box, who), { recursive: true }); git(join(box, who), "clone", "-q", from, "game"); }
hub.db.admins = ["okan"];
hub.db.did("okan", "push");
// The real project stays with its owner. Jake and Sam only get the team copy.
await ask("okan", "share_project", { people: ["jake", "sam"] });
await Promise.all([ask("okan", "connect_project", { name: "Okan" }), ask("jake", "connect_project", { name: "Jake" }), ask("sam", "connect_project", { name: "Sam" })]);
put("sam", "models/street_lamp.txt", "lamp\n"); put("sam", "maps/town/lamps.txt", "12 lamps\n");
await ask("sam", "share_work", { title: "Street lamps" });
put("sam", "maps/town/benches.txt", "6 benches\n");
await ask("jake", "claim", { title: "Town map", areas: ["maps/town"] });
await ask("okan", "claim", { title: "Shop menu", areas: ["src/shop"] });
// An unfinished file each, so the window shows what it notices by itself.
put("okan", "src/shop/menu.lua", "-- shop menu, buy button half done\n");
put("jake", "maps/town/stalls.txt", "3 stalls\n");
await ask("okan", "send_job", { to: "sam", ai: "codex", title: "Street signs", summary: "Practice job: makes pretend street signs.", instructions: "Make two street signs.", done_when: "Both signs are in the project.", areas: ["models/signs"], tools: [], apps: [], differences: [] });
process.env.PRETEND_FAST = "1";
await start("sam", join(here, "..", "tests", "agent-once.mjs"), ['["run:codex"]']).done;
delete process.env.PRETEND_FAST;
await start("jake", join(here, "..", "tests", "agent-once.mjs"), ["[]"]).done;
await ask("jake", "send_job", { to: "okan", ai: "codex", title: "Crate model", summary: "Practice job: makes a pretend crate for the market. Nothing real happens.", instructions: "Make a wooden crate for the market stalls.", done_when: "The crate is in the project.", areas: ["models/crate"], tools: [], apps: [], differences: [] });
if (process.argv.includes("--check")) {
  console.log("ready: " + hub.db.issues.length + " items");
  await new Promise((r) => setTimeout(r, 200));
  process.exit(0);
}

console.log("open " + hub.url);
const window = start("okan", join(src, "team.mjs"));
let open = true;
// The pretend teammates click Run on anything sent to them.
for (const who of ["jake", "sam"]) (async () => { while (open) { await start(who, join(here, "..", "tests", "agent-once.mjs"), ['["run:codex"]']).done; await new Promise((r) => setTimeout(r, 4000)); } })();
await window.done;
open = false;
for (const c of children) c.kill();
process.exit(0);
