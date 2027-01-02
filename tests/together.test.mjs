import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { hub, git, path, ask, agent, use, job } from "./world.mjs";

const put = (who, file, text) => { mkdirSync(dirname(path(who, file)), { recursive: true }); writeFileSync(path(who, file), text); };
const get = (who, file) => readFileSync(path(who, file), "utf8");
const look = (who) => use(who, 'return data.teamData("team/game")');
const share = (who, title) => ask(who, "share_work", { title, add_to_main: true });

test("changes are noticed even if nobody said anything", async () => {
  put("jake99", "src/door.lua", "jake\ntwo\nthree\n");
  await agent("jake99", []);
  assert.deepEqual((await look("alice")).people.find((p) => p.login === "jake99").changing, ["src/door.lua"]);
  // What he's on is in plain sight, even though he never said.
  const seen = await look("alice"), him = seen.people.find((p) => p.login === "jake99");
  assert.deepEqual(him.places, [{ at: "src", what: "door.lua", n: 1 }]); assert.equal(him.last.file, "door.lua"); assert.equal(him.last.now, true);
  assert.ok(seen.feed.some((f) => f.text === "is changing src (door.lua)" && f.who === him.name), JSON.stringify(seen.feed));
  assert.ok(!(await look("jake99")).feed.some((f) => /^(is|was) changing/.test(f.text)), "nobody is told about themselves");
  assert.match((await ask("alice", "claim", { title: "Door", areas: ["src/door.lua"] })).text, /Jake is changing src\/door.lua/);
  const c = await ask("alice", "claim", { title: "All code", areas: ["src"] });
  assert.deepEqual(c.leave_alone, [{ who: "Jake", files: ["src/door.lua"] }], JSON.stringify(c));
  await ask("alice", "release", { number: c.number });
  const s = await ask("alice", "send_job", job({ to: "Jake", areas: ["sounds"] }));
  assert.equal(s.sent, true);
  await ask("alice", "cancel_job", { job: s.job });
});

test("both people are warned about the same file, once", async () => {
  put("alice", "src/door.lua", "one\ntwo\nalice\n");
  const shown = await agent("alice", []);
  assert.equal(shown[0].title, "You and Jake are changing the same file");
  assert.match(shown[0].body, /src\/door.lua/);
  for (const [who, other] of [["alice", "Jake"], ["jake99", "Alice"]]) assert.ok((await look(who)).needs.some((n) => n.text === "You and " + other + " are changing the same file"), who);
});

test("different lines in the same file are simply combined", async () => {
  const a = await share("alice", "Bottom");
  assert.equal(a.added_to_main, true, JSON.stringify(a));
  const j = await share("jake99", "Top");
  assert.equal(j.added_to_main, true, JSON.stringify(j));
  assert.equal(get("jake99", "src/door.lua"), "jake\ntwo\nalice\n");
  // Starting the next thing brings in the latest and the old part is free.
  const c = await ask("alice", "claim", { title: "Lamps", areas: ["lamps"] });
  assert.ok(c.latest.updated.includes("src/door.lua"), JSON.stringify(c));
  assert.equal(get("alice", "src/door.lua"), "jake\ntwo\nalice\n");
  put("alice", "lamps/one.lua", "lamp\n");
  await share("alice", "Lamps");
  assert.ok((await ask("jake99", "claim", { title: "Lamps too", areas: ["lamps"] })).number, "sharing freed the part");
});

