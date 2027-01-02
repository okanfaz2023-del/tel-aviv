import { Problem, need, newId, sha256, config, place } from "./util.mjs";
import * as gh from "./github.mjs";
import { project, snapshot, checkOutgoing, pushNew, mainBranch, fetchRef, safeName, git, isSha } from "./git.mjs";
import { secretText, secretName } from "./safety.mjs";
import { missing, title as aiTitle } from "./tools.mjs";
import { relative, isAbsolute, join, resolve } from "node:path";

export const label = { job: "tel-aviv-job", claim: "tel-aviv-claim", computer: "tel-aviv-computer", settings: "tel-aviv-settings", team: "tel-aviv-team", state: "tel-aviv:" };
export const states = {
  waiting: "waiting for them to tap Run",
  setup: "waiting, because something is missing on their computer",
  running: "running",
  ready: "finished",
  blocked: "stopped, because something was missing",
  failed: "failed",
  declined: "declined",
  cancelled: "cancelled",
};
export const stateOf = (labels) => labels.map((l) => l.name || l).find((l) => l.startsWith(label.state))?.slice(label.state.length) || "unknown";

// Data travels inside GitHub text, next to a version people can read.
export const pack = (kind, data) => "\n\n<!-- tel-aviv-" + kind + ":" + Buffer.from(JSON.stringify(data)).toString("base64") + " -->";
export function unpack(kind, text) {
  const all = [...String(text || "").matchAll(new RegExp("<!-- tel-aviv-" + kind + ":([A-Za-z0-9+/=]+) -->", "g"))];
  if (all.length !== 1) return null;
  try {
    return JSON.parse(Buffer.from(all[0][1], "base64").toString("utf8"));
  } catch {
    return null;
  }
}
const bullets = (head, rows) => (rows?.length ? "\n\n**" + head + "**\n" + rows.map((x) => "- " + x).join("\n") : "");
const safe = (x) => String(x).replaceAll("<!--", "<! --");

export function describe(job) {
  return (
    safe(job.instructions) +
    bullets("Finished when", job.done_when && [safe(job.done_when)]) +
    bullets("Decisions and background", job.background.map(safe)) +
    bullets("Already tried", job.tried.map(safe)) +
    bullets("Parts of the project this covers", job.areas.map(safe)) +
    bullets("Don't touch", job.avoid.map(safe)) +
    bullets("Files sent with it", job.files.map(safe)) +
    bullets("Tools it will use", [...job.tools, ...job.apps].map(safe)) +
    bullets("Different from doing it in the original chat", job.differences.map(safe))
  );
}
export const jobBody = (job) => "**" + safe(job.title) + "**\n\n" + safe(job.summary) + "\n\n" + describe(job) + pack("job", job);
export const fingerprint = (job) => sha256(JSON.stringify(job));

const text = (x, name, max, required) => {
  const value = typeof x === "string" ? x.trim() : "";
  need(!required || value, "The job needs " + name + ".");
  need(value.length <= max, name + " is too long (" + max + " characters at most).");
  return value;
};
const texts = (x, name, max = 30) => {
  need(x === undefined || Array.isArray(x), name + " must be a list.");
  need((x || []).length <= max, "Too many items in " + name + ".");
  return (x || []).map((v) => text(v, name, 1000, true));
};

// Reads a job from GitHub and refuses anything that isn't exactly what was sent.
export function readJob(issue) {
  const job = unpack("job", issue.body);
  const ok =
    job && job.v === 1 && /^[0-9a-f]{10}$/.test(job.id) && isSha(job.commit) && ["codex", "claude", "either"].includes(job.ai) &&
    typeof job.title === "string" && typeof job.instructions === "string" && typeof job.to === "string" &&
    ["background", "tried", "areas", "avoid", "files", "tools", "apps", "differences"].every((k) => Array.isArray(job[k]) && job[k].every((v) => typeof v === "string"));
  need(ok, "This job can't be read. Ask the sender to send it again.");
  need(String(issue.body).replace(/\r\n/g, "\n") === jobBody(job).replace(/\r\n/g, "\n"), "This job was changed after it was sent. Ask the sender to send it again.");
  need(job.from.toLowerCase() === (issue.author || issue.user?.login || "").toLowerCase(), "This job's sender doesn't match the GitHub account that sent it.");
  return job;
}

