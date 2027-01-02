import { spawn } from "node:child_process";
import { rmSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, isAbsolute, basename, dirname } from "node:path";
import { stat } from "node:fs/promises";
import { Problem, need, newId, folder, config } from "./util.mjs";
import { secretName, secretText, maxFile } from "./safety.mjs";
import { inside, isBuild } from "./scripts.mjs";

export const isSha = (x) => /^[0-9a-f]{40}$/.test(x || "");
const person = {
  GIT_AUTHOR_NAME: "Tel Aviv",
  GIT_AUTHOR_EMAIL: "tel-aviv@users.noreply.github.com",
  GIT_COMMITTER_NAME: "Tel Aviv",
  GIT_COMMITTER_EMAIL: "tel-aviv@users.noreply.github.com",
};

// Runs git without a shell, so file names can never become commands.
export function git(cwd, args, { env = {}, input, ok = [0], raw = false, login = false } = {}) {
  return new Promise((resolve, reject) => {
    const clean = { ...process.env };
    for (const k of Object.keys(clean)) if (/^GIT_/i.test(k) && k !== "GIT_CONFIG_GLOBAL") delete clean[k];
    const child = spawn(
      "git",
      ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "core.quotePath=false", "-c", "core.longpaths=true", ...args],
      {
        cwd,
        windowsHide: true,
        env: { ...clean, ...person, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: login ? "auto" : "never", ...env },
      },
    );
    const out = [], err = [];
    child.stdout.on("data", (d) => out.push(d));
    child.stderr.on("data", (d) => err.push(d));
    child.on("error", () => reject(new Problem("Git isn't installed on this computer. Install Git for Windows, then try again.")));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
    child.on("close", (code) => {
      const text = Buffer.concat(out);
      if (raw === "bytes" && ok.includes(code)) return resolve(text);
      if (ok.includes(code)) return resolve(raw ? { code, text: text.toString("utf8") } : text.toString("utf8").trim());
      const e = new Problem("Git could not finish (" + args.find((a) => !a.startsWith("-")) + "): " + Buffer.concat(err).toString("utf8").trim().slice(-600));
      e.code = code;
      reject(e);
    });
  });
}
const list = (text) => text.split("\0").filter(Boolean);

export function repoName(url) {
  const m = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url || "");
  if (m) return m[1].toLowerCase();
  // Local test repositories only.
  if (url && url === process.env.TEL_AVIV_TEST_REAL) return "owner/real";
  const t = process.env.TEL_AVIV_TEST_REMOTE;
  if (t && url === t) return "team/game";
  return null;
}
export const repoUrl = (repo) => (repo === "owner/real" && process.env.TEL_AVIV_TEST_REAL) || process.env.TEL_AVIV_TEST_REMOTE || "https://github.com/" + repo + ".git";

// An owner's folder belongs to their real project, but the team only ever meets in a
// separate team copy. Everything Tel Aviv does goes to that copy. See guard.mjs.
const originOf = async (root) => repoName(await git(root, ["remote", "get-url", "origin"]).catch(() => ""));
export async function hub(root) {
  const team = config().vault?.[await originOf(root)];
  return team ? repoUrl(team) : "origin";
}

// Finds the project a folder belongs to.
export async function project(path) {
  need(path && isAbsolute(path), "Give the full path of the project folder.");
  let root;
  try {
    root = await git(path, ["rev-parse", "--show-toplevel"]);
  } catch (e) {
    throw /isn't installed/.test(e.message) ? e : new Problem("That folder isn't connected to a GitHub project yet. Use connect_project first.");
  }
  const real = await originOf(root), repo = config().vault?.[real] || real;
  need(repo, "This project isn't linked to GitHub. Use connect_project first.");
  return { root, repo, real };
}

export async function mainBranch(root) {
  const line = await git(root, ["ls-remote", "--symref", await hub(root), "HEAD"]);
  const m = /^ref: refs\/heads\/(\S+)\s+HEAD/m.exec(line);
  need(m, "The GitHub project is empty. Add a first file to it, then try again.");
  return m[1];
}
export async function fetchRef(root, ref) {
  return fetchFrom(root, await hub(root), ref);
}
// The window, the AIs and the person can all be asking GitHub at the same moment, in the same folder. Git keeps
// "what was just fetched" in one shared place, so each question here gets a place of its own instead.
export async function fetchFrom(root, from, ref) {
  const at = "refs/tel-aviv/asked/" + newId();
  try {
    await git(root, ["fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", from, "+" + ref + ":" + at]);
    return await git(root, ["rev-parse", at + "^{commit}"]);
  } finally { await git(root, ["update-ref", "-d", at]).catch(() => {}); }
}