test("the same lines: both versions are handed over and combined, nothing lost", async () => {
  await ask("jake99", "get_latest");
  put("alice", "src/door.lua", "jake\nALICE\nalice\n");
  put("jake99", "src/door.lua", "jake\nJAKE\nalice\n");
  put("jake99", "src/new.lua", "jake's new file\n");
  assert.equal((await share("alice", "Middle")).added_to_main, true);
  assert.match((await share("jake99", "Middle too")).text, /nothing was shared.*src\/door.lua/);
  const c = await ask("jake99", "get_latest");
  assert.equal(readFileSync(c.files[0].team_version, "utf8"), "jake\nALICE\nalice\n");
  assert.equal(get("jake99", "src/door.lua"), "jake\nJAKE\nalice\n", "untouched so far");
  put("jake99", "src/door.lua", "jake\nALICE and JAKE\nalice\n");
  // An out of date answer, or a file that doesn't clash, can't be used to skip someone's work.
  assert.equal((await ask("jake99", "get_latest", { combined: ["src/door.lua"], version: "0".repeat(40) })).clash, true);
  assert.equal((await ask("jake99", "get_latest", { combined: ["lamps/one.lua"], version: c.version })).clash, true);
  const r = await ask("jake99", "get_latest", { combined: ["src/door.lua"], version: c.version });
  assert.ok(r.updated, JSON.stringify(r));
  assert.equal(get("jake99", "src/door.lua"), "jake\nALICE and JAKE\nalice\n");
  assert.equal((await share("jake99", "Both")).added_to_main, true);
  await ask("alice", "get_latest");
  assert.equal(get("alice", "src/door.lua"), "jake\nALICE and JAKE\nalice\n");
  assert.equal(get("alice", "src/new.lua"), "jake's new file\n");
});

test("work saved by the AI's own git steps doesn't get anyone stuck", async () => {
  put("jake99", "src/ai.lua", "saved by the AI\n");
  git(path("jake99"), "add", "-A"); git(path("jake99"), "commit", "-qm", "AI commit");
  put("alice", "src/other.lua", "other\n");
  await share("alice", "Other");
  const shown = await agent("jake99", []);
  assert.deepEqual(shown, []);
  assert.deepEqual((await look("alice")).people.find((p) => p.login === "jake99").changing, ["src/ai.lua"], "only his own work counts as his");
  // It came by itself, without him asking, or it comes now.
  await ask("jake99", "get_latest"); assert.equal(get("jake99", "src/other.lua"), "other\n");
  assert.equal(get("jake99", "src/ai.lua"), "saved by the AI\n");
  assert.equal((await share("jake99", "AI work")).added_to_main, true);
});

test("three people adding at the same moment all get in", async () => {
  await ask("sam", "connect_project", { name: "Sam" });
  const all = ["alice", "jake99", "sam"];
  await Promise.all(all.map((w) => ask(w, "get_latest")));
  for (const w of all) put(w, "work/" + w + ".lua", w + "\n");
  let left = all;
  for (let i = 0; left.length && i < 4; i++) { const r = await Promise.all(left.map((w) => share(w, "From " + w))); left = left.filter((w, n) => !r[n].added_to_main); }
  assert.deepEqual(left, []);
  await Promise.all(all.map((w) => ask(w, "get_latest")));
  for (const w of all) for (const o of all) assert.equal(get(w, "work/" + o + ".lua"), o + "\n");
  for (const w of all) assert.equal(git(path(w), "status", "--porcelain"), "", w);
});

test("someone who vanished doesn't block a part forever", async () => {
  const c = await ask("sam", "claim", { title: "Old thing", areas: ["old"] });
  assert.match((await ask("alice", "claim", { title: "x", areas: ["old"] })).text, /sam has old/);
  hub.db.issues[c.number - 1].created_at = new Date(Date.now() - 3 * 86400000).toISOString();
  const pc = hub.db.issues.find((i) => i.user.login === "sam" && i.labels.some((l) => l.name === "tel-aviv-computer"));
  pc.body = pc.body.replace(/(<!-- tel-aviv-computer:)([A-Za-z0-9+/=]+)/, (m, a, b) => a + Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(b, "base64")), seen: new Date(Date.now() - 3 * 86400000).toISOString() })).toString("base64"));
  const r = await ask("alice", "claim", { title: "x", areas: ["old"] });
  assert.ok(r.number, JSON.stringify(r));
  assert.match(r.note, /hasn't been around/);
});

test("shared work that isn't in the project yet is listed, then clears itself", async () => {
  put("alice", "src/later.lua", "later\n");
  assert.equal((await ask("alice", "share_work", { title: "Later", add_to_main: false })).added_to_main, false);
  const has = async () => (await look("alice")).needs.some((n) => n.text.startsWith("You shared Later"));
  assert.ok(await has());
  assert.equal((await share("alice", "Later")).added_to_main, true);
  assert.ok(!(await has()));
});
