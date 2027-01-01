// Opens and clicks the real windows. Used by the window tests.
import { after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hub, box, env } from "./world.mjs";

const team = join(dirname(fileURLToPath(import.meta.url)), "../src/team.mjs");
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (what, f, ms = 20000) => { for (const end = Date.now() + ms; ; await wait(300)) { const x = await f(); if (x) return x; assert.ok(Date.now() < end, "waited too long for: " + what); } };
export const ps = (text) => execFileSync("powershell.exe", ["-NoProfile", "-Command", text], { encoding: "utf8", windowsHide: true }).trim();
const open = new Set();
export const start = (who, more) => { const c = spawn(process.execPath, [team], { env: env(who, more), cwd: box, windowsHide: true, stdio: "ignore" }); open.add(c); c.on("close", () => open.delete(c)); return c; };
export const ended = (c) => c.exitCode !== null || c.signalCode !== null;
// The windows that belong to one running Tel Aviv, by script name.
export const windows = (c) => { const t = ps(`Get-CimInstance Win32_Process -Filter "ParentProcessId=${c.pid} AND Name='powershell.exe'" | ForEach-Object { $q = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; if ($q -and $q.MainWindowHandle -ne 0) { [string]$q.Id + ' ' + [regex]::Match($_.CommandLine, '(team|popup)\\.ps1').Groups[1].Value } }`); return Object.fromEntries(t.split(/\r?\n/).filter(Boolean).map((l) => l.split(" ").reverse())); };
export const close = (id) => ps(`(Get-Process -Id ${id}).CloseMainWindow() | Out-Null`);
export const press = (id, name) => ps(`Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$w = [Windows.Automation.AutomationElement]::FromHandle((Get-Process -Id ${id}).MainWindowHandle)
$b = $w.FindFirst('Descendants', (New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), '${name}'))
$b.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()`);
export const state = (n) => hub.db.issues.find((i) => i.number === n).labels.map((l) => l.name || l).find((l) => l.startsWith("tel-aviv:"));
after(() => open.forEach((c) => c.kill()));
