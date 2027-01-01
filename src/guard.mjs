// Keeps the project safe: who may let work in, and how to put things back.
import { existsSync } from "node:fs";
import { need, wait, newId, place, folder, config, readJson, writeJson, saveProject, hide, Problem } from "./util.mjs";
import * as gh from "./github.mjs";
import { git, isSha, mainBranch, fetchRef, fetchFrom, combine, changed, pushNew, startOf, hub, project, repoUrl, repoName } from "./git.mjs";
import { label, pack, unpack, busy, overlap } from "./jobs.mjs";
import { inChange } from "./scripts.mjs";

// ---- The real project and the team copy
//
// GitHub lets everyone with access to a private project change all of it, unless the owner pays
// for branch protection. So friends are never given access to the real project. They get a
// separate team copy, and the owner's own computer carries approved work from it into the real
// one. Whatever happens to the team copy, nobody else has a way to reach the real project.

export async function shareProject(path, { people = [] }) {
  const { root, real } = await project(path), me = await gh.me({ login: true });
  let team = config().vault?.[real];
  if (!team) {
    const info = await gh.repoInfo(real);
    need(info.permissions?.admin, "Only the owner of " + real + " can share it.");
    need(info.private, real + " is public, so everyone can already see it. Make it private on GitHub first.");
    const others = (await gh.people(real)).filter((p) => p !== me);
    need(!others.length, others.join(" and ") + " can already change the real project directly, so it can't be protected yet. Remove them from " + real + " on GitHub first. They'll get the team copy instead.");
    const name = real.split("/")[1] + "-team", old = await gh.repoInfo(me + "/" + name, { missing: null });
    need(!old || (await isTeam(old.full_name)), "You already have a different GitHub project called " + name + ". Rename it first.");
    team = (old || (await gh.addRepo({ name, private: true, description: "Team copy of " + real + ". Made by Tel Aviv." }))).full_name.toLowerCase();
    const main = await fetchFrom(root, "origin", "refs/heads/" + info.default_branch);
    if (await git(root, ["grep", "-l", "filter=lfs", main, "--", ".gitattributes", "**/.gitattributes"], { ok: [0, 1] })) await git(root, ["lfs", "push", repoUrl(team), main]);
    await git(root, ["push", "--quiet", "--no-follow-tags", repoUrl(team), main + ":refs/heads/" + info.default_branch]);
    if (!(await isTeam(team))) await gh.addIssue(team, { title: "Tel Aviv: this is a team copy", body: "Friends work here. The real project is separate, and only its owner can change it.", labels: [label.team] });
    await git(root, ["update-ref", "refs/tel-aviv/safe", main]);
    const c = config();
    delete c.projects?.[real];
    writeJson(place("config.json"), { ...c, vault: { ...c.vault, [real]: team } });
    saveProject(team, root);
  }
  const invited = [];
  for (const p of people.map((x) => String(x).trim().replace(/^@/, "")).filter(Boolean)) {
    need(/^[\w-]{1,39}$/.test(p), '"' + p + "\" isn't a GitHub name.");
    await gh.invite(team, p);
    invited.push(p);
  }
  return {
    team_copy: team, invited, real_project: real + " is not shared with anyone",
    tell_the_user: "Give the user message_for_friends to send. Friends can see everything in the team copy, including its older versions.",
    message_for_friends: "1. Paste this into your Claude or Codex: Install Tel Aviv: clone https://github.com/okanfaz2023-del/tel-aviv into a temporary folder and run its install.ps1. If Git or Node is missing, ask me before installing it. Then tell me to restart you.\n2. Restart Claude and Codex.\n3. Tell your Claude or Codex: connect " + team + " to Tel Aviv",
  };
}
export async function isTeam(repo) {
  const admins = await gh.admins(repo);
  return (await gh.issues(repo, label.team)).some((i) => admins.includes(i.user.login));
}

