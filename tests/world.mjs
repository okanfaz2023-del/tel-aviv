import { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { fakeGitHub, mergeLikeGitHub } from "./fake-github.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const box = realpathSync.native(mkdtempSync(join(tmpdir(), "tel-aviv-test-")));
export const remote = join(box, "remote.git"), real = join(box, "real.git"), log = join(box, "codex.log");
export let hub;
export const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.invalid", "-c", "core.autocrlf=false", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
export const path = (who, ...p) => join(box, who, "game", ...p);
export const env = (who, more) => ({ ...process.env, TEL_AVIV_HOME: join(box, who, "home"), TEL_AVIV_TEST_API: hub.url, TEL_AVIV_TEST_USER: who, TEL_AVIV_TEST_REMOTE: remote, TEL_AVIV_TEST_REAL: real, TEL_AVIV_TEST_CODEX: join(here, "fake-codex.mjs"), TEL_AVIV_TEST_CLAUDE: join(here, "no-claude.mjs"), FAKE_LOG: log, ...more });
function node(file, args, who, input, more) {
  return new Promise((ok) => {
    const c = spawn(process.execPath, [file, ...args], { env: env(who, more), cwd: box });
    let out = "", err = "";
    c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (err += d));
    c.on("close", () => ok({ out, err }));
    c.stdin.end(input);
  });
}
// Talks to the real MCP the same way Claude and Codex do.
export async function ask(who, name, args = {}, more) {
  const r = await node(join(here, "../src/mcp.mjs"), [], who, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { folder: path(who), ...args } } }) + "\n", more);
  const x = JSON.parse(r.out).result, text = x.content[0].text;
  try { return { error: x.isError, ...JSON.parse(text), pictures: x.content.filter((c) => c.type === "image").length }; } catch { return { error: x.isError, text }; }
}
export const use = async (who, code, more) => { const r = await node(join(here, "use.mjs"), [code], who, "", more); if (!r.out) throw Error(r.err); return JSON.parse(r.out); };
export const agent = async (who, clicks, more) => JSON.parse((await node(join(here, "agent-once.mjs"), [JSON.stringify(clicks)], who, "", more)).out);
export const job = (more) => ({ to: "Jake", ai: "codex", title: "Door sounds", summary: "Makes the door sound.", instructions: "Make a heavy door sound at sounds/door.wav.", done_when: "The file plays.", areas: ["sounds"], tools: ["Blender"], apps: [], differences: [], ...more });
export const runs = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").length : 0);

before(async () => {
  hub = await fakeGitHub(["alice", "jake99", "sam"]);
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote]);
  for (const who of ["alice", "jake99", "sam"]) {
    mkdirSync(join(box, who, "home"), { recursive: true });
    if (who === "alice") {
      mkdirSync(path(who, "src"), { recursive: true });
      git(path(who), "init", "-q", "-b", "main");
      writeFileSync(path(who, "src/door.lua"), "one\ntwo\nthree\n");
      writeFileSync(path(who, ".gitignore"), "private/\n.env\n");
      git(path(who), "add", "-A"); git(path(who), "commit", "-qm", "first");
      git(path(who), "remote", "add", "origin", remote); git(path(who), "push", "-q", "origin", "main");
    } else git(join(box, who), "clone", "-q", remote, "game");
    git(path(who), "config", "core.autocrlf", "false");
  }
  hub.db.merge = mergeLikeGitHub((...a) => git(box, "--git-dir=" + remote, ...a));
  hub.db.describe = (ref) => ({ head: { ref, sha: git(box, "--git-dir=" + remote, "rev-parse", "refs/heads/" + ref) }, files: git(box, "--git-dir=" + remote, "diff", "--name-status", "--no-renames", "main...refs/heads/" + ref).split("\n").filter(Boolean).map((l) => ({ status: { A: "added", D: "removed" }[l[0]] || "modified", filename: l.slice(2) })) });
  // Who changed the project and when, the way GitHub keeps track of it.
  let last = "";
  hub.db.did = (who, type) => { const after = git(box, "--git-dir=" + remote, "rev-parse", "main"); if (after !== last) hub.db.activity.unshift({ id: hub.db.activity.length + 1, before: last || after, after, timestamp: new Date().toISOString(), activity_type: type, actor: { login: who } }); last = after; };
  hub.db.did("alice", "push");
  hub.db.commits = () => git(box, "--git-dir=" + remote, "log", "--format=%H|%P|%an|%aI|%s", "main").split("\n").map((l) => { const [sha, p, name, date, message] = l.split("|"); return { sha, parents: p.split(" ").filter(Boolean), commit: { author: { name, date }, message } }; });
  hub.db.issues.push({ number: 1, state: "open", title: "team copy", body: "", user: { login: "alice" }, labels: [{ name: "tel-aviv-team" }], created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  for (const [who, name] of [["alice", "Alice"], ["jake99", "Jake"]]) {
    const r = await ask(who, "connect_project", { name });
    assert.equal(r.github_account, who, JSON.stringify(r));
  }
});
after(() => { hub.server.close(); rmSync(box, { recursive: true, force: true, maxRetries: 5 }); });
