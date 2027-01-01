// Puts Tel Aviv on this computer and connects it to Claude and Codex.
import { spawn } from "node:child_process";
import { cpSync, rmSync, existsSync, renameSync, readdirSync, rmdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { home, place, folder, writeJson, log, wait } from "./util.mjs";
import { program, run, title } from "./tools.mjs";

const remove = process.argv.includes("--remove"), shortcut = !process.argv.includes("--no-shortcut"), updating = process.argv.includes("--update");
const source = dirname(dirname(fileURLToPath(import.meta.url))), app = place("app");
const quote = (x) => "'" + x.replaceAll("'", "''") + "'";
const ps = (text) => run("powershell.exe", ["-NoProfile", "-Command", "$ErrorActionPreference='Stop'; " + text]);
const say = (x) => console.log(x);

// Closes only Tel Aviv's own window, so its files can be replaced.
const own = (f) => "$_.CommandLine -like ('*' + " + quote(join(app, "src", f)) + " + '*')";
await ps("Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { " + own("agent.mjs") + " -or " + own("team.mjs") + " } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }");

// The new version has to start before it replaces the old one, and if anything goes wrong the
// old one stays.
async function put() {
  const fresh = place("app-new"), old = place("app-old");
  for (const x of [fresh, old]) if (existsSync(x) && (x === fresh || existsSync(app))) rmSync(x, { recursive: true, force: true });
  folder("app-new");
  for (const x of ["src", "package.json"]) cpSync(join(source, x), join(fresh, x), { recursive: true });
  const version = (await run("git", ["-C", source, "rev-parse", "HEAD"])).out.trim();
  writeJson(join(fresh, "installed.json"), { commit: /^[0-9a-f]{40}$/.test(version) ? version : "" });
  const load = ["mcp", "team", "popup"].map((x) => "await import(" + JSON.stringify(pathToFileURL(join(fresh, "src", x + ".mjs")).href) + ");").join("");
  const test = await run(process.execPath, ["--input-type=module", "-e", load + "console.log('starts');process.exit(0)"]);
  const windows = await ps("foreach ($f in 'team', 'popup') { $e = $null; [Management.Automation.Language.Parser]::ParseFile((Join-Path " + quote(join(fresh, "src")) + " \"$f.ps1\"), [ref]$null, [ref]$e) | Out-Null; if ($e) { throw $e[0].Message } }");
  if (!/^starts/m.test(test.out) || windows.code) throw Error("the new version doesn't start. " + (windows.code ? windows.out : test.out).trim().slice(-400));
  const move = async (from, to) => {
    for (let i = 0; ; i++)
      try {
        return renameSync(from, to);
      } catch (e) {
        if (i > 9) throw e;
        await wait(300);
      }
  };
  if (existsSync(app)) await move(app, old);
  try {
    await move(fresh, app);
  } catch (e) {
    if (existsSync(old)) await move(old, app);
    throw e;
  }
  rmSync(old, { recursive: true, force: true });
}
if (!remove && resolve(source) !== resolve(app)) {
  let problem = "";
  try {
    await put();
  } catch (e) {
    problem = e.message;
    log("install", problem);
  }
  if (updating) {
    writeJson(place("updated.json"), { ok: !problem });
    // Brings the window back, on the new version or the old one.
    if (!process.env.TEL_AVIV_TEST_API) spawn(process.execPath, [join(app, "src", "team.mjs")], { cwd: home, detached: true, stdio: "ignore", windowsHide: true }).unref();
    process.exit(problem ? 1 : 0);
  }
  if (problem) {
    say("Tel Aviv couldn't be installed: " + problem + (existsSync(app) ? " The version you had is still there." : ""));
    process.exit(1);
  }
}
const entry = join(app, "src", "mcp.mjs");
// Codex gives up on any tool after a minute. Waiting for a job takes longer. Only our own part of the file changes.
function patient() {
  try {
    const file = join(process.env.CODEX_HOME || join(homedir(), ".codex"), "config.toml"), text = readFileSync(file, "utf8");
    const at = /^\[mcp_servers\.telaviv\][^\S\n]*\r?\n(?:(?!\[)[^\n]*(?:\n|$))*/m.exec(text);
    if (!at || !at[0].includes(entry) || /^tool_timeout_sec/m.test(at[0])) return;
    const line = text.includes("\r\n") ? "\r\n" : "\n", body = at[0].trimEnd();
    writeFileSync(file + ".telaviv", text.slice(0, at.index) + body + line + "tool_timeout_sec = 43200" + (at[0].slice(body.length) || line) + text.slice(at.index + at[0].length));
    renameSync(file + ".telaviv", file);
  } catch (e) { log("patient", e.message); }
}
let connected = 0;
for (const ai of ["codex", "claude"]) {
  const bin = await program(ai);
  if (!bin) {
    say(title[ai] + ": not found on this computer.");
    continue;
  }
  const ask = (...args) => run(bin[0], [...bin.slice(1), "mcp", ...args]);
  await ask("remove", ...(ai === "claude" ? ["--scope", "user"] : []), "telaviv");
  if (remove) {
    say(title[ai] + ": disconnected.");
    continue;
  }
  const r = await ask("add", ...(ai === "claude" ? ["--scope", "user"] : []), "telaviv", "--", process.execPath, entry);
  if (r.code === 0) connected++;
  if (r.code === 0 && ai === "codex") patient();
  say(title[ai] + (r.code === 0 ? ": connected." : ": couldn't connect. " + r.out.trim().slice(-300)));
}
// An early version started with Windows. Take that away if it's there.
await ps("if (Get-ScheduledTask -TaskName 'Tel Aviv' -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName 'Tel Aviv'; Unregister-ScheduledTask -TaskName 'Tel Aviv' -Confirm:$false }");
if (shortcut) {
  const link = "(Join-Path ([Environment]::GetFolderPath('Desktop')) 'Tel Aviv.lnk')";
  if (remove) await ps("$l = " + link + "; if (Test-Path $l) { Remove-Item $l }");
  else {
    const r = await ps("$s = (New-Object -ComObject WScript.Shell).CreateShortcut(" + link + "); $s.TargetPath = \"$env:SystemRoot\\System32\\conhost.exe\"; $s.Arguments = " + quote('--headless "' + process.execPath + '" "' + join(app, "src", "team.mjs") + '"') + "; $s.WorkingDirectory = " + quote(home) + "; $s.IconLocation = " + quote(join(app, "src", "star.ico")) + "; $s.Save()");
    say(r.code === 0 ? "Team window: there's a Tel Aviv icon on the desktop." : "Team window: couldn't add the desktop icon. Ask your Claude or Codex to open it instead.");
  }
}
if (remove) {
  // Only Tel Aviv's own working files go. Backups and job results belong to the person.
  const keep = ["safe", "results", "jobs"].filter((x) => existsSync(place(x)) && readdirSync(place(x)).length);
  const gone = ["app", "app-new", "app-old", "update", "tmp", "neutral", "nobody", "safe", "results", "jobs", ...(keep.includes("jobs") ? [] : ["repos"]), "config.json", "guard.json", "hidden.json", "news.json", "safe.json", "updated.json", "ledger.json", "tel-aviv.log"];
  for (const x of gone) if (!keep.includes(x)) rmSync(place(x), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  if (existsSync(home) && !readdirSync(home).length) rmdirSync(home);
  const named = { safe: "backups of your project", results: "files from jobs", jobs: "job folders" };
  say("Tel Aviv was removed." + (keep.length ? " Kept: " + keep.map((x) => named[x]).join(", ") + ", in " + home + ". Delete that folder if you don't want them." : " Nothing of it is left.") + " Your own projects weren't touched. Restart Claude and Codex.");
} else {
  say(connected ? "Done. Restart Claude and Codex. Tel Aviv is on only while its window is open." : "Tel Aviv was copied, but it isn't connected to Claude or Codex.");
  process.exitCode = connected ? 0 : 1;
}
