import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, realpathSync, cpSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync, mkdirSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fakeGitHub } from "./fake-github.mjs";

// A pretend place to get Tel Aviv from, and a friend's computer.
const here = dirname(fileURLToPath(import.meta.url)), box = realpathSync.native(mkdtempSync(join(tmpdir(), "tel-aviv-update-")));
const bare = join(box, "app.git"), work = join(box, "work"), home = join(box, "home"), app = join(home, "app");
const git = (...a) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.invalid", "-c", "core.autocrlf=false", ...a], { cwd: box, encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim();
const hub = await fakeGitHub(["jake"]);
hub.db.compare = (range) => {
  const [from] = range.split("..."), at = (...a) => git("--git-dir=" + bare, ...a);
  try { at("merge-base", "--is-ancestor", from, "main"); } catch { return null; }
  const list = at("log", "--reverse", "--format=%H|%s", from + "..main").split("\n").filter(Boolean);
  return { status: list.length ? "ahead" : "identical", commits: list.map((l) => ({ sha: l.split("|")[0], commit: { message: l.split("|")[1] } })), files: at("diff", "--name-only", from, "main").split("\n").filter(Boolean).map((filename) => ({ filename })) };
};
after(() => { hub.server.close(); hub.server.closeAllConnections(); rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const env = { ...process.env, TEL_AVIV_HOME: home, TEL_AVIV_TEST_API: hub.url, TEL_AVIV_TEST_USER: "jake", TEL_AVIV_TEST_APP: bare, CODEX_HOME: join(box, "codex"), TEL_AVIV_TEST_CODEX: join(here, "fake-codex.mjs"), TEL_AVIV_TEST_CLAUDE: join(here, "fake-codex.mjs") };
const node = (...a) => new Promise((ok) => { const c = spawn(process.execPath, a, { env, cwd: box, windowsHide: true }); let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d)); c.on("close", (code) => ok({ code, out })); });
const installed = async (code) => { const r = await node("--input-type=module", "-e", `import(${JSON.stringify("file:///" + app.replaceAll("\\", "/") + "/src/update.mjs")}).then(async (u) => { console.log(JSON.stringify(await (${code})(u).catch((e) => ({ error: e.message })) ?? null)); process.exit(0); })`); return JSON.parse(r.out.trim().split("\n").at(-1)); };
const newer = () => installed("(u) => u.newer()");
const click = (commit) => installed(`async (u) => { const c = await u.update(${JSON.stringify(commit)}); return await new Promise((ok) => c.on("close", (code) => ok({ code }))); }`);
const release = (file, text, title) => { appendFileSync(join(work, file), text); git("-C", work, "add", "-A"); git("-C", work, "commit", "-qm", title); git("-C", work, "push", "-q", "origin", "HEAD:main"); return git("-C", work, "rev-parse", "HEAD"); };
const version = () => JSON.parse(readFileSync(join(app, "installed.json"), "utf8")).commit;

