// Finds Claude, Codex and programs like Blender, and works out what each can really do.
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { folder } from "./util.mjs";

export function run(bin, args, { timeout = 60000, cwd = folder("neutral"), input = "" } = {}) {
  return new Promise((resolve) => {
    let out = "";
    const child = spawn(bin, args, { cwd, windowsHide: true, timeout });
    child.on("error", () => resolve({ code: -1, out }));
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
    child.on("close", (code) => resolve({ code, out }));
  });
}
const list = (dir) => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};
const newest = (dir) => list(dir).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })).map((x) => join(dir, x));
const first = (paths) => paths.find((p) => p && existsSync(p));
const onPath = async (name) => (await run("where.exe", [name])).out.split(/\r?\n/).map((x) => x.trim()).filter((x) => existsSync(x));
async function packageFolder(name) {
  const r = await run("powershell.exe", ["-NoProfile", "-Command", "(Get-AppxPackage -Name " + name + ").InstallLocation"]);
  return r.out.trim().split(/\r?\n/)[0];
}

// Each program is returned as [file, ...fixed arguments], so no shell is ever needed.
async function findCodex() {
  if (process.env.TEL_AVIV_TEST_CODEX) return [process.execPath, process.env.TEL_AVIV_TEST_CODEX];
  const exe = (await onPath("codex.exe"))[0];
  if (exe) return [exe];
  for (const cmd of await onPath("codex.cmd")) {
    const js = join(dirname(cmd), "node_modules", "@openai", "codex", "bin", "codex.js");
    if (existsSync(js)) return [process.execPath, js];
  }
  const app = await packageFolder("OpenAI.Codex");
  const inside = app && join(app, "app", "resources", "codex.exe");
  return inside && existsSync(inside) ? [inside] : null;
}
async function findClaude() {
  if (process.env.TEL_AVIV_TEST_CLAUDE) return [process.execPath, process.env.TEL_AVIV_TEST_CLAUDE];
  const local = process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local");
  const exe = first([...(await onPath("claude.exe")), join(homedir(), ".local", "bin", "claude.exe")]);
  if (exe) return [exe];
  // The Claude desktop app keeps its own copy.
  const roots = [
    ...list(join(local, "Claude-Data")).map((x) => join(local, "Claude-Data", x, "claude-code")),
    join(process.env.APPDATA || "", "Claude", "claude-code"),
  ];
  for (const root of roots)
    for (const v of newest(root)) {
      const found = first([join(v, "claude.exe"), ...newest(v).map((x) => join(x, "claude.exe"))]);
      if (found) return [found];
    }
  return null;
}
const found = {};
export const program = async (ai) => (found[ai] ||= await (ai === "codex" ? findCodex() : findClaude()));
export const title = { codex: "Codex", claude: "Claude" };

async function inspect(ai) {
  const bin = await program(ai);
  if (!bin) return { ready: false, problem: title[ai] + " isn't installed.", tools: [] };
  const ask = (args, o) => run(bin[0], [...bin.slice(1), ...args], o);
  const [login, help, tools] = await Promise.all(
    ai === "codex"
      ? [ask(["login", "status"]), ask(["exec", "--help"]), ask(["mcp", "list", "--json"])]
      : [ask(["auth", "status"]), ask(["--help"]), ask(["mcp", "list"], { timeout: 90000 })],
  );
  let names = [];
  // Only names are kept. The full list can contain private settings.
  if (ai === "codex") {
    try {
      const rows = JSON.parse(tools.out.slice(tools.out.indexOf("[")));
      names = rows.filter((x) => x.enabled).map((x) => x.name);
    } catch {}
  } else
    for (const line of tools.out.split(/\r?\n/)) {
      const m = /^(.+?): .* - .*Connected\s*$/.exec(line);
      if (m) names.push(m[1].replace(/^plugin:[^:]+:/, ""));
    }
  const flags = ai === "codex" ? ["--approve-for-me", "--output-schema", "--json"] : ["--json-schema", "--permission-mode", "--permission-prompts"];
  const old = flags.some((f) => !help.out.includes(f));
  const problem = login.code !== 0
    ? (ai === "claude" ? "Claude's job runner isn't signed in. Open Terminal, run: claude auth login (signing in to the Claude app doesn't cover it)." : "Codex isn't signed in. Open Terminal, run: codex login")
    : old ? title[ai] + " is too old to run jobs. Update it." : "";
  return { ready: !problem, problem, tools: names.filter((n) => n !== "telaviv") };
}

