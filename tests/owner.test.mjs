import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { hub, git, path, remote, real, box, ask, agent, use } from "./world.mjs";

const at = (repo, ...a) => git(box, "--git-dir=" + repo, ...a);
const save = (who, file, text, title) => { writeFileSync(path(who, file), text); git(path(who), "add", "-A"); git(path(who), "commit", "-qm", title); };

test("the owner's own saves and a friend's work on top both reach the real project", async () => {
  at(remote, "clone", "-q", "--bare", remote, real);
  hub.db.admins = ["alice"];
  git(path("alice"), "remote", "set-url", "origin", real);
  const s = await ask("alice", "share_project", { people: ["jake99"] });
  assert.equal(s.team_copy, "team/game", JSON.stringify(s));
  hub.db.did("alice", "push");
  await agent("alice", []);
  // The owner saves, puts it in the real project by hand, and shares it with the team too.
  save("alice", "src/door.lua", "one\ntwo from alice\nthree\n", "door");
  git(path("alice"), "push", "-q", "origin", "HEAD:main");
  const a = await ask("alice", "share_work", { title: "Door" });
  assert.equal(a.added_to_main, true, JSON.stringify(a)); assert.equal(a.note, undefined, a.note);
  await ask("jake99", "get_latest");
  writeFileSync(path("jake99", "src/door.lua"), "one\ntwo from alice and jake\nthree\n");
  const j = await ask("jake99", "share_work", { title: "Door again" });
  assert.equal(j.shared, true, JSON.stringify(j));
  const wait = (await use("alice", 'return data.teamData("team/game")')).needs.find((x) => x.kind === "approve");
  const yes = await use("alice", "return guard.decide(" + JSON.stringify(path("alice")) + ',"team/game",' + JSON.stringify({ number: wait.number, sha: wait.state, yes: true }) + ")");
  assert.match(String(yes), /is in the project now/, JSON.stringify(yes));
  await agent("alice", []); await agent("alice", []);
  assert.equal(at(real, "show", "main:src/door.lua"), "one\ntwo from alice and jake\nthree");
});
