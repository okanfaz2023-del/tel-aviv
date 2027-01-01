import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { box, env, path, ask, agent, job } from "./world.mjs";

// A Claude or Codex that stays open, like a real one.
const here = dirname(fileURLToPath(import.meta.url)), pause = (ms) => new Promise((r) => setTimeout(r, ms));
function app(who, t) {
  const c = spawn(process.execPath, [join(here, "../src/mcp.mjs")], { env: env(who), cwd: box }), heard = [], waiting = new Map();
  let id = 0;
  t.after(() => c.kill());
  createInterface({ input: c.stdout }).on("line", (l) => { const m = JSON.parse(l); heard.push(m); waiting.get(m.id)?.(m); });
  const send = (m) => c.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
  return { c, heard, send, ended: new Promise((ok) => c.on("close", ok)), call: (name, args) => { const mine = ++id; const p = new Promise((ok) => waiting.set(mine, ok)).then((m) => { const t = m.result.content[0].text; try { return JSON.parse(t); } catch { return { text: t }; } }); p.id = mine; send({ id: mine, method: "tools/call", params: { name, arguments: { folder: path(who), ...args }, _meta: { progressToken: "t" + mine } } }); return p; } };
}
const sendJob = async (more) => { const r = await ask("alice", "send_job", job(more)); assert.equal(r.sent, true, JSON.stringify(r)); return r.job; };

test("the AI that sent a job carries on by itself the moment it's done", async (t) => {
  await agent("jake99", []);
  const one = await sendJob({ title: "One" }), two = await sendJob({ title: "Two", areas: ["other"] }), a = app("alice", t);
  let done = false;
  const first = a.call("wait_for_job", { jobs: [one, two] }).then((r) => ((done = true), r));
  await pause(1500);
  assert.equal(done, false, "it waits");
  assert.ok(a.heard.some((m) => m.method === "notifications/progress" && m.params.progressToken === "t1"), "and says it's alive");
  // The user can go on with other things in the same app meanwhile.
  assert.ok((await a.call("overview")).team || true); assert.equal(done, false);
  await agent("jake99", ["run:codex"]);
  const r = await first;
  assert.equal(r.state, "ready", JSON.stringify(r)); assert.ok(r.summary && r.files.length && r.open.length); assert.match(r.next, /Carry on now/);
  assert.deepEqual(r.still_waiting_for, [r.job === one ? two : one]);
  // Told once, not again with the next answer.
  assert.ok(!((await a.call("overview")).news || []).some((x) => x.job === r.job));
  // No is an answer too.
  const rest = a.call("wait_for_job", { jobs: [await sendJob({ title: "Four", areas: ["four"] })] });
  await agent("jake99", ["decline"]);
  const last = await rest;
  assert.equal(last.state, "declined", JSON.stringify(last)); assert.equal(last.still_waiting_for, undefined);
  // One that had already finished answers straight away.
  assert.equal((await a.call("wait_for_job", { jobs: [r.job] })).state, "ready");
  a.c.stdin.end(); await a.ended;
});

test("cancelling or closing the app stops the waiting", async (t) => {
  const n = await sendJob({ title: "Three", areas: ["three"] }), a = app("alice", t), p = a.call("wait_for_job", { jobs: [n] });
  await pause(700);
  a.send({ method: "notifications/cancelled", params: { requestId: p.id } });
  await pause(900);
  const quiet = a.heard.length; await pause(900);
  assert.equal(a.heard.length, quiet, "nothing more is said"); assert.ok(!a.heard.some((m) => m.id === p.id));
  a.call("wait_for_job", { jobs: [n] }); await pause(500);
  assert.match((await a.call("wait_for_job", { jobs: [] })).text, /Say which jobs/);
  assert.match((await a.call("wait_for_job", { jobs: [99999] })).text, /can't find|isn't a job/);
  const at = Date.now(); a.c.stdin.end(); await a.ended;
  assert.ok(Date.now() - at < 3000, "nothing is left running");
});