// Programs a game team is likely to need. Only these names are ever shared with the team.
const known = {
  Blender: { exe: () => newest("C:\\Program Files\\Blender Foundation").map((x) => join(x, "blender.exe")), process: "blender.exe" },
  "Roblox Studio": { exe: () => newest(join(process.env.LOCALAPPDATA || "", "Roblox", "Versions")).map((x) => join(x, "RobloxStudioBeta.exe")), process: "RobloxStudioBeta.exe" },
  Unity: { exe: () => newest("C:\\Program Files\\Unity\\Hub\\Editor").map((x) => join(x, "Editor", "Unity.exe")), process: "Unity.exe" },
  "Unreal Engine": { exe: () => newest("C:\\Program Files\\Epic Games").map((x) => join(x, "Engine", "Binaries", "Win64", "UnrealEditor.exe")), process: "UnrealEditor.exe" },
  Audacity: { exe: () => ["C:\\Program Files\\Audacity\\Audacity.exe"], process: "Audacity.exe" },
  Reaper: { exe: () => ["C:\\Program Files\\REAPER (x64)\\reaper.exe"], process: "reaper.exe" },
  GIMP: { exe: () => newest("C:\\Program Files").filter((x) => /GIMP/i.test(x)).flatMap((x) => newest(join(x, "bin")).filter((y) => /gimp-\d[\d.]*\.exe$/i.test(y))), process: "gimp" },
  Krita: { exe: () => ["C:\\Program Files\\Krita (x64)\\bin\\krita.exe"], process: "krita.exe" },
};
const plain = (x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, "");
export const same = (a, b) => {
  const x = plain(a), y = plain(b);
  return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))));
};
export const knownApps = Object.keys(known);
export const appPath = (name) => {
  const key = knownApps.find((k) => same(k, name));
  return key ? first(known[key].exe()) : undefined;
};

export async function abilities() {
  const [codex, claude] = await Promise.all([inspect("codex"), inspect("claude")]);
  return { codex, claude, apps: knownApps.filter((k) => appPath(k)) };
}

// What a job needs that this computer, using this AI, does not have.
export function missing(job, ai, have) {
  const side = have?.[ai];
  if (!side) return [{ what: title[ai], fix: "It isn't set up for Tel Aviv on that computer." }];
  const gaps = side.ready ? [] : [{ what: title[ai], fix: side.problem }];
  for (const tool of job.tools || [])
    if (!side.tools.some((t) => same(t, tool)))
      gaps.push({ what: tool + " connected to " + title[ai], fix: (have.apps.some((a) => same(a, tool)) ? tool + " is installed, but it isn't connected to " + title[ai] + ". " : "") + "Connect the " + tool + " tool to " + title[ai] + " on that computer." });
  for (const app of job.apps || [])
    if (!have.apps.some((a) => same(a, app)))
      gaps.push({ what: app, fix: knownApps.some((k) => same(k, app)) ? "Install " + app + " on that computer." : "Tel Aviv can't check for this program yet. Ask them if they have it, then list it under things to know instead." });
  return gaps;
}

// Connected tools like Blender only work while the program itself is open.
export async function openApps(job) {
  // Tests and the practice game must never open real programs.
  if (process.env.TEL_AVIV_TEST_API) return [];
  const names = [...new Set([...(job.apps || []), ...(job.tools || [])])];
  const opened = [];
  // Roblox Studio is opened with a copy of the game made for the job. See studio.mjs.
  for (const key of knownApps.filter((k) => k !== "Roblox Studio" && names.some((n) => same(k, n)))) {
    const exe = first(known[key].exe());
    if (!exe) continue;
    const running = (await run("tasklist.exe", ["/FO", "CSV", "/NH"])).out.toLowerCase().includes('"' + known[key].process.toLowerCase());
    if (running) continue;
    spawn(exe, [], { detached: true, stdio: "ignore", cwd: dirname(exe) }).on("error", () => {}).unref();
    opened.push(key);
  }
  return opened;
}
