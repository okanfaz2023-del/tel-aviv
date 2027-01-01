// Puts Tel Aviv on this computer and connects it to Claude and Codex.
import { cpSync, rmSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { home, place, folder } from "./util.mjs";
import { program, run, title } from "./tools.mjs";

const remove = process.argv.includes("--remove"), shortcut = !process.argv.includes("--no-shortcut");
const source = dirname(dirname(fileURLToPath(import.meta.url))), app = place("app");
const quote = (x) => "'" + x.replaceAll("'", "''") + "'";
const ps = (text) => run("powershell.exe", ["-NoProfile", "-Command", "$ErrorActionPreference='Stop'; " + text]);
const say = (x) => console.log(x);

// Closes only Tel Aviv's own window, so its files can be replaced.
const own = (f) => "$_.CommandLine -like ('*' + " + quote(join(app, "src", f)) + " + '*')";
await ps("Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { " + own("agent.mjs") + " -or " + own("team.mjs") + " } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }");
if (!remove && resolve(source) !== resolve(app)) {
  rmSync(app, { recursive: true, force: true });
  folder("app");
  for (const x of ["src", "package.json"]) cpSync(join(source, x), join(app, x), { recursive: true });
}
const entry = join(app, "src", "mcp.mjs");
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
  if (existsSync(app)) rmSync(app, { recursive: true, force: true });
  say("Tel Aviv was removed. Your projects and job results were left alone in " + home + ".");
} else {
  say(connected ? "Done. Restart Claude and Codex. Tel Aviv is on only while its window is open." : "Tel Aviv was copied, but it isn't connected to Claude or Codex.");
  process.exitCode = connected ? 0 : 1;
}