test("a new version is offered, and one click installs it", async () => {
  git("init", "-q", "--bare", "-b", "main", bare); git("init", "-q", "-b", "main", work);
  for (const x of ["src", "package.json", "install.ps1", "README.md"]) cpSync(join(here, "..", x), join(work, x), { recursive: true });
  git("-C", work, "remote", "add", "origin", bare);
  const first = release("README.md", "\n", "First");
  // Somebody's own Codex settings, with our part in the middle.
  mkdirSync(join(box, "codex"), { recursive: true });
  const before = "model = 'x'\r\n\r\n[mcp_servers.telaviv]\r\ncommand = 'node'\r\nargs = ['" + join(app, "src", "mcp.mjs") + "']\r\n\r\n[mcp_servers.blender]\r\ncommand = 'b'\r\n";
  writeFileSync(join(box, "codex", "config.toml"), before);
  const r = await node(join(work, "src", "setup.mjs"), "--no-shortcut");
  assert.equal(r.code, 0, r.out);
  assert.equal(version(), first);
  // Codex is allowed to wait for a job, and nothing else in there changes.
  const settings = readFileSync(join(box, "codex", "config.toml"), "utf8");
  assert.equal(settings, before.replace("mcp.mjs']\r\n", "mcp.mjs']\r\ntool_timeout_sec = 43200\r\n"));
  assert.equal(await newer(), null);
  release("README.md", "\nmore words\n", "Words");
  assert.equal(await newer(), null, "nobody is bothered about the readme");
  const second = release("src/util.mjs", "\n// second version\n", "Faster popups");
  const n = await newer();
  assert.equal(n.commit, second, JSON.stringify(n)); assert.equal(n.news[0], "Faster popups");
  assert.ok(!readFileSync(join(app, "src/util.mjs"), "utf8").includes("second version"), "nothing changes before the click");
  writeFileSync(join(home, "config.json"), '{"projects":{}}');
  assert.deepEqual(await click(second), { code: 0 });
  assert.equal(version(), second);
  assert.ok(readFileSync(join(app, "src/util.mjs"), "utf8").includes("second version"));
  assert.ok(existsSync(join(home, "config.json")), "projects and settings stay");
  assert.deepEqual(JSON.parse(readFileSync(join(home, "updated.json"), "utf8")), { ok: true });
  assert.equal(await newer(), null);
});

test("a broken new version never replaces a working one", async () => {
  const good = version();
  for (const [file, text] of [["src/mcp.mjs", "\n}}} oops\n"], ["src/team.ps1", "\nfunction {{{ oops\n"]]) {
    const bad = release(file, text, "Broken " + file);
    assert.deepEqual(await click(bad), { code: 1 }, file);
    assert.equal(version(), good);
    assert.deepEqual(JSON.parse(readFileSync(join(home, "updated.json"), "utf8")), { ok: false });
    assert.ok((await newer())?.commit, "the version that was there still works");
    git("-C", work, "revert", "--no-edit", "HEAD"); git("-C", work, "push", "-q", "origin", "HEAD:main");
  }
});

test("only versions from the real place are installed", async () => {
  const good = version();
  writeFileSync(join(work, "src", "extra.mjs"), "1\n"); git("-C", work, "checkout", "-qb", "side"); git("-C", work, "add", "-A"); git("-C", work, "commit", "-qm", "side"); git("-C", work, "push", "-q", "origin", "side");
  assert.match((await click(git("-C", work, "rev-parse", "HEAD"))).error, /isn't there any more/);
  assert.match((await click("--upload-pack=x")).error, /can't be found/);
  assert.equal(version(), good);
});

// The same steps as the two lines in the readme, with this test's own addresses.
const shell = (text) => new Promise((ok) => { const c = spawn("powershell.exe", ["-NoProfile", "-Command", text + "; 'terminal still open'"], { env: { ...env, TEMP: box, TMP: box }, cwd: box, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }); let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d)); c.on("close", () => ok(out)); });
const get = () => shell('git clone -q "' + bare + '" "$env:TEMP\\tel-aviv"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\\tel-aviv\\install.ps1" -NoShortcut');
const remove = () => shell('node "' + join(app, "src", "setup.mjs") + '" --remove --no-shortcut');

test("one line removes it, and one line installs it", async () => {
  git("-C", work, "checkout", "-q", "main");
  mkdirSync(join(home, "safe"), { recursive: true }); writeFileSync(join(home, "safe", "backup.txt"), "mine");
  let out = await remove();
  assert.match(out, /Kept: backups of your project/); assert.match(out, /terminal still open/);
  assert.deepEqual(readdirSync(home), ["safe"], "only the backup is left");
  rmSync(join(home, "safe"), { recursive: true });
  for (const time of [1, 2]) {
    out = await get();
    assert.match(out, /Codex: connected[^]*Claude: connected[^]*Next: restart[^]*terminal still open/, out);
    assert.equal(version(), git("-C", work, "rev-parse", "HEAD"), "time " + time);
    assert.ok(!existsSync(join(box, "tel-aviv")), "the download is cleaned up");
  }
  out = await remove();
  assert.match(out, /Nothing of it is left/, out);
  assert.ok(!existsSync(home));
});