// "Jake" can be a GitHub name, a nickname, or the start of either.
export async function findPerson(repo, name) {
  const [logins, computers] = [await gh.people(repo), await readComputers(repo)];
  const key = String(name || "").trim().replace(/^@/, "").toLowerCase();
  need(key, "Say who the job is for.");
  const rows = logins.map((login) => ({ login, nick: computers[login.toLowerCase()]?.name || "" }));
  const hit = (test) => rows.filter((r) => test(r.login.toLowerCase()) || (r.nick && test(r.nick.toLowerCase())));
  const exact = hit((x) => x === key);
  const found = exact.length ? exact : hit((x) => x.startsWith(key));
  const all = rows.map((r) => (r.nick ? r.nick + " (" + r.login + ")" : r.login)).join(", ");
  need(found.length, '"' + name + '" isn\'t on this project. People who are: ' + all + ".");
  need(found.length === 1, '"' + name + '" could be more than one person. Choose one: ' + all + ".");
  return { ...found[0], computer: computers[found[0].login.toLowerCase()] };
}

// Each computer shares what it can do, so a sender hears about a gap before sending.
export async function readComputers(repo) {
  const all = {};
  for (const i of await gh.issues(repo, label.computer)) {
    const data = unpack("computer", i.body);
    const who = i.user.login.toLowerCase();
    if (data && (!all[who] || all[who].seen < data.seen)) all[who] = { ...data, login: i.user.login, number: i.number };
  }
  return all;
}
export async function shareComputer(repo, have, changing, last, done, ahead) {
  const login = await gh.me(), mine = (await readComputers(repo))[login.toLowerCase()];
  const data = { name: config().name || "", seen: new Date().toISOString(), ...have, changing: changing || mine?.changing || [], last: changing ? last || undefined : mine?.last, done: done?.length ? done : changing ? undefined : mine?.done, ahead: ahead?.length ? ahead : changing ? undefined : mine?.ahead };
  const line = (ai) => "- " + aiTitle[ai] + ": " + (have[ai].ready ? "ready" : have[ai].problem) + (have[ai].tools.length ? " Connected tools: " + have[ai].tools.join(", ") : "");
  const body = "What " + (data.name || login) + "'s computer can do. Tel Aviv keeps this up to date.\n\n" + line("codex") + "\n" + line("claude") + "\n- Programs: " + (have.apps.join(", ") || "none found") + bullets("Unfinished changes here", data.changing.map(safe)) + pack("computer", data);
  if (mine) await gh.editIssue(repo, mine.number, { body });
  else await gh.addIssue(repo, { title: "Tel Aviv: " + login + "'s computer", body, labels: [label.computer] });
}

const slash = (x) => x.replaceAll("\\", "/");
// AIs write a part of the project in many ways: src, ./src/, src/*.lua, **/*.lua, or . for all of it.
// A real file name is taken as it is. In anything else, {a,b} and [ab] count as "could be anything".
function parts(x, real) {
  const out = [];
  let t = slash(String(x)).slice(0, 1000).trim().toLowerCase();
  if (!real) t = t.replace(/\{[^{}]*\}|\[[^[\]]*\]/g, "*");
  for (const s of t.split("/")) if (s === "..") out.pop(); else if (s && s !== ".") out.push(/^\*{2,}$/.test(s) ? "**" : s);
  // *.lua without a folder means every one of them, wherever it is.
  return !real && out.length === 1 && /[*?]/.test(out[0]) ? ["**", ...out] : out;
}
// Whether two patterns could mean the same thing. "any" is the piece that stands for any number of others.
function fits(p, q, any, same, end) {
  let next = [];
  for (let i = p.length; i >= 0; i--) {
    const row = [];
    for (let j = q.length; j >= 0; j--)
      row[j] = i === p.length || j === q.length ? end(p.slice(i), q.slice(j)) : p[i] === any || q[j] === any ? next[j] || row[j + 1] : same(p[i], q[j]) && next[j + 1];
    next = row;
  }
  return next[0];
}
const sameName = (p, q) => p === q || fits(p, q, "*", (a, b) => a === b || a === "?" || b === "?", (a, b) => /^\**$/.test(a + b));
const ending = (x) => /\.(?!v?\d+$)[a-z0-9]{1,8}$/.exec(x?.at(-1) || "")?.[0];
function meet(x, y, real) {
  const p = parts(x, real), q = parts(y), kinds = [ending(p), ending(q)];
  // What's left over is something inside the other one. A real file has nothing inside it,
  // and a .md file is never one of the .lua files.
  const inside = (rest) => !rest.length || rest.every((s) => s === "**") || (!real && !(rest[0] === "**" && kinds[0] && kinds[1] && kinds[0] !== kinds[1]));
  return fits(p, q, "**", sameName, (a, b) => (b.length ? inside(b) : !a.length || real || inside(a)));
}
// Which of these are also covered by the others. "real" means the first ones are files that exist.
// Something built in Studio is the same thing with or without the ending its file gets.
const built = (x) => slash(String(x)).replace(/^((?:\.\/)*studio\/.*)\.rbxm$/i, "$1");
export const overlap = (a, b, real) => a.filter((x) => b.some((y) => meet(x, y, real) || meet(built(x), built(y), real)));
export const called = (x) => (parts(x).every((s) => /^\*+$/.test(s)) ? "the whole project" : x);
// A full path only makes sense on this computer, so the rest of the team gets it from the project folder.
const within = (root, areas) => areas.map((x) => {
  if (!isAbsolute(x) || /^[\\/](?![\\/])/.test(x)) return x;
  const r = slash(relative(root, x));
  need(!r.startsWith("..") && !isAbsolute(r), x + " isn't in this project.");
  return r || ".";
});