// Carries approved work from the team copy into the real project. It only ever adds on top:
// nothing here can delete or rewrite what the real project already has. If anything about the
// team copy can't be accounted for, it stops and the real project stays as it is.
const checked = new Map();
export async function secure(root, repo) {
  const real = Object.entries(config().vault || {}).find(([, t]) => t === repo)?.[0];
  if (!real) return null;
  const note = (state, why = "") => {
    const all = readJson(place("safe.json"), {});
    writeJson(place("safe.json"), { ...all, [repo]: { state, why, at: new Date().toISOString() } });
    return state;
  };
  const r = await rules(repo), branch = (await gh.repoInfo(repo)).default_branch;
  if (!r.mine) return null;
  if ((await outside(repo, r)).length) return note("held");
  // The real project is only safe while nobody else has access to it.
  if (!(Date.now() - checked.get(real)?.at < 10 * 60000)) checked.set(real, { at: Date.now(), others: (await gh.people(real)).filter((p) => !r.owners.includes(p)) });
  const { others } = checked.get(real), good = others.length ? "open" : "safe", why = others.join(" and ");
  const main = await fetchRef(root, "refs/heads/" + branch), last = await git(root, ["rev-parse", "-q", "--verify", "refs/tel-aviv/safe"], { ok: [0, 1] });
  // GitHub's own record of who changed what has to end exactly here. If it's behind, wait.
  const rows = await gh.activity(repo, branch);
  if (main !== last && rows[0]?.after !== main) return note("held", "waiting for GitHub to confirm the latest change");
  if (main === last && readJson(place("safe.json"), {})[repo]?.state === good) return good;
  const url = repoUrl(real), to = "refs/heads/" + (await gh.repoInfo(real)).default_branch;
  await git(root, ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", url, "+" + to + ":refs/tel-aviv/real"]);
  const now = await git(root, ["rev-parse", "refs/tel-aviv/real"]);
  let next = main;
  if ((await git(root, ["merge-base", "--is-ancestor", now, main], { ok: [0, 1], raw: true })).code) {
    const both = await combine(root, now, main, (await startOf(root, now, main, last ? [last] : [])) || last || undefined);
    if (!both.tree) return note("held", "the real project has changes of its own in " + both.clashes.join(", "));
    next = both.tree === (await git(root, ["rev-parse", now + "^{tree}"])) ? now : await git(root, ["commit-tree", both.tree, "-p", now, "-p", main, "-m", "Approved work from the team"]);
  }
  if (next !== now) {
    if (await git(root, ["grep", "-l", "filter=lfs", next, "--", ".gitattributes", "**/.gitattributes"], { ok: [0, 1] })) await git(root, ["lfs", "push", url, next]);
    await git(root, ["push", "--quiet", "--no-follow-tags", url, next + ":" + to]);
  }
  // And one more copy on this computer, with every approved version in it.
  const copy = place("safe", real.replace("/", "__") + ".git");
  folder("safe");
  if (!existsSync(copy)) await git(folder("safe"), ["init", "--quiet", "--bare", copy]);
  await git(root, ["push", "--quiet", "--no-follow-tags", copy, next + ":refs/heads/approved-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")]);
  await git(root, ["update-ref", "refs/tel-aviv/safe", main]);
  return note(good, why);
}

// ---- Who may let work in