// Saves the folder exactly as it is now, without touching the person's branch,
// staged files or working files.
export async function snapshot(root, { base, gitDir, extra = [], leaveOut = [], message }) {
  const index = join(folder("tmp"), "index-" + newId());
  const env = { GIT_INDEX_FILE: index, ...(gitDir ? { GIT_DIR: gitDir, GIT_WORK_TREE: root } : {}) };
  try {
    await git(root, ["read-tree", base], { env });
    await git(root, ["add", "-A", "--", "."], { env });
    const notes = [];
    for (const item of extra) {
      const size = await stat(item.path).catch(() => null);
      need(size?.isFile(), "Can't find this file: " + item.path);
      need(size.size <= maxFile, item.path + " is over 100 MB, which GitHub doesn't accept.");
      const blob = await git(root, ["hash-object", "-w", "--no-filters", "--", item.path], { env });
      await git(root, ["update-index", "--add", "--cacheinfo", "100644," + blob + "," + item.as], { env });
      notes.push(item.as);
    }
    for (const path of leaveOut) await git(root, ["reset", "-q", base, "--", path], { env }).catch(() => {});
    const tree = await git(root, ["write-tree"], { env });
    const commit = await git(root, ["commit-tree", tree, "-p", base, "-m", message], { env });
    return { commit, tree, extra: notes };
  } finally {
    rmSync(index, { force: true });
    rmSync(index + ".lock", { force: true });
  }
}

export const changed = async (root, from, to, env) =>
  list(await git(root, ["diff", "--name-only", "--no-renames", "-z", from, to], { env }));

// Files that differ from the team's version because of work on this computer.
// Only reads. It never locks or changes anything the person's own tools are using.
export async function unfinished(root, main) {
  if (await git(root, ["cat-file", "-e", main + "^{commit}"]).then(() => false, () => true))
    await git(root, ["fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", await hub(root), "refs/heads/" + (await mainBranch(root))]);
  const now = await git(root, ["--no-optional-locks", "status", "--porcelain", "--no-renames", "-uall", "-z"], { raw: true });
  const base = (await startOf(root, "HEAD", main)) || (await git(root, ["merge-base", "HEAD", main], { ok: [0, 1] }));
  const saved = base ? await changed(root, base, "HEAD") : [];
  const names = [...new Set([...list(now.text).map((x) => x.slice(3)), ...saved])].sort().slice(0, 200);
  if (!names.length) return names;
  // Something that is already the same in the project isn't unfinished any more.
  const theirs = new Map(list(await git(root, ["ls-tree", "-r", "-z", main, "--", ...names.map((n) => ":(literal,top)" + n)])).map((x) => [x.slice(x.indexOf("\t") + 1), x.split(/[ \t]/)[2]]));
  const here = names.filter((n) => !/\n/.test(n) && lstatSync(join(root, n), { throwIfNoEntry: false })?.isFile());
  const hashes = here.length ? (await git(root, ["hash-object", "--stdin-paths"], { input: here.join("\n") + "\n" })).split("\n") : [];
  const mine = new Map(here.map((n, i) => [n, hashes[i]]));
  return names.filter((n) => mine.get(n) !== theirs.get(n));
}

// The file touched last, so a person's line can say what they're on.
export const newest = (root, files) =>
  files.map((f) => ({ file: f, at: lstatSync(join(root, f), { throwIfNoEntry: false })?.mtimeMs || 0 })).filter((x) => x.at).sort((a, b) => b.at - a.at).map((x) => ({ file: x.file, at: new Date(x.at).toISOString() }))[0];

