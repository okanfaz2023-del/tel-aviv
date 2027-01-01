// Checks the real windows on a real screen. They show up for a moment: npm run test:windows
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hub, box, ask, env, job, use } from "./world.mjs";

const team = join(dirname(fileURLToPath(import.meta.url)), "../src/team.mjs");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, f, ms = 20000) => { for (const end = Date.now() + ms; ; await wait(300)) { const x = await f(); if (x) return x; assert.ok(Date.now() < end, "waited too long for: " + what); } };
const ps = (text) => execFileSync("powershell.exe", ["-NoProfile", "-Command", text], { encoding: "utf8", windowsHide: true }).trim();
const open = new Set();
const start = (who, more) => { const c = spawn(process.execPath, [team], { env: env(who, more), cwd: box, windowsHide: true, stdio: "ignore" }); open.add(c); c.on("close", () => open.delete(c)); return c; };
const ended = (c) => c.exitCode !== null || c.signalCode !== null;
// The windows that belong to one running Tel Aviv, by script name.
const windows = (c) => { const t = ps(`Get-CimInstance Win32_Process -Filter "ParentProcessId=${c.pid} AND Name='powershell.exe'" | ForEach-Object { $q = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; if ($q -and $q.MainWindowHandle -ne 0) { [string]$q.Id + ' ' + [regex]::Match($_.CommandLine, '(team|popup)\\.ps1').Groups[1].Value } }`); return Object.fromEntries(t.split(/\r?\n/).filter(Boolean).map((l) => l.split(" ").reverse())); };
const close = (id) => ps(`(Get-Process -Id ${id}).CloseMainWindow() | Out-Null`);
const press = (id, name) => ps(`Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$w = [Windows.Automation.AutomationElement]::FromHandle((Get-Process -Id ${id}).MainWindowHandle)
$b = $w.FindFirst('Descendants', (New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), '${name}'))
$b.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()`);
const state = (n) => hub.db.issues.find((i) => i.number === n).labels.map((l) => l.name || l).find((l) => l.startsWith("tel-aviv:"));
after(() => open.forEach((c) => c.kill()));

test("with no project it says how to start, and a new project shows up by itself", async () => {
  const home = join(box, "new-home"), c = start("sam", { TEL_AVIV_HOME: home });
  const shown = () => { try { return JSON.parse(readFileSync(join(home, "tmp", readdirSync(join(home, "tmp")).find((f) => /^team-.*json$/.test(f))), "utf8")); } catch { return {}; } };
  const w = await until("the window", () => windows(c).team);
  await until("the first steps", () => shown().empty);
  assert.equal(shown().problem, "", "nothing is wrong");
  const c2 = { projects: { "team/game": { folder: join(box, "sam", "game") } }, name: "Sam" };
  await ask("sam", "connect_project", { name: "Sam" });
  writeFileSync(join(home, "config.json"), JSON.stringify(c2));
  await until("the project", () => shown().data?.repo === "team/game", 30000);
  assert.equal(shown().empty, false);
  assert.equal(shown().tabs.length, 1);
  // A second project gets its own tab, and something waiting there is noticed from this one.
  c2.projects["team/other"] = c2.projects["team/game"];
  writeFileSync(join(home, "config.json"), JSON.stringify(c2));
  const tabs = await until("both tabs, counted", () => { const x = shown().tabs; return x?.length === 2 && x; });
  assert.deepEqual(tabs.map((x) => [x.name, x.on]), [["game", true], ["other", false]]);
  const sent = await ask("alice", "send_job", job({ to: "sam", title: "Look here", tools: [], areas: ["other"] }));
  assert.equal(sent.sent, true, JSON.stringify(sent));
  await until("the other tab to count it", () => shown().tabs[1].needs === 1 && !shown().tabs[1].on, 30000);
  press(w, "other");
  await until("the other project", () => shown().data?.repo === "team/other" && shown().tabs[1].on, 15000);
  await ask("alice", "cancel_job", { job: sent.job });
  close(w);
  await until("it to close", () => ended(c));
});

test("it is on only while the window is open", async () => {
  const sent = await ask("alice", "send_job", job());
  const first = start("jake99");
  const w = await until("the window and the job popup", () => { const x = windows(first); return x.team && x.popup && x; });
  const second = start("jake99");
  await until("the second copy to step aside", () => ended(second));
  assert.ok(!ended(first));
  assert.equal((await ask("jake99", "open_team_window")).opened, true);
  assert.ok(!ended(first), "still the same window");
  close(w.team);
  await until("everything to close", () => ended(first));
  await wait(500);
  assert.equal(ps(`@(Get-Process -Id ${w.team},${w.popup} -ErrorAction SilentlyContinue).Count`), "0", "no window is left behind");
  assert.equal(state(sent.job), "tel-aviv:waiting", "closing is never an approval");
  await ask("alice", "cancel_job", { job: sent.job });
});

test("closing during a job lets it finish, and opening again doesn't break it", async () => {
  const sent = await ask("alice", "send_job", job({ title: "Long one" }));
  const first = start("jake99", { FAKE_CODEX: "steady" });
  const w = await until("the job popup", () => { const x = windows(first); return x.team && x.popup && x; });
  press(w.popup, "Run");
  await until("the job to start", () => state(sent.job) === "tel-aviv:running");
  close(w.team);
  await wait(1000);
  assert.ok(!ended(first), "still finishing the job");
  const again = start("jake99");
  await until("the new window", () => windows(again).team);
  assert.equal(state(sent.job), "tel-aviv:running", "not mistaken for a broken job");
  await until("the job to finish", () => state(sent.job) === "tel-aviv:ready", 30000);
  await until("the first one to end", () => ended(first));
  const t = windows(again).team;
  again.kill();
  await until("a window whose program stopped to close", () => ps(`@(Get-Process -Id ${t} -ErrorAction SilentlyContinue).Count`) === "0");
});