// Everything somebody is working on right now.
export async function busy(repo) {
  const [claims, jobs, computers] = await Promise.all([gh.issues(repo, label.claim), gh.issues(repo, label.job), readComputers(repo)]);
  const days = (at) => (Date.now() - new Date(at || 0)) / 86400000;
  const rows = claims.map((i) => ({ kind: "claim", number: i.number, who: i.user.login, since: i.created_at, ...unpack("claim", i.body) })).filter((c) => Array.isArray(c.areas));
  // Someone who started a part and then vanished doesn't block it forever.
  for (const r of rows) r.quiet = Math.min(days(r.since), days(computers[r.who.toLowerCase()]?.seen)) > 2;
  // What people are really changing, noticed by their Team window even if nobody said so.
  for (const c of Object.values(computers)) {
    if (c.changing?.length && days(c.seen) < 7) rows.push({ kind: "unfinished", who: c.login, name: c.name, title: "unfinished changes", areas: c.changing, since: c.seen });
    if (c.ahead?.length) rows.push({ kind: "newer", who: c.login, name: c.name, title: "finished, but not in the team copy yet", areas: c.ahead, since: c.seen });
  }
  for (const i of jobs) {
    const job = unpack("job", i.body);
    if (job && ["waiting", "setup", "running"].includes(stateOf(i.labels)))
      rows.push({ kind: "job", number: i.number, who: job.to, from: i.user.login, title: job.title, areas: job.areas, ai: job.ai, since: i.updated_at, state: stateOf(i.labels) });
  }
  return rows;
}
const clash = (rows, areas, mine) => rows.filter((r) => !["unfinished", "newer"].includes(r.kind) && !r.quiet && !mine(r) && overlap(areas, r.areas).length);
// Files inside these parts that someone else is halfway through changing.
function halfway(rows, areas, mine) {
  const found = rows.filter((r) => r.kind === "unfinished" && !mine(r)).map((r) => ({ who: r.name || r.who, files: overlap(r.areas, areas, true) })).filter((r) => r.files.length);
  const whole = found.flatMap((r) => r.files.filter((f) => areas.some((a) => parts(a, true).join("/") === parts(f, true).join("/"))).map((f) => r.who + " is changing " + f));
  need(!whole.length, whole.join("; ") + " right now. Wait until they've shared it, or ask them.");
  return found;
}
const clashText = (rows) => rows.map((r) => r.who + " has " + r.areas.map(called).join(", ") + ' ("' + r.title + '")').join("; ");

