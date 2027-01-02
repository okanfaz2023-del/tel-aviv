import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { hub, git, path, remote, real, box, ask, use, agent } from "./world.mjs";

// The owner builds in their real project's folder, and the team copy is another folder next to it.
const home = join(box, "alice", "main game"), put = (to, text) => { mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, text); };
const look = (who) => use(who, 'return data.teamData("team/game")');

test("an owner's work in their real folder shows up for everyone, by name only", async () => {
  hub.db.admins = ["alice"];
  git(box, "--git-dir=" + remote, "clone", "-q", "--bare", remote, real);
  git(box, "clone", "-q", real, home);
  const file = join(box, "alice", "home", "config.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), vault: { "owner/real": "team/game" } }));
  await agent("alice", []); assert.deepEqual((await look("jake99")).people.find((p) => p.login === "alice").changing, [], "nothing unfinished yet");

  put(join(home, "src/door.lua"), "mine\n"); put(join(home, "src/Guard.lua"), "the-words-inside\n"); put(path("jake99", "src/door.lua"), "his\n");
  
  await agent("jake99", []); const shown = await agent("alice", []);
  assert.ok(shown.some((p) => p.title === "You and Jake are changing the same file" && /src\/door\.lua/.test(p.body)), JSON.stringify(shown));
  for (const who of ["alice", "jake99"]) {
    const now = await look(who), her = now.people.find((p) => p.login === "alice");
    assert.deepEqual(her.places, [{ at: "src", what: "Guard.lua, door.lua", n: 2 }], who); assert.equal(her.last.now, true);
    assert.ok(now.needs.some((n) => n.text === "You and " + (who === "alice" ? "Jake" : "Alice") + " are changing the same file"), who);
  }
  assert.ok((await look("jake99")).feed.some((f) => f.who === "Alice" && f.text === "is changing src (Guard.lua, door.lua)"));
  assert.match((await ask("jake99", "claim", { title: "Guard", areas: ["src/Guard.lua"] })).text, /Alice is changing src\/Guard\.lua/);

  // Finished work goes straight into her real project, and everyone still hears about it.
  git(home, "config", "user.email", "alice@example.invalid");
  const commit = (who, title) => git(home, "-c", "user.email=" + who + "@example.invalid", "commit", "-q", "--allow-empty", "-m", title + "\n\nmore words below");
  commit("jake99", "Jake's own thing"); commit("alice", "Guards at the gate"); await agent("alice", []);
  for (const who of ["alice", "jake99"]) {
    const now = await look(who); assert.equal(now.people.find((p) => p.login === "alice").done.title, "Guards at the gate");
    assert.deepEqual(now.feed.filter((f) => /main project/.test(f.text)).map((f) => f.text), ["finished in the main project: Guards at the gate"], who);
    assert.ok(!/more words below/.test(JSON.stringify(now)));
  }
  // She finished a file he's still changing, and the team copy has the old one. Both are told until it's shared.
  git(home, "add", "src/door.lua"); commit("alice", "Better door");
  const two = await agent("alice", []); assert.ok(two.some((p) => p.title === "You and Jake both changed the same file" && /src\/door\.lua/.test(p.body)), JSON.stringify(two));
  const his = await agent("jake99", []); assert.ok(his.some((p) => p.title === "Alice already changed a file you're on"), JSON.stringify(his));
  const clash = async (who) => (await look(who)).needs.filter((n) => /changed the same file/.test(n.text)).map((n) => n.text);
  assert.deepEqual(await clash("alice"), ["You and Jake both changed the same file"]); assert.deepEqual(await clash("jake99"), ["Alice already changed the same file"]);
  assert.ok(!(await look("alice")).needs.some((n) => /are changing the same/.test(n.text)), "only one warning about it");
  const c = await ask("jake99", "claim", { title: "Door", areas: ["src/door.lua"] }); assert.deepEqual(c.newer_elsewhere.files, [{ who: "Alice", files: ["src/door.lua"] }], JSON.stringify(c)); await ask("jake99", "release", { number: c.number });
  // Something that only exists in her real project is never named this way.
  git(home, "add", "src/Guard.lua"); commit("alice", "Guard"); await agent("alice", []);
  assert.deepEqual((await use("jake99", 'const j=await import(' + JSON.stringify(new URL("../src/jobs.mjs", import.meta.url).href) + ');return j.readComputers("team/game")')).alice.ahead, ["src/door.lua"]);
  git(home, "reset", "-q", "--soft", "HEAD~1"); git(home, "reset", "-q");
  // Once her version is in the team copy, the warning goes away by itself.
  put(path("alice", "src/door.lua"), "mine\n"); const sent = await ask("alice", "share_work", { title: "Better door" }); assert.equal(sent.added_to_main, true, JSON.stringify(sent));
  await agent("alice", []); assert.deepEqual([await clash("alice"), await clash("jake99")], [[], []]);
  // And an old version in her folder isn't called newer.
  put(path("alice", "src/door.lua"), "newest\n"); await ask("alice", "share_work", { title: "Newest door" }); await agent("alice", []); assert.deepEqual(await clash("alice"), []);

  // Having Claude and Claude being able to run jobs are two different things.
  await use("alice", 'const no={ready:false,problem:"Claude\'s job runner isn\'t signed in.",tools:[]},yes={ready:true,problem:"",tools:[]};const j=await import(' + JSON.stringify(new URL("../src/jobs.mjs", import.meta.url).href) + ');await j.shareComputer("team/game",{codex:yes,claude:no,apps:[]});return 1');
  const ai = (await look("jake99")).people.find((p) => p.login === "alice"); assert.deepEqual([ai.has, ai.can], [["claude", "codex"], ["codex"]]); assert.ok(ai.done.title);

  const index = readFileSync(join(home, ".git/index")), head = git(home, "rev-parse", "HEAD"); await agent("alice", []);
  // Names only. What's in the files stays on her computer, and the team copy gets no work by itself.
  const said = hub.db.issues.map((i) => (i.body || "") + (i.body || "").replace(/[A-Za-z0-9+/=]{40,}/g, (x) => Buffer.from(x, "base64").toString())).join("\n");
  assert.match(said, /Guard\.lua/); assert.ok(!/the-words-inside/.test(said));
  assert.ok(!/Guard/.test(git(box, "--git-dir=" + remote, "ls-tree", "-r", "--name-only", "main")));
  // Her real folder is only read, and the folder next to it still follows the team.
  assert.deepEqual(readFileSync(join(home, ".git/index")), index); assert.equal(git(home, "rev-parse", "HEAD"), head); assert.equal(git(home, "for-each-ref", "refs/tel-aviv"), "");
  rmSync(home, { recursive: true, force: true }); await agent("alice", []);
  assert.deepEqual((await look("jake99")).people.find((p) => p.login === "alice").changing, [], "gone when it's gone");
});
