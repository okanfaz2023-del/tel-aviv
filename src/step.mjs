// Keeps an owner and their team in step, so nobody has to ask for the latest version.
// What the owner finishes in their real project goes to the team copy, and work the owner let in
// comes down into the owner's own folder. It uses no Claude or Codex, it only runs if the owner
// switched it on, and it never touches a file somebody is still changing.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { config, place, readJson, writeJson, newId } from "./util.mjs";
import * as gh from "./github.mjs";
import { git, changed, checkOutgoing, fetchFrom, fetchRef, inTheWay, mainFolder, newest, pushNew, realOf, repoUrl, working } from "./git.mjs";
import { secretText } from "./safety.mjs";
import { outside, putIn, rules } from "./guard.mjs";

// true, false, or undefined when the owner hasn't been asked yet.
export const inStep = (repo) => (realOf(repo) ? config().step?.[repo] : false);
export const setStep = (repo, on) => { const c = config(); writeJson(place("config.json"), { ...c, step: { ...c.step, [repo]: on } }); };

// What's waiting for someone, and why, for the window.
export const held = (repo) => readJson(place("step.json"), {})[repo] || {};
export function hold(repo, what, why) {
  const all = readJson(place("step.json"), {}), was = all[repo]?.[what];
  if (JSON.stringify(was) !== JSON.stringify(why)) writeJson(place("step.json"), { ...all, [repo]: { ...all[repo], [what]: why } });
}
// A moment without any saving, so nothing moves while a file is being written.
export const quiet = (last) => !last || Math.abs(Date.now() - new Date(last.at)) > (process.env.TEL_AVIV_TEST_API ? 1000 : 120000);

// Where the real project on GitHub is right now.
export const realNow = async (repo) => {
  const text = await git(config().projects[repo].folder, ["ls-remote", "--symref", repoUrl(realOf(repo)), "HEAD"]);
  return { branch: /^ref: refs\/heads\/(\S+)\s+HEAD/m.exec(text)?.[1], head: /^([0-9a-f]{40})\s+HEAD/m.exec(text)?.[1] };
};

const given = new Map();
// The owner's finished work, from their real project on GitHub into the team copy.
export async function giveLatest(root, repo, main, { branch, head }) {
  if (!head || given.get(repo) === head + main) return null;
  const r = await rules(repo);
  if (!r.mine || (await outside(repo, r)).length || readJson(place("safe.json"), {})[repo]?.state !== "safe") return null;
  // Everything the team has must be in the real project first. Then the real project is simply the newest version.
  if (main !== (await git(root, ["rev-parse", "-q", "--verify", "refs/tel-aviv/safe"], { ok: [0, 1] }))) return null;
  const now = await fetchFrom(root, repoUrl(realOf(repo)), "refs/heads/" + branch), tree = (c) => git(root, ["rev-parse", c + "^{tree}"]);
  const stop = (why) => (given.set(repo, head + main), hold(repo, "give", why), null);
  if ((await tree(now)) === (await tree(main))) return stop();
  const title = await git(root, ["log", "-1", "--no-merges", "--format=%s", now, "--not", main]), name = "Owner's latest version" + (title && !secretText(title) ? ": " + title.slice(0, 130) : "");
  const commit = await git(root, ["commit-tree", await tree(now), "-p", main, "-m", name]);
  const bad = await checkOutgoing(root, main, commit);
  if (bad.length) return stop({ why: "These files shouldn't go to GitHub: " + bad.slice(0, 3).join("; "), id: head });
  if (await git(root, ["grep", "-l", "filter=lfs", now, "--", ".gitattributes", "**/.gitattributes"], { ok: [0, 1] })) return stop({ why: "This project keeps big files in a separate place, so it has to be shared by your Claude or Codex", id: head });
  // A mistake like deleting everything shouldn't reach everyone by itself.
  const names = async (...a) => (await git(root, [...a, "-z"])).split("\0").filter(Boolean).length, all = await names("ls-tree", "-r", "--name-only", main), gone = await names("diff", "--name-only", "--no-renames", "--diff-filter=D", main, commit);
  if (gone >= Math.max(10, all / 4) || (all > 3 && gone >= all / 2)) return stop({ why: "It deletes " + gone + " files, so it wasn't sent without you", id: head });
  const to = "tel-aviv/" + (await gh.me()).toLowerCase() + "/" + newId(), files = await changed(root, main, commit);
  await pushNew(root, commit, to);
  const pull = await gh.addPull(repo, { title: name, body: "", head: to, base: await defaultOf(repo) });
  const done = await putIn(root, repo, pull.number, commit, await defaultOf(repo));
  if (!done.added) return stop({ why: "GitHub didn't let it in: " + (done.refused || "it's waiting"), id: head });
  hold(repo, "give");
  return { files, title: name };
}
const defaultOf = async (repo) => (await gh.repoInfo(repo)).default_branch;

// Work the owner let in, from their real project on GitHub into the folder they work in. Git itself
// refuses if that would touch a file with unsaved changes, and nothing is ever combined here.
export async function takeLatest(repo, { branch, head }) {
  const root = await mainFolder(repo);
  if (!root) return null;
  const here = await git(root, ["rev-parse", "HEAD"]), done = (x) => (hold(repo, "take", x), null);
  if (!head || here === head) return done();
  if ((await git(root, ["symbolic-ref", "-q", "--short", "HEAD"], { ok: [0, 1] })) !== branch) return null;
  const dir = await git(root, ["rev-parse", "--absolute-git-dir"]);
  if (["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply", "index.lock"].some((f) => existsSync(join(dir, f)))) return null;
  const mine = await working(root);
  if (!quiet(newest(root, mine))) return null;
  await git(root, ["fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", "origin", "+refs/heads/" + branch + ":refs/remotes/origin/" + branch]);
  const is = async (a, b) => !(await git(root, ["merge-base", "--is-ancestor", a, b], { ok: [0, 1], raw: true })).code;
  // Their own finished work isn't on GitHub yet. Sending it is up to them, and nothing is behind.
  if (await is(head, here)) return done();
  const files = await changed(root, here, head);
  if (!(await is(here, head))) return done({ files: files.slice(0, 50), both: true });
  const busy = files.filter((f) => mine.includes(f)), way = busy.length ? [] : await inTheWay(root, here, head);
  if (busy.length || way.length) return done({ files: [...busy, ...way].slice(0, 50) });
  await git(root, ["update-ref", "refs/tel-aviv/backup/" + Date.now(), here]);
  await git(root, ["merge", "--quiet", "--ff-only", "--no-overwrite-ignore", head]);
  done();
  return { files };
}