// An owner often works in the folder of their real project, while the team copy is a folder next to it.
// This finds what they're changing there, so the team sees them working like everyone else. It only
// reads. The team gets the names of the files and the titles of finished work, never what's in them.
export const realOf = (repo) => Object.entries(config().vault || {}).find(([, t]) => t === repo)?.[0];
export async function mainFolder(repo) {
  const real = realOf(repo), team = config().projects?.[repo]?.folder;
  if (!real || !team || (await originOf(team)) === real) return null;
  const near = dirname(team), seen = [];
  for (const d of readdirSync(near, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    try {
      const url = /\[remote "origin"\][^[]*?\burl *= *([^\r\n]+)/.exec(readFileSync(join(near, d.name, ".git", "config"), "utf8"))?.[1].trim();
      if (repoName(url?.replaceAll("\\\\", "\\")) === real) seen.push({ root: join(near, d.name), at: lstatSync(join(near, d.name, ".git", "index")).mtimeMs });
    } catch {}
  }
  return seen.sort((a, b) => b.at - a.at)[0]?.root || null;
}
export const working = async (root) => list((await git(root, ["--no-optional-locks", "status", "--porcelain", "--no-renames", "-uall", "-z"], { raw: true })).text).map((x) => x.slice(3)).sort();
export async function ownWork(repo, main) {
  const root = await mainFolder(repo), team = config().projects?.[repo]?.folder;
  if (!root) return null;
  const files = (await working(root)).slice(0, 200);
  // Finished work goes straight into the real project, so it's listed by its title. Only their own.
  const who = await git(root, ["config", "user.email"]).catch(() => "");
  const log = who ? await git(root, ["log", "HEAD", "--no-merges", "--since=24.hours", "-n", "10", "--fixed-strings", "--author=<" + who + ">", "--format=%cI %s"]).catch(() => "") : "";
  const done = log.split("\n").filter(Boolean).map((l) => ({ at: new Date(l.slice(0, l.indexOf(" "))).toISOString(), title: l.slice(l.indexOf(" ") + 1, 200) })).filter((d) => !secretText(d.title));
  return { files, last: newest(root, files), done, ahead: (await newer(root, team, main)).filter((f) => !files.includes(f)) };
}
// Files the owner finished in the real project while the team copy still has an older version. Someone
// changing one of those is heading for a clash, even though the owner's own work is done. Only files
// the team already has are named, so nothing that's only in the real project is given away.
async function newer(root, team, main) {
  const files = async (at, ref) => new Map(list(await git(at, ["ls-tree", "-r", "-z", ref])).map((x) => [x.slice(x.indexOf("\t") + 1), x.split(/[ \t]/)[2]]));
  const [here, theirs] = await Promise.all([files(root, "HEAD"), files(team, main)]);
  const other = [...here].filter(([f, id]) => theirs.has(f) && theirs.get(f) !== id).map(([f]) => f).slice(0, 200);
  if (!other.length) return [];
  // A version the team had before means the owner's folder is the one that's behind.
  const old = await git(team, ["log", main, "--format=", "--raw", "--no-abbrev", "--no-renames", "-m", "--", ...other.map((f) => ":(literal,top)" + f)]);
  return other.filter((f) => !old.includes(here.get(f)));
}

// The team's version, except that some files are taken from the person's version.
export async function keepMine(root, main, mine, names) {
  const env = { GIT_INDEX_FILE: join(folder("tmp"), "index-" + newId()) };
  try {
    await git(root, ["read-tree", main], { env });
    for (const name of names) {
      const row = /^(\d+) \w+ ([0-9a-f]{40})/.exec(await git(root, ["ls-tree", "-z", mine, "--", ":(literal,top)" + name]));
      if (row) await git(root, ["update-index", "--add", "--cacheinfo", row[1] + "," + row[2] + "," + name], { env });
      else await git(root, ["update-index", "--force-remove", "--", name], { env });
    }
    return await git(root, ["commit-tree", await git(root, ["write-tree"], { env }), "-p", main, "-m", "Combined by hand"]);
  } finally {
    rmSync(env.GIT_INDEX_FILE, { force: true });
  }
}

// Shared work goes out as one fresh version, without the saves made along the way, because
// something deleted since (a key, say) would still be readable in them. This computer remembers
// where it left off, so the same work coming back later isn't mistaken for somebody else's.
export const remember = (root, sent, head) => git(root, ["update-ref", "refs/tel-aviv/sent/" + sent, head]);
// The version to compare from, when shared work has reached main but this folder hasn't moved on yet.
export async function startOf(root, mine, main, known = []) {
  const sent = new Map((await git(root, ["for-each-ref", "--format=%(refname:lstrip=3) %(objectname)", "refs/tel-aviv/sent/"])).split("\n").filter(Boolean).map((x) => x.split(" ")));
  if (!sent.size) return;
  for (const c of (await git(root, ["rev-list", main, "--not", mine, ...known])).split("\n")) {
    const head = sent.get(c), inside = async (v) => !(await git(root, ["merge-base", "--is-ancestor", head, v], { ok: [0, 1], raw: true })).code;
    if (head && (await inside(mine))) return (await inside(main)) ? undefined : head;
  }
}

// Builds are packed, so a key in one of their scripts can't be seen without unpacking it.
const keyInside = (data) => { const text = []; try { inside(data, text); } catch {} return secretText(data.toString("utf8")) || text.some(secretText); };
// Checks everything that would newly appear on GitHub.
export async function checkOutgoing(root, from, to, env) {
  const bad = [];
  for (const row of list(await git(root, ["diff", "--raw", "--no-abbrev", "--no-renames", "--diff-filter=AM", "-z", from, to], { env })).reduce(
    (rows, x, i, all) => (i % 2 ? [...rows, [all[i - 1], x]] : rows), [])) {
    const [meta, path] = row;
    const [, mode, , blob] = meta.split(" ");
    if (mode === "160000") {
      bad.push(path + " (a project inside the project, which can't be sent)");
      continue;
    }
    if (secretName(path)) {
      bad.push(path + " (looks like a file that holds passwords or keys)");
      continue;
    }
    const size = Number(await git(root, ["cat-file", "-s", blob], { env }));
    if (size > maxFile) bad.push(path + " (over 100 MB, which GitHub doesn't accept)");
    else if (isBuild(path) ? keyInside(await git(root, ["cat-file", "blob", blob], { env, raw: "bytes" })) : size < 5_000_000 && secretText((await git(root, ["cat-file", "blob", blob], { env, raw: true })).text))
      bad.push(path + " (contains what looks like a real key or token)");
  }
  return bad;
}

// Only ever creates a new branch. It can't overwrite one that exists.
export async function pushNew(root, commit, branch, env) {
  const ref = "refs/heads/" + branch;
  need(isSha(commit) && /^tel-aviv\/[\w./-]+$/.test(branch) && !branch.includes(".."), "Invalid branch.");
  const lfs = await git(root, ["grep", "-l", "filter=lfs", commit, "--", ".gitattributes", "**/.gitattributes"], { env, ok: [0, 1] });
  if (lfs) await git(root, ["lfs", "push", await hub(root), commit], { env });
  await git(root, ["push", "--quiet", "--porcelain", "--no-follow-tags", "--force-with-lease=" + ref + ":", await hub(root), commit + ":" + ref], { env });
}

// Combines two versions without touching any files. Returns the clashing files if it can't.
export async function combine(root, ours, theirs, base) {
  const r = await git(root, ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", ...(base ? ["--merge-base=" + base] : []), ours, theirs], { ok: [0, 1], raw: true });
  const [tree, ...files] = list(r.text);
  return r.code === 0 ? { tree, clashes: [] } : { tree: null, clashes: [...new Set(files)] };
}

// A file only this person has, like one the project ignores, isn't in any saved version. It's never written over.
export async function inTheWay(root, from, to) {
  const there = list(await git(root, ["diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", from, to])).filter((f) => lstatSync(join(root, f), { throwIfNoEntry: false })?.isDirectory() === false), own = [];
  for (const f of there) if ((await git(root, ["hash-object", "--", f]).catch(() => "")) !== (await git(root, ["rev-parse", to + ":" + f]).catch(() => "-"))) own.push(f);
  return own;
}
// Moves the working files from one saved version to another. Git refuses, and
// nothing changes, if a file was edited after the save.
export async function moveFiles(root, from, to, head) {
  const before = await git(root, ["rev-parse", "HEAD"]);
  const own = await inTheWay(root, from, to);
  need(!own.length, "Nothing was changed, because this would replace something that's only on this computer: " + own.slice(0, 5).join(", ") + (own.length > 5 ? " and " + (own.length - 5) + " more" : "") + ". Rename or move it first, then try again.");
  await git(root, ["update-ref", "refs/tel-aviv/backup/" + Date.now(), from]);
  try {
    await git(root, ["read-tree", from]);
    await git(root, ["update-index", "-q", "--refresh"], { ok: [0, 1] });
    await git(root, ["read-tree", "-m", "-u", from, to]);
  } catch (e) {
    await git(root, ["read-tree", before]);
    await git(root, ["update-index", "-q", "--refresh"], { ok: [0, 1] });
    throw new Problem("A file changed while this was running, or is open in another program. Nothing was replaced. Close it and try again. " + e.message);
  }
  if (head) await git(root, ["update-ref", "HEAD", head, before]);
  await git(root, ["read-tree", head || before]);
  await git(root, ["update-index", "-q", "--refresh"], { ok: [0, 1] });
}
export const safeName = (path) => basename(path).replace(/[^\w. ()-]/g, "_").slice(0, 120) || "file";
