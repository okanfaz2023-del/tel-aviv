// Everyday project actions, so nobody has to type git commands or copy files.
import { existsSync, readdirSync, mkdirSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { homedir } from "node:os";
import { need, newId, saveProject, folder, readJson, writeJson, place, Problem, wait } from "./util.mjs";
import * as gh from "./github.mjs";
import { git, project, repoName, repoUrl, mainBranch, fetchRef, snapshot, checkOutgoing, pushNew, combine, moveFiles, changed, keepMine, remember, startOf, unfinished } from "./git.mjs";
import { busy, claim, release, look, overlap, called, readComputers, stateOf, states, unpack, label, setState, shareComputer } from "./jobs.mjs";
import { abilities } from "./tools.mjs";
import { putIn, putBack, calm, isTeam } from "./guard.mjs";
import { inChange } from "./scripts.mjs";

export async function connect({ folder: path, repo, name }) {
  let found = null;
  if (path) {
    need(isAbsolute(path), "Give the full path of the project folder.");
    found = await project(path).catch(() => null);
  }
  const wanted = repo ? (repoName(repo) || (/^[\w-]+\/[\w.-]+$/.test(repo) ? repo.toLowerCase() : null)) : found?.repo;
  need(wanted || !repo, "Say which GitHub project this is, like owner/name.");
  need(!found || found.repo === wanted, "That folder already belongs to a different project: " + found?.repo + ".");
  const login = await gh.me({ login: true });
  if (!wanted) {
    // A friend doesn't have to know the project's exact name. Their invitation says it.
    const waiting = (await gh.invitations()).filter((i) => !i.expired);
    need(waiting.length, "There's no invitation waiting for " + login + ". Ask the project's owner to tell their Claude or Codex: share this project with " + login + ".");
    throw new Problem("Invitations waiting: " + waiting.map((i) => i.repository.full_name + " from " + i.inviter?.login).join(", ") + ". Ask the user if they want to join, then call this again with that repo.");
  }
  let info = await gh.repoInfo(wanted, { missing: null });
  if (!info) {
    const mine = (await gh.invitations()).find((i) => !i.expired && i.repository.full_name.toLowerCase() === wanted);
    need(mine, login + " doesn't have access to " + wanted + ". Ask its owner to tell their Claude or Codex: share this project with " + login + ".");
    await gh.accept(mine.id);
    info = await gh.repoInfo(wanted);
  }
  need(info.permissions?.push, login + " can't change " + wanted + " yet. Ask its owner to add them on GitHub.");
  need(info.private, wanted + " is public, so jobs and unfinished work would be visible to everyone. Make it private on GitHub first.");
  // Never work straight in a project that several people can change. That's what the team copy is for.
  const people = await gh.people(wanted);
  need(people.length < 2 || (await isTeam(wanted)), (await gh.admins(wanted)).includes(login)
    ? "Other people can change " + wanted + " directly, so it isn't protected. Remove them from it on GitHub, then use share_project, which gives them a separate team copy."
    : "This is someone's real project, which Tel Aviv keeps to its owner. Ask them to tell their Claude or Codex: share this project with " + login + ".");
  let root = found?.root;
  if (!root) {
    root = path || join(homedir(), "Documents", wanted.split("/")[1]);
    need(!existsSync(root) || !readdirSync(root).length, root + " already has files in it and isn't linked to GitHub. Choose an empty or new folder.");
    mkdirSync(dirname(root), { recursive: true });
    await git(dirname(root), ["clone", "--quiet", repoUrl(wanted), root], { login: true });
  }
  saveProject(wanted, root);
  if (name) {
    const c = readJson(place("config.json"), {});
    writeJson(place("config.json"), { ...c, name: String(name).slice(0, 40) });
  }
  const have = await abilities();
  await shareComputer(wanted, have);
  return { project: wanted, folder: root, github_account: login, this_computer: have };
}

export async function overview(path) {
  const { repo, root } = await project(path);
  const me = await gh.me();
  const [team, computers, active] = [await gh.people(repo), await readComputers(repo), await busy(repo)];
  const sent = (await gh.issues(repo, label.job, "all")).slice(0, 30).map((i) => {
    const job = unpack("job", i.body), state = stateOf(i.labels);
    return job && { job: i.number, title: job.title, from: i.user.login, to: job.to, state, meaning: states[state] || state };
  }).filter(Boolean);
  return {
    project: repo, folder: root, you: me,
    team: team.map((login) => {
      const c = computers[login.toLowerCase()];
      return c ? { login, name: c.name || undefined, last_seen: c.seen, codex: c.codex, claude: c.claude, programs: c.apps } : { login, set_up: false };
    }),
    being_worked_on: active, recent_jobs: sent,
  };
}

// Puts some files from a saved version in their own folder, to look at without touching the project.
export async function preview(root, commit, names, dir) {
  if (names.length) await git(root, ["--work-tree=" + dir, "restore", "--source=" + commit, "--worktree", "--", ...names.map((r) => ":(literal,top)" + r)]);
  return dir;
}
export async function getResult(path, number) {
  const x = await look(path, number);
  const out = { job: number, title: x.job.title, state: x.state, meaning: states[x.state] || x.state, url: x.url };
  if (!x.result) return out;
  const { summary, missing, differences, problems, files, by, ai } = x.result;
  Object.assign(out, { done_by: by + "'s " + ai, summary, missing, differences, problems, files });
  if (x.result.commit) {
    need((await fetchRef(x.root, "refs/heads/tel-aviv/job-" + x.job.id + "/result")) === x.result.commit, "The result on GitHub changed after the job finished, so it wasn't opened.");
    // A separate copy to look at and listen to. The project isn't touched.
    const dir = folder("results", x.job.id);
    const present = await git(x.root, ["diff", "--name-only", "--no-renames", "--diff-filter=AM", "-z", x.job.commit, x.result.commit]);
    const rows = present.split("\0").filter(Boolean);
    out.preview_folder = await preview(x.root, x.result.commit, rows, dir);
    out.open = rows.slice(0, 50).map((r) => join(dir, r));
    const found = await inChange(x.root, x.job.commit, x.result.commit);
    if (found) out.look_first = "Tell the user, and read it yourself before using this: " + found.warn.replace(/\n/g, " ");
    out.changes = (await git(x.root, ["diff", "--stat=100", x.job.commit, x.result.commit])).slice(-4000);
  }
  return out;
}

// Stays open until one of these jobs is finished or needs something, so the AI that sent it carries on
// by itself. Nothing is asked of Claude or Codex meanwhile, and unchanged answers don't count on GitHub.
export async function waitForJob(path, numbers, { signal, tick = () => {}, limit = 11 * 3600000 } = {}) {
  const { repo } = await project(path), pause = process.env.TEL_AVIV_TEST_API ? 300 : 8000;
  const left = [...new Set(numbers)];
  need(left.length, "Say which jobs to wait for.");
  for (const end = Date.now() + limit; Date.now() < end && !signal?.aborted; await wait(pause)) {
    for (const n of left) {
      let i;
      try { i = await gh.call("GET", "/repos/" + repo + "/issues/" + n); } catch (e) {
        need(![401, 404, 410].includes(e.status), "GitHub can't find job " + n + " any more.");
        continue; // Offline for a moment. Keep waiting.
      }
      const state = stateOf(i.labels);
      need(state !== "unknown", n + " isn't a job.");
      if (["waiting", "running"].includes(state) && i.state !== "closed") continue;
      const others = left.filter((x) => x !== n);
      return { ...(await getResult(path, n)), still_waiting_for: others.length ? others : undefined, next: (state === "setup" ? "Tell the user what's missing there, then wait for this job again. It starts once that's fixed." : "Carry on now without being asked.") + (others.length ? " Then call wait_for_job for the rest." : "") };
    }
    tick();
  }
  return { still_waiting_for: left, next: "Call wait_for_job again." };
}

export async function useResult(path, number) {
  const x = await look(path, number);
  need(x.job.from === (await gh.me()), "Only " + x.job.from + ", who sent this job, can bring it in.");
  if (x.state === "ready" && !x.result?.commit) {
    await setState(x.repo, number, "ready", true);
    return { brought_in: [], note: "This job finished without changing any files, so there was nothing to bring in." };
  }
  need(x.result?.commit, "There's nothing to bring in. This job is " + (states[x.state] || x.state) + ".");
  need(x.state === "ready", "This job didn't finish properly, so its files weren't brought in. Look at get_result first.");
  need((await fetchRef(x.root, "refs/heads/tel-aviv/job-" + x.job.id + "/result")) === x.result.commit, "The result on GitHub changed after the job finished, so it wasn't used.");
  const base = await git(x.root, ["rev-parse", "HEAD"]);
  const now = await snapshot(x.root, { base, message: "Before bringing in Tel Aviv job " + x.job.id });
  const both = await combine(x.root, now.commit, x.result.commit, x.job.commit);
  need(both.tree, "You and the job changed the same lines, so nothing was replaced. Files that clash: " + both.clashes.join(", ") + ". The job's versions can be opened with get_result.");
  const files = await changed(x.root, now.tree, both.tree);
  await moveFiles(x.root, now.commit, both.tree);
  await setState(x.repo, number, "ready", true);
  return { brought_in: files };
}

// Starting a piece of work: take the part, then begin from the team's latest version.
export async function start(path, input) {
  const r = await claim(path, input);
  const latest = await getLatest(path).catch((e) => ({ note: "The latest version couldn't be brought in: " + e.message }));
  return { ...r, latest: latest.already_latest ? "already up to date" : latest };
}

export async function shareWork(path, { title, summary, add_to_main = true, leave_out = [] }) {
  const { root, repo } = await project(path);
  need(String(title || "").trim(), "Give the work a short title.");
  await calm(repo, root);
  const me = await gh.me();
  const branch = await mainBranch(root);
  const main = await fetchRef(root, "refs/heads/" + branch);
  const base = await git(root, ["rev-parse", "HEAD"]);
  const now = await snapshot(root, { base, leaveOut: leave_out, message: title });
  const both = await combine(root, main, now.commit, await startOf(root, base, main));
  need(both.tree, "Someone else changed the same lines, so nothing was shared. Files that clash: " + both.clashes.join(", ") + ". Use get_latest, which gives both versions so they can be combined, then share again.");
  const commit = await git(root, ["commit-tree", both.tree, "-p", main, "-m", title]);
  const files = await changed(root, main, commit);
  need(files.length, "There's nothing new to share.");
  const bad = await checkOutgoing(root, main, commit);
  need(!bad.length, "Not shared, because these files shouldn't go to GitHub: " + bad.join("; ") + ". Remove them or list them in leave_out.");
  const others = (await busy(repo)).filter((r) => r.who !== me && r.from !== me);
  const stepping = others.filter((r) => !r.quiet && overlap(files, r.areas, true).length), owned = stepping.filter((r) => !["unfinished", "newer"].includes(r.kind));
  need(!add_to_main || !owned.length, "Not added to the project. " + owned.map((r) => r.who + " is working on " + r.areas.map(called).join(", ")).join("; ") + ". Share it without adding it, or wait for them.");
  // Work shared earlier that is part of this one doesn't need to wait on its own any more.
  const tree = await git(root, ["rev-parse", commit + "^{tree}"]), inside = [];
  let pull = null, sha = commit;
  for (const p of await gh.recent(repo, "pulls", "state=open&sort=updated&direction=desc")) {
    if (p.merged_at || p.state === "closed" || p.user.login !== me || !p.head.ref.startsWith("tel-aviv/" + me.toLowerCase() + "/")) continue;
    const old = await fetchRef(root, "refs/heads/" + p.head.ref);
    if (!pull && (await git(root, ["rev-parse", old + "^{tree}"])) === tree) [pull, sha] = [p, old];
    else {
      const from = await git(root, ["rev-parse", "-q", "--verify", "refs/tel-aviv/sent/" + old], { ok: [0, 1] });
      if ((await combine(root, commit, old)).tree === tree || (from && (await combine(root, commit, old, from)).tree === tree)) inside.push(p);
    }
  }
  if (!pull) {
    const head = "tel-aviv/" + me.toLowerCase() + "/" + newId();
    await pushNew(root, commit, head);
    await remember(root, commit, base);
    pull = await gh.addPull(repo, { title: title + (inside.length ? " (with " + inside.map((p) => p.title).join(", ") + ")" : ""), body: summary || "", head, base: branch });
  }
  for (const p of inside) await gh.closePull(repo, p.number).catch(() => {});
  const out = { shared: true, added_to_main: false, url: pull.html_url, files, also_being_worked_on: stepping.map((r) => r.who + ": " + r.title) };
  if (!add_to_main) return out;
  const r = await putIn(root, repo, pull.number, sha, branch);
  if (r.waiting) return { ...out, note: "Shared on its own branch. It goes into the project once " + r.waiting + ", who owns it, clicks add it. Tell the user once, then carry on." };
  if (r.refused) return { ...out, note: "It's shared on its own branch, but GitHub didn't let it into the project: " + r.refused + " Tell the user." };
  out.added_to_main = true;
  // Finished parts are free for others straight away, and this folder moves on with the team.
  for (const r of await busy(repo)) if (r.kind === "claim" && r.who === me && overlap(files, r.areas, true).length) await release(path, r.number).catch(() => {});
  const latest = await getLatest(path).catch((e) => ({ note: e.message }));
  if (latest.note || latest.clash) out.note = "It was added, but this folder couldn't move to the latest version yet. " + (latest.note || latest.message);
  return out;
}

// Takes one piece of merged work back out, and leaves everything added since.
export async function undoWork(path, { title }) {
  const { root, repo } = await project(path);
  const key = String(title || "").trim().toLowerCase(), merged = (await gh.recent(repo, "pulls", "state=closed&sort=updated&direction=desc")).filter((p) => p.merged_at && p.merge_commit_sha).sort((a, b) => b.merged_at.localeCompare(a.merged_at));
  const names = () => merged.slice(0, 8).map((p) => p.title + " (" + p.user.login + ")").join(", ") || "nothing yet";
  const exact = merged.filter((p) => p.title.toLowerCase() === key), found = exact.length ? exact : merged.filter((p) => key && p.title.toLowerCase().includes(key));
  need(found.length, "Can't find that. Recently added: " + names() + ".");
  need(exact.length || found.length === 1, "That could be more than one: " + found.map((p) => p.title).join(", ") + ".");
  const p = found[0];
  await fetchRef(root, "refs/heads/" + (await mainBranch(root)));
  const r = await putBack(root, repo, { before: await git(root, ["rev-parse", p.merge_commit_sha + "^1"]), after: p.merge_commit_sha, name: "Undo " + p.title, body: "Takes out " + p.html_url }), files = r.files;
  if (!r.added) return { undone: false, note: r.waiting ? "The undo is ready, and goes in once " + r.waiting + " clicks add it." : "GitHub didn't allow it: " + r.refused };
  const latest = await getLatest(path).catch((e) => ({ note: e.message }));
  return { undone: p.title, by: p.user.login, files, note: latest.note || latest.message, clash: latest.clash ? latest : undefined };
}

// Giving up a part. Finished work that was never shared is easy to forget here, so it's named.
export async function finish(path, number) {
  const row = await release(path, number), { root, repo } = await project(path), me = await gh.me();
  const main = await fetchRef(root, "refs/heads/" + (await mainBranch(root)));
  let files = (await unfinished(root, main)).filter((f) => overlap([f], row.areas, true).length);
  for (const p of files.length ? await gh.recent(repo, "pulls", "state=open&sort=updated&direction=desc") : []) {
    if (p.merged_at || p.state === "closed" || p.user.login !== me || !p.head.ref.startsWith("tel-aviv/")) continue;
    const sent = await fetchRef(root, "refs/heads/" + p.head.ref), same = async (f) => (await git(root, ["hash-object", "--", f]).catch(() => "gone")) === (await git(root, ["rev-parse", "-q", "--verify", sent + ":" + f]).catch(() => "gone"));
    const left = [];
    for (const f of files) if (!(await same(f))) left.push(f);
    files = left;
  }
  return files.length ? { ...row, not_shared: files.slice(0, 50), next: "These are still only on this computer. If this work is finished and you've checked it works, call share_work now, without asking. If it isn't finished, tell the user that nobody else has it yet." } : row;
}

export async function getLatest(path, { combined = [], version } = {}) {
  const { root, repo } = await project(path);
  await calm(repo, root);
  const branch = await mainBranch(root);
  const here = await git(root, ["symbolic-ref", "--short", "HEAD"]).catch(() => "");
  need(here === branch, "This folder is on a separate branch (" + (here || "none") + "), so it was left alone.");
  need(!(await git(root, ["rev-parse", "-q", "--verify", "MERGE_HEAD"], { ok: [0, 1] })), "A merge is half finished in this folder, so it was left alone.");
  const main = await fetchRef(root, "refs/heads/" + branch);
  const head = await git(root, ["rev-parse", "HEAD"]);
  if (main === head) return { already_latest: true };
  const now = await snapshot(root, { base: head, message: "Before getting the latest version" });
  const from = await startOf(root, head, main);
  let both = await combine(root, now.commit, main, from);
  // The AI or the person put both versions together in their own file, so theirs is the one to keep.
  const done = version === main ? both.clashes.filter((f) => combined.includes(f)) : [];
  if (!both.tree && done.length === both.clashes.length) both = await combine(root, now.commit, await keepMine(root, main, now.commit, done), from);
  if (!both.tree) {
    const open = both.clashes.filter((f) => !done.includes(f)), dir = folder("results", "team-" + main.slice(0, 12)), there = [];
    for (const f of open) if (await git(root, ["ls-tree", "--name-only", main, "--", ":(literal,top)" + f])) there.push(f);
    await preview(root, main, there, dir);
    return {
      clash: true, version: main, message: "You and the team changed the same lines. Nothing was replaced or lost.",
      files: open.map((f) => ({ file: f, team_version: there.includes(f) ? join(dir, ...f.split("/")) : "the team deleted it" })),
      next: "Put the team's changes into the user's own copy of each file so both are kept, and check it works. If a file can't be combined, such as a model or picture, ask the user whose to keep. Then call get_latest again with these files in combined and this version.",
    };
  }
  const files = await changed(root, now.tree, both.tree);
  await moveFiles(root, now.commit, both.tree, main);
  return { updated: files };
}
