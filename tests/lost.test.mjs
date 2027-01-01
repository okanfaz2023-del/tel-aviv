import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, mkdirSync, appendFileSync, renameSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { path, ask, use, hub, git, agent, job, remote, runs } from "./world.mjs";
import { rbxm } from "./rbxm.mjs";

const put = (who, file, data) => { mkdirSync(dirname(path(who, file)), { recursive: true }); writeFileSync(path(who, file), data); };

test("a file only one person has is never written over", async () => {
  hub.db.admins = ["alice", "jake99"];
  appendFileSync(git(path("alice"), "rev-parse", "--path-format=absolute", "--git-path", "info/exclude"), "\nMyGame.rbxl\n");
  put("alice", "MyGame.rbxl", "the only copy"); put("jake99", "MyGame.rbxl", "jake's"); put("jake99", "src/new.lua", "1\n");
  assert.equal((await ask("jake99", "share_work", { title: "Game" })).added_to_main, true);
  const r = await ask("alice", "get_latest");
  assert.match(r.text, /only on this computer: MyGame\.rbxl/, JSON.stringify(r));
  assert.equal(readFileSync(path("alice", "MyGame.rbxl"), "utf8"), "the only copy"); assert.ok(!existsSync(path("alice", "src/new.lua")), "all or nothing");
  renameSync(path("alice", "MyGame.rbxl"), path("alice", "mine.txt")); put("alice", "MyGame.rbxl", "jake's");
  assert.ok(!(await ask("alice", "get_latest")).error, "the same file on both sides is fine"); assert.equal(readFileSync(path("alice", "MyGame.rbxl"), "utf8"), "jake's");
});

test("a key inside a build doesn't leave the computer", async () => {
  const key = "ghp_" + "aB3dE6".repeat(6);
  put("jake99", "studio/Workspace/Kit.rbxm", rbxm([["Model", "Kit"], ["Script", "S", "local k = '" + key + "'"]], true));
  assert.ok(!readFileSync(path("jake99", "studio/Workspace/Kit.rbxm"), "latin1").includes(key), "packed, so it can't just be searched for");
  assert.match((await ask("jake99", "share_work", { title: "Kit" })).text, /Kit\.rbxm \(contains what looks like a real key/);
});

test("asking for two versions at once never mixes them up", async () => {
  const at = path("alice"), other = path("sam");
  git(path("jake99"), "push", "-q", "origin", git(path("jake99"), "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "not approved") + ":refs/heads/tel-aviv/jake99/waiting");
  const r = await use("alice", "const g=await import(" + JSON.stringify(new URL("../src/git.mjs", import.meta.url).href) + ");const at=" + JSON.stringify(at) + ',names=["main","tel-aviv/jake99/waiting"],want={};for(const x of names)want[x]=(await g.git(at,["ls-remote","origin","refs/heads/"+x])).split("\\t")[0];let wrong=0;const go=async(x)=>{for(let i=0;i<8;i++)if(await g.fetchRef(at,"refs/heads/"+x)!==want[x])wrong++};await Promise.all(names.map(go));return {wrong,different:want[names[0]]!==want[names[1]],left:await g.git(at,["for-each-ref","refs/tel-aviv/asked/"])}');
  assert.deepEqual(r, { wrong: 0, different: true, left: "" }, JSON.stringify(r));
});

test("the internet dropping right when a job is done doesn't waste it", async () => {
  (await import("node:fs")).rmSync(path("jake99", "studio"), { recursive: true });
  const s = await ask("alice", "send_job", job()); assert.equal(s.sent, true, JSON.stringify(s));
  const before = runs(), going = agent("jake99", ["run:codex"]);
  while (runs() === before) await new Promise((r) => setTimeout(r, 20));
  renameSync(remote, remote + ".off"); setTimeout(() => renameSync(remote + ".off", remote), 3000);
  await going;
  const r = await ask("alice", "get_result", { job: s.job }); assert.equal(r.state, "ready", JSON.stringify(r)); assert.ok(r.files.includes("sounds/door.wav"));
});
