// Runs by hand: the real Codex and Claude each wait for a pretend job and carry on by themselves. Uses a little usage.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { box, env, path, ask, agent, job } from "./world.mjs";

const { program } = await import("../src/tools.mjs"), mcp = join(dirname(fileURLToPath(import.meta.url)), "../src/mcp.mjs");
const pause = (ms) => new Promise((r) => setTimeout(r, ms)), open = [];
const say = (...x) => { console.log(...x); if (process.env.WAIT_LOG) appendFileSync(process.env.WAIT_LOG, x.join(" ") + "\n"); };
const settings = () => Object.fromEntries(Object.entries(env("alice")).filter(([k]) => /^TEL_AVIV_/.test(k)));
const words = (n) => `Use the telaviv tool wait_for_job with folder ${path("alice")} and jobs [${n}]. Use no other tool. When you have its result, answer with exactly: JOB STATE then a space and its state.`;
const sendJob = async (title, areas) => { const r = await ask("alice", "send_job", job({ title, areas })); assert.equal(r.sent, true, JSON.stringify(r)); return r.job; };
let codexJob, claudeJob;

test("set up", async () => { await agent("jake99", []); codexJob = await sendJob("A", ["a"]); claudeJob = await sendJob("B", ["b"]); mkdirSync(join(box, "empty"), { recursive: true }); });

test("both", async (t0) => {
  t0.after(() => open.forEach((c) => c.kill()));
  const toml = (x) => JSON.stringify(x), bin = await program("codex"), claude = await program("claude"), e = { ...process.env };
  for (const k of Object.keys(e)) if (/^CLAUDE|^TEL_AVIV_/.test(k)) delete e[k];
  const flags = ["command=" + toml(process.execPath), "args=" + toml([mcp]), "tool_timeout_sec=43200", "env={" + Object.entries(settings()).map(([k, v]) => k + "=" + toml(v)).join(",") + "}"].flatMap((x) => ["-c", "mcp_servers.telaviv." + x]);
  const x = spawn(bin[0], [...bin.slice(1), "exec", "--json", "--skip-git-repo-check", "--approve-for-me", "-C", join(box, "empty"), ...flags, "-"], { env: e, windowsHide: true }); open.push(x);
  let out = "", codexAt = 0; const t = Date.now();
  x.stdout.on("data", (d) => { out += d; if (/JOB STATE ready/.test(out.split("\n").filter((l) => /agent_message/.test(l)).join()) && !codexAt) codexAt = Date.now() - t; }); x.stderr.on("data", (d) => (out += d)); x.stdin.end(words(codexJob));
  writeFileSync(join(box, "mcp.json"), JSON.stringify({ mcpServers: { telaviv: { command: process.execPath, args: [mcp], env: settings() } } }));
  // Kept open and idle, the way the desktop app does it.
  const c = spawn(claude[0], ["-p", "--verbose", "--input-format", "stream-json", "--output-format", "stream-json", "--mcp-config", join(box, "mcp.json"), "--strict-mcp-config", "--allowedTools", "mcp__telaviv__wait_for_job", "--model", "haiku"], { cwd: join(box, "empty"), env: { ...e, CLAUDE_AUTO_BACKGROUND_TASKS: "1", CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: "15000" }, windowsHide: true }); open.push(c);
  const seen = []; let err = "";
  c.stderr.on("data", (d) => (err += d));
  createInterface({ input: c.stdout }).on("line", (l) => { try { const m = JSON.parse(l); if (["result", "assistant"].includes(m.type)) seen.push([Math.round((Date.now() - t) / 1000), m.type, m.type === "result" ? m.result : m.message.content.map((y) => y.text || y.name || y.type).join()]); } catch {} });
  c.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: words(claudeJob) } }) + "\n");
  await pause(66000); // Longer than Codex normally allows a tool.
  say("before the job is done:", JSON.stringify(seen), "codex done:", !!codexAt);
  await agent("jake99", ["run:codex"]); const done = Date.now() - t;
  for (let i = 0; i < 40 && !(codexAt && seen.some((s) => s[0] > done / 1000 - 1 && s[1] === "result")); i++) await pause(1000);
  say("job done at", Math.round(done / 1000), "s. Codex carried on at", Math.round(codexAt / 1000), "s. Claude:", JSON.stringify(seen), err.slice(0, 400));
  if (!codexAt) say(out.slice(-1500));
  assert.ok(codexAt > 60000, "Codex"); assert.ok(seen.some((s) => s[0] > done / 1000 - 1 && /JOB STATE ready/.test(s[2])), "Claude");
});