export async function claim(path, { title, areas }) {
  const { root, repo } = await project(path);
  const who = await gh.me();
  const data = { title: text(title, "a title", 150, true), areas: within(root, texts(areas, "areas")) };
  need(data.areas.length, "Say which folders or files this covers.");
  const mine = (r) => r.who === who || r.from === who;
  const rows = await busy(repo), taken = clash(rows, data.areas, mine);
  need(!taken.length, "Someone is already on that. " + clashText(taken) + ". Nothing was claimed.");
  const careful = halfway(rows, data.areas, mine), ahead = rows.filter((r) => r.kind === "newer" && !mine(r)).map((r) => ({ who: r.name || r.who, files: overlap(r.areas, data.areas, true) })).filter((r) => r.files.length), old = rows.filter((r) => r.quiet && !mine(r) && overlap(data.areas, r.areas).length);
  const i = await gh.addIssue(repo, {
    title: "[Working on] " + data.title, labels: [label.claim], assignees: [who],
    body: who + " is working on this." + bullets("Parts of the project", data.areas.map(safe)) + pack("claim", data),
  });
  // If two people claim at the same moment, the one GitHub numbered first keeps it.
  const earlier = clash((await busy(repo)).filter((r) => r.number < i.number), data.areas, mine);
  if (earlier.length) {
    await gh.editIssue(repo, i.number, { state: "closed" });
    throw new Problem("Someone claimed that a moment before you. " + clashText(earlier) + ". Nothing was claimed.");
  }
  return {
    number: i.number, ...data,
    leave_alone: careful.length ? careful : undefined,
    newer_elsewhere: ahead.length ? { files: ahead, tell_the_user: "They already finished a newer version of these, and it isn't in the team copy yet. Ask them to share it before changing these files." } : undefined,
    note: old.length ? clashText(old) + ", but hasn't been around for over two days, so it was not treated as taken. Mention this to the user." : undefined,
  };
}
export async function release(path, number) {
  const { repo } = await project(path);
  const row = (await busy(repo)).find((r) => r.kind === "claim" && r.number === number);
  need(row, "That claim doesn't exist or is already finished.");
  need(row.who === (await gh.me()), "That claim belongs to " + row.who + ".");
  await gh.editIssue(repo, number, { state: "closed" });
  return row;
}

export async function setState(repo, number, state, close = false) {
  await gh.editIssue(repo, number, { labels: [label.job, label.state + state], ...(close ? { state: "closed", state_reason: state === "ready" ? "completed" : "not_planned" } : {}) });
}