// Only the project's owner can let other people's work in, unless the owner chose "automatic".
// That choice counts only if the owner wrote it, nobody edited it, and there is exactly one.
// Anything odd falls back to needing the owner's OK.
export async function rules(repo) {
  const [admins, rows, me] = [await gh.admins(repo), await gh.issues(repo, label.settings), await gh.me()];
  const own = rows.filter((i) => admins.includes(i.user.login));
  let note = null;
  if (own.length === 1) {
    const i = await gh.issue(repo, own[0].number);
    if (!i.edited && admins.includes(i.author)) note = unpack("settings", i.body);
  }
  return { owners: admins, mine: admins.includes(me), automatic: note?.automatic === true, live: liveGame(note?.live), note };
}
const liveGame = (x) => (/^[1-9]\d{0,19}$/.test(x?.id) ? { id: String(x.id), name: String(x.name || "the shared game").replace(/[\u0000-\u001f"]/g, " ").slice(0, 80) } : null);
// Everyone building in one Roblox game at once, instead of in their own copies. Off unless the owner picks a game.
export async function setLive(repo, live) {
  const now = await rules(repo);
  need(now.mine, "Only the project's owner can change this.");
  need(!live || !(await outside(repo, now)).length, "Someone changed the team copy without your OK. Deal with that first.");
  await publish(repo, now.automatic, liveGame(live));
}
export async function setRules(repo, automatic) {
  const now = await rules(repo);
  need(now.mine, "Only the project's owner can change this.");
  const bad = await outside(repo, now);
  need(!automatic || !bad.length, "Someone changed the team copy without your OK. Deal with that first.");
  // What went in by itself until now was allowed, even if something else is still waiting.
  if (bad.length) for (const x of await gh.activity(repo, (await gh.repoInfo(repo)).default_branch)) if (now.automatic && !bad.some((b) => b.id === String(x.id))) hide(repo + "@" + x.id, "outside");
  await publish(repo, automatic, now.live);
}

// The owner's note to everyone's Tel Aviv: the rule, and which changes the owner already knows about.
// A friend can close or edit it, but then it doesn't count and everything needs the owner again.
async function publish(repo, automatic, live) {
  const data = { automatic, live: live || undefined, ...mine(repo) };
  for (const i of await gh.issues(repo, label.settings)) await gh.editIssue(repo, i.number, { state: "closed" });
  await gh.addIssue(repo, { title: "Tel Aviv: " + (automatic ? "finished work goes in by itself" : "work needs the owner's OK"), body: "Written by the project's owner. Changing or closing this goes back to needing the owner's OK." + pack("settings", data), labels: [label.settings] });
}
const mine = (repo) => ({
  since: readJson(place("guard.json"), {})[repo] ?? "",
  dealt: Object.entries(readJson(place("hidden.json"), {})).filter(([k, v]) => v === "outside" && k.startsWith(repo + "@")).map(([k]) => k.slice(repo.length + 1)).slice(-100),
});

// Once the owner has dealt with something, everyone else's Tel Aviv has to know, or they'd stay paused.
export async function settle(repo) {
  const r = await rules(repo);
  if (!r.mine) return;
  const ids = (list) => list.map((x) => x.id).join(), here = ids(await outside(repo, r));
  const rows = await gh.activity(repo, (await gh.repoInfo(repo)).default_branch);
  const old = r.note && rows.findIndex((x) => String(x.id) === r.note.since);
  if (ids(await judge(repo, r, rows, r.note)) !== here || (r.automatic && (old < 0 || old > 40))) await publish(repo, r.automatic, r.live);
}

// Puts a branch into the project. If others get in first it tries again, and only a real clash stops it.
// GitHub's own rules for the project are never worked around.
async function merge(root, repo, number, commit, branch) {
  let why = "";
  for (let i = 0; i < 6; i++) {
    try {
      await gh.mergePull(repo, number, commit);
      return "";
    } catch (e) {
      if (![405, 409].includes(e.status)) throw e;
      why = e.message;
    }
    const both = await combine(root, await fetchRef(root, "refs/heads/" + branch), commit);
    if (!both.tree) {
      await gh.comment(repo, number, "This clashes with newer work in the project." + pack("answer", { clash: true })).catch(() => {});
      await gh.closePull(repo, number).catch(() => {});
      throw new Problem("Newer work in the project changed the same lines, so this wasn't added. Nothing was lost. Whoever made it can use get_latest, then share again.");
    }
    await wait(process.env.TEL_AVIV_TEST_API ? 20 : 1500 * (i + 1));
  }
  return why;
}

// Deleting or rewriting a large part of the project always needs the owner, even on "automatic".
// So does anything with a red warning. Work from before this rule went in under the old one.
const newRule = Date.parse("2027-01-01T23:37:39Z"), loud = new Map();
async function risky(repo, before, after, at) {
  if (at && Date.parse(at) < newRule) return false;
  const key = repo + before + after;
  if (!loud.has(key))
    loud.set(key, await (async () => {
      const root = config().projects?.[repo]?.folder || places.get(repo);
      for (const c of [before, after]) await have(root, c);
      return !!(await inChange(root, before, after))?.loud;
    })().catch(() => true));
  return loud.get(key);
}
const sizes = new Map(), places = new Map();
async function big(repo, before, after) {
  const key = before + after;
  if (!sizes.has(key))
    sizes.set(key, await (async () => {
      const root = config().projects?.[repo]?.folder || places.get(repo);
      for (const c of [before, after]) await have(root, c);
      const touched = (await git(root, ["diff", "--name-only", "--no-renames", "--diff-filter=DM", "-z", before, after])).split("\0").filter(Boolean).length;
      const all = (await git(root, ["ls-tree", "-r", "--name-only", "-z", before])).split("\0").filter(Boolean).length;
      return touched >= Math.max(10, all / 4) || (all > 0 && touched >= all / 2);
    })().catch(() => true));
  return sizes.get(key);
}
async function have(root, commit) {
  need(isSha(commit) && !/^0+$/.test(commit), "That version can't be found.");
  if (await git(root, ["cat-file", "-e", commit + "^{commit}"]).then(() => false, () => true)) await git(root, ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", await hub(root), commit]);
}

// While a change nobody approved is sitting in the team copy, nothing moves: no work goes in,
// and it doesn't spread to anyone's folder.
export async function calm(repo, root) {
  if (root) places.set(repo, root);
  const r = await rules(repo);
  need(!(await outside(repo, r)).length, r.mine ? "Someone changed the team copy without your OK. Deal with that in the Tel Aviv window first. Nothing was changed here." : "The team copy was changed without the owner's OK, so everything is paused until they've looked at it. Your files weren't touched.");
  return r;
}

export async function putIn(root, repo, number, commit, branch, { fixing = false } = {}) {
  const r = fixing ? await rules(repo) : await calm(repo, root);
  const main = await fetchRef(root, "refs/heads/" + branch);
  if (!r.mine && (!r.automatic || (await big(repo, main, commit)) || (await risky(repo, await git(root, ["merge-base", main, commit]), commit)))) return { waiting: r.owners.join(" or ") };
  const refused = await merge(root, repo, number, commit, branch);
  return refused ? { refused } : { added: true };
}

// Scripts hidden in what someone wants to add, for the owner to read first.
export async function scriptsIn(root, repo, sha) {
  await have(root, sha);
  return inChange(root, await git(root, ["merge-base", await fetchRef(root, "refs/heads/" + (await mainBranch(root))), sha]), sha);
}

// The owner's answer, from a real click. It covers exactly the version that was shown.
export async function decide(root, repo, { number, sha, yes }) {
  need((await rules(repo)).mine, "Only the project's owner can decide this.");
  if (yes) await calm(repo, root);
  const p = await gh.pull(repo, number), branch = await mainBranch(root);
  need(p.state !== "closed" && !p.merged_at, "This was already dealt with.");
  need(p.base.ref === branch && p.head.ref.startsWith("tel-aviv/"), "This isn't something Tel Aviv can add.");
  need(isSha(sha) && p.head.sha === sha && (await fetchRef(root, "refs/heads/" + p.head.ref)) === sha, "It changed after you looked at it, so nothing was added. Look at it again.");
  if (!yes) {
    await gh.comment(repo, number, "Not added to the project." + pack("answer", { no: true }));
    await gh.closePull(repo, number);
    return "said no to " + p.title + ". the project wasn't changed";
  }
  const files = await changed(root, await git(root, ["merge-base", await fetchRef(root, "refs/heads/" + branch), sha]), sha);
  const refused = await merge(root, repo, number, sha, branch);
  need(!refused, "GitHub didn't allow it: " + refused);
  for (const r of await busy(repo)) if (r.kind === "claim" && r.who === p.user.login && overlap(files, r.areas, true).length) await gh.editIssue(repo, r.number, { state: "closed" }).catch(() => {});
  return p.title + " is in the project now";
}

// Changes that reached the project without the owner's OK, for example straight through GitHub.
// GitHub itself says who did it, so a made-up name on a commit doesn't help anyone.
export async function outside(repo, r) {
  const rows = await gh.activity(repo, (await gh.repoInfo(repo)).default_branch);
  if (!r.mine) return judge(repo, r, rows, r.note);
  const start = (id) => writeJson(place("guard.json"), { ...readJson(place("guard.json"), {}), [repo]: String(id) });
  if (readJson(place("guard.json"), {})[repo] === undefined) start(rows[0]?.id ?? "");
  const bad = await judge(repo, r, rows, mine(repo));
  if (!bad.length && rows.length) start(rows[0].id);
  return bad;
}
async function judge(repo, r, rows, known) {
  const at = rows.findIndex((x) => String(x.id) === known?.since), fresh = at < 0 ? rows : rows.slice(0, at), dealt = known?.dealt || [], bad = [];
  const owner = (x) => r.owners.includes(x.actor?.login), none = (c) => /^0+$/.test(c || "0");
  const add = (x, more) => dealt.includes(String(more?.id ?? x.id)) || bad.push({ id: String(x.id), who: x.actor?.login || "someone", at: x.timestamp, before: x.before, after: x.after, wiped: x.activity_type === "force_push", ...more });
  // Flooding the record with changes doesn't hide anything: then all of them are held together.
  if (at < 0 && rows.length >= 100) add(rows[0], { id: "many-" + rows[0].id, before: rows.at(-1).before, who: fresh.find((x) => !owner(x))?.actor?.login || "someone" });
  else
    for (const [i, x] of fresh.entries()) {
      if (owner(x) || none(x.after)) continue;
      // Deleted and made again counts as replacing the history.
      if (none(x.before)) add(x, { before: rows.slice(i + 1).find((y) => !none(y.before))?.before || "", wiped: true });
      else if (!(r.automatic && x.activity_type !== "force_push" && !(await big(repo, x.before, x.after)) && !(await risky(repo, x.before, x.after, x.timestamp)))) add(x);
    }
  return bad;
}

// Takes one change back out and keeps everything added since. It only ever adds a new version on top.
export async function putBack(root, repo, { before, after, name, body = "", fixing = false }) {
  const branch = await mainBranch(root), main = await fetchRef(root, "refs/heads/" + branch);
  for (const c of [before, after]) await have(root, c);
  const both = await combine(root, main, before, after);
  need(both.tree, "Later work changed the same lines, so it can't be taken out cleanly: " + both.clashes.join(", ") + ". Nothing was changed. Fix those files by hand, then share.");
  // After a wiped history this also ties the old one back in, so everyone's folder still fits.
  const lost = (await git(root, ["merge-base", "--is-ancestor", before, main], { ok: [0, 1], raw: true })).code;
  const commit = await git(root, ["commit-tree", both.tree, "-p", main, ...(lost ? ["-p", before] : []), "-m", name]), files = await changed(root, main, commit);
  need(files.length, "That's already been taken out.");
  const head = "tel-aviv/" + (await gh.me()).toLowerCase() + "/" + newId();
  await pushNew(root, commit, head);
  const pull = await gh.addPull(repo, { title: name, body, head, base: branch });
  return { files, ...(await putIn(root, repo, pull.number, commit, branch, { fixing })) };
}

// Keeps the last good version on the owner's computer, even if someone wipes the history on GitHub.
export async function keep(root, main) {
  const last = await git(root, ["rev-parse", "-q", "--verify", "refs/tel-aviv/main"], { ok: [0, 1] });
  if (last === main) return;
  if (last && (await git(root, ["merge-base", "--is-ancestor", last, main], { ok: [0, 1], raw: true })).code) await git(root, ["update-ref", "refs/tel-aviv/keep/" + last.slice(0, 12), last]);
  await git(root, ["update-ref", "refs/tel-aviv/main", main]);
}