export async function send(path, input) {
  const { root, repo } = await project(path);
  need(!resolve(path).toLowerCase().startsWith(resolve(place("jobs")).toLowerCase()), "A job can't send more jobs. Put it in the result and let the sender decide.");
  const from = await gh.me();
  const ai = input.ai || "either";
  need(["codex", "claude", "either"].includes(ai), "Choose codex, claude or either.");
  const draft = {
    title: text(input.title, "a title", 150, true),
    summary: text(input.summary, "a short summary", 400, true),
    instructions: text(input.instructions, "instructions", 20000, true),
    done_when: text(input.done_when, "what finished looks like", 2000, true),
    background: texts(input.background, "background"), tried: texts(input.tried, "tried"),
    areas: within(root, texts(input.areas, "areas")), avoid: texts(input.avoid, "avoid"),
    tools: texts(input.tools, "tools"), apps: texts(input.apps, "apps"), differences: texts(input.differences, "differences"),
  };
  need(draft.areas.length, "Say which folders or files the job covers, so nobody else works on them.");
  need(!secretText(JSON.stringify(draft)), "The job text contains what looks like a real key or token. Take it out, then send it again.");
  const to = await findPerson(repo, input.to);
  const who = to.nick || to.login;

  // Say what is missing now, instead of letting the job work around it later.
  need(to.computer, who + " hasn't set up Tel Aviv on this project yet, so the job wasn't sent. Ask them to install it.");
  const sides = ai === "either" ? ["codex", "claude"] : [ai];
  const gaps = sides.map((s) => ({ ai: s, gaps: missing(draft, s, to.computer) }));
  if (gaps.every((g) => g.gaps.length))
    return { sent: false, reason: "missing", message: "Not sent. " + who + "'s computer is missing something this job needs.", missing: gaps.map((g) => ({ app: aiTitle[g.ai], needs: g.gaps.map((x) => x.what + ": " + x.fix) })) };
  if (draft.differences.length && !input.differences_accepted)
    return { sent: false, reason: "differences", message: "Not sent yet. Tell the user these things would be different from doing it in this chat, and ask if that's okay. Help them fix any they want fixed.", differences: draft.differences };

  const rows = await busy(repo), ours = (r) => r.who === from || r.from === from || r.who === to.login, taken = clash(rows, draft.areas, ours);
  need(!taken.length, "Someone is already on that. " + clashText(taken) + ". The job wasn't sent.");
  for (const r of halfway(rows, draft.areas, ours)) draft.avoid.push(...r.files.map((f) => f + " (" + r.who + " is changing it)"));

  const id = newId();
  const extra = texts(input.files, "files").map((f) => {
    const full = isAbsolute(f) ? f : join(root, f);
    const inside = slash(relative(root, full));
    need(!secretName(slash(full)), f + " looks like a file that holds passwords or keys, so it can't be sent.");
    return { path: full, as: inside.startsWith("..") || isAbsolute(inside) ? ".tel-aviv/" + id + "/" + safeName(full) : inside };
  });
  const base = await git(root, ["rev-parse", "HEAD^{commit}"]).catch(() => null);
  need(base, "This project has no saved version yet. Share your work once first.");
  const branch = await mainBranch(root);
  const main = await fetchRef(root, "refs/heads/" + branch);
  const now = await snapshot(root, { base, extra, leaveOut: texts(input.leave_out, "leave_out"), message: "Work sent with Tel Aviv job " + id });
  // Sent as one version on top of what the team already has. See remember in git.mjs.
  const common = (await git(root, ["merge-base", main, now.commit], { ok: [0, 1] })) || main;
  const shot = { ...now, commit: await git(root, ["commit-tree", now.tree, "-p", common, "-m", "Work sent with Tel Aviv job " + id]) };
  const bad = await checkOutgoing(root, common, shot.commit);
  need(!bad.length, "Not sent, because these files shouldn't go to GitHub: " + bad.join("; ") + ". Remove them, or list them in leave_out if the job doesn't need them.");
  const job = { v: 1, id, from, to: to.login, ai, ...draft, commit: shot.commit, files: shot.extra, created: new Date().toISOString() };
  need(jobBody(job).length < 64000, "The job is too long for GitHub. Shorten the instructions.");
  await pushNew(root, shot.commit, "tel-aviv/job-" + id + "/start");
  const i = await gh.addIssue(repo, { title: "[Job] " + draft.title, body: jobBody(job), labels: [label.job, label.state + "waiting"], assignees: [to.login] });
  const able = gaps.filter((g) => !g.gaps.length).map((g) => aiTitle[g.ai]);
  return {
    sent: true, job: i.number, url: i.html_url, to: who, runs_on: able.join(" or "), summary: draft.summary,
    only: ai === "either" && able.length === 1 ? "Only " + able[0] + " can run it there. " + gaps.filter((g) => g.gaps.length).map((g) => aiTitle[g.ai] + ": " + g.gaps.map((x) => x.fix).join(" ")).join(" ") : undefined,
    note: Date.now() - new Date(to.computer.seen) > 12 * 60000 ? who + "'s Tel Aviv isn't open right now. The job will show up when they open it." : undefined,
    last_seen: to.computer.seen, differences: draft.differences,
  };
}

export const resultBody = (r) =>
  "**" + { ready: "Finished", blocked: "Stopped: something is missing", failed: "Failed", declined: "Declined", setup: "Waiting for setup" }[r.state] + "**\n\n" + safe(r.summary) +
  bullets("Missing", r.missing?.map((m) => safe(m.what + ": " + m.fix))) + bullets("Different from what was asked", r.differences?.map(safe)) +
  bullets("Problems noticed while running", r.problems?.map(safe)) + bullets("Files changed", r.files?.slice(0, 100).map(safe)) + pack("result", r);

export async function look(path, number) {
  const { root, repo } = await project(path);
  const i = await gh.issue(repo, number);
  const job = readJob(i);
  const state = stateOf(i.labels);
  let result = null;
  // Only the person who ran the job can report on it.
  for (const c of await gh.comments(repo, number))
    if (c.user.login.toLowerCase() === job.to.toLowerCase()) {
      const r = unpack("result", c.body);
      if (r && r.fingerprint === fingerprint(job)) result = r;
    }
  return { root, repo, job, state, result, url: i.url, number };
}
export async function cancel(path, number) {
  const x = await look(path, number);
  need(x.job.from === (await gh.me()), "Only " + x.job.from + " can cancel that job.");
  need(["waiting", "setup"].includes(x.state), "That job is already " + (states[x.state] || x.state) + ".");
  await setState(x.repo, number, "cancelled", true);
}
