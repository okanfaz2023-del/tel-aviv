// Gathers what the team is doing into one picture for the Team window.
import { existsSync, readFileSync } from "node:fs";
import { config, place, readJson, log } from "./util.mjs";
import * as gh from "./github.mjs";
import { label, unpack, stateOf, states, readComputers, overlap } from "./jobs.mjs";
import { rules, outside, scriptsIn } from "./guard.mjs";
import { hasStudio } from "./studio.mjs";
import { mainFolder } from "./git.mjs";
import { held, inStep } from "./step.mjs";
import { warning } from "./net.mjs";
import { line } from "./scripts.mjs";

const cache = new Map();
async function once(key, get) {
  if (!cache.has(key)) cache.set(key, await get());
  return cache.get(key);
}
const names = (files) => files.filter((f) => !f.startsWith(".tel-aviv/"));
const count = (n, word) => n + " " + word + (n === 1 ? "" : "s");

// Turns a long list of files into the few places they're in, biggest first: what someone is on, at a glance.
export function places(files) {
  const by = new Map();
  for (const f of files) { const cut = f.lastIndexOf("/"), at = cut < 0 ? "" : f.slice(0, cut); by.set(at, [...(by.get(at) || []), f.slice(cut + 1)]); }
  return [...by].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([at, names]) => ({ at: line(at || "main folder", 60), what: names.length > 3 ? count(names.length, "file") : line(names.join(", "), 90), n: names.length }));
}
const recent = (at, minutes) => Date.now() - new Date(at || 0) < minutes * 60000;

export async function teamData(repo) {
  const me = await gh.me();
  const rule = await rules(repo);
  const [team, computers, claims, jobs, pulls, commits] = await Promise.all([
    gh.people(repo), readComputers(repo),
    gh.recent(repo, "issues", "state=all&sort=updated&labels=" + label.claim),
    gh.recent(repo, "issues", "state=all&sort=updated&labels=" + label.job),
    gh.recent(repo, "pulls", "state=all&sort=updated&direction=desc"),
    gh.recent(repo, "commits", ""),
  ]);
  const nick = (login) => (login === me ? "you" : computers[login?.toLowerCase()]?.name || login || "someone");
  const feed = [], add = (at, who, text, more = {}) => at && feed.push({ at, who: nick(who), me: who === me, text, files: [], ...more });

  const open = [];
  for (const i of claims) {
    const c = unpack("claim", i.body);
    if (!c) continue;
    if (i.state === "open") open.push({ who: i.user.login, title: c.title, areas: c.areas, at: i.created_at });
    add(i.created_at, i.user.login, "started " + c.title);
    if (i.state === "closed") add(i.closed_at, i.user.login, "finished with " + c.title);
  }

  const active = [], needs = [], hidden = readJson(place("hidden.json"), {});
  for (const i of jobs) {
    const job = unpack("job", i.body), state = stateOf(i.labels), from = i.user.login;
    if (!job) continue;
    const ai = { codex: "Codex", claude: "Claude" }[job.ai] || "Claude or Codex", owner = nick(job.to) === "you" ? "your" : nick(job.to) + "'s";
    const key = repo + "#" + i.number, result = () => once("job" + i.number + state + i.updated_at, async () => (await gh.comments(repo, i.number)).filter((c) => c.user.login === job.to).map((c) => unpack("result", c.body)).filter(Boolean).at(-1) || null);
    const gaps = state === "setup" ? ((await result())?.missing || []).map((m) => m.what).join(", ") : "";
    if (job.to === me && ["waiting", "setup"].includes(state))
      needs.push({ key, kind: "job", state, at: i.created_at, text: nick(from) + (job.ai === "either" ? " has a job for you: " : " has a job for " + owner + " " + ai + ": ") + job.title, detail: gaps ? "It can't run yet. Missing on this computer: " + gaps : job.summary });
    const live = place("jobs", job.id, "progress.txt");
    if (["waiting", "setup", "running"].includes(state))
      active.push({ number: i.number, title: job.title, state, meaning: states[state], from: nick(from), to: nick(job.to), where: owner + " " + ai, mine: job.to === me, missing: gaps, at: i.updated_at, now: state === "running" && job.to === me && existsSync(live) ? readFileSync(live, "utf8").replace("#done", "") : "" });
    add(i.created_at, from, "sent " + owner + " " + ai + " a job: " + job.title);
    if (!["ready", "blocked", "failed", "declined"].includes(state)) continue;
    const r = await result();
    // A finished job leaves this list once it's brought in. Anything else leaves when it's hidden or after a week.
    const fresh = state === "ready" ? i.state === "open" : Date.now() - new Date(r?.finished || i.updated_at) < 7 * 86400000;
    if (from === me && job.to !== me && fresh && hidden[key] !== state)
      needs.push({
        key, kind: state === "ready" ? "done" : "problem", state, at: r?.finished || i.updated_at,
        text: nick(job.to) + { ready: " finished ", blocked: " had to stop, something was missing: ", failed: " couldn't finish ", declined: " said no to " }[state] + job.title, detail: r?.summary || "",
        say: state === "ready" ? "Bring in the result of Tel Aviv job " + i.number + ", " + job.title + "." : "Look at Tel Aviv job " + i.number + ", " + job.title + ", and tell me what went wrong.",
        commit: r?.files?.length ? r.commit : "", ref: "tel-aviv/job-" + job.id + "/result",
      });
    const text = { ready: "finished ", blocked: "had to stop, something was missing: ", failed: "couldn't finish ", declined: "said no to " }[state] + job.title;
    add(r?.finished || i.closed_at || i.updated_at, job.to, text, { bad: state !== "ready", detail: state === "ready" ? "" : r?.summary || "", files: names(r?.files || []), commit: r?.commit, ref: "tel-aviv/job-" + job.id + "/result" });
  }

  // Two people on the same file: both of them see it here.
  // Finished work the team copy doesn't have yet still clashes with someone changing the old version.
  const mine = computers[me.toLowerCase()]?.changing || [], ahead = computers[me.toLowerCase()]?.ahead || [];
  for (const c of Object.values(computers)) {
    if (c.login === me) continue;
    const late = Date.now() - new Date(c.seen) > 7 * 86400000 ? [] : overlap(ahead, c.changing || [], true), early = overlap(mine, c.ahead || [], true), them = nick(c.login);
    for (const [files, tag, text, why, say] of [
      [late, "late", "You and " + them + " both changed the same ", "Yours is finished, but the team copy doesn't have it yet, so " + them + " is on an older version. Share your latest, then they can combine the two.", "Share my latest finished version with the team through Tel Aviv. " + them + " is changing " + late.slice(0, 4).join(", ") + " and needs my version to combine it with."],
      [early, "early", them + " already changed the same ", "Theirs is finished, but isn't in the team copy yet. Nothing is lost. Ask them to share it, then get the latest and combine it with yours.", ""],
    ])
      if (files.length && hidden[repo + "~" + c.login + tag] !== files.join("|"))
        needs.push({ key: repo + "~" + c.login + tag, kind: "problem", state: files.join("|"), at: c.seen, text: text + (files.length === 1 ? "file" : "files"), detail: files.slice(0, 4).join(", ") + (files.length > 4 ? " and " + (files.length - 4) + " more" : "") + ". " + why, say });
    const same = Date.now() - new Date(c.seen) > 7 * 86400000 ? [] : overlap(mine, c.changing || [], true), key = repo + "~" + c.login, state = same.join("|");
    if (same.length && hidden[key] !== state)
      needs.push({ key, kind: "problem", state, at: c.seen, text: "You and " + nick(c.login) + " are changing the same " + (same.length === 1 ? "file" : "files"), detail: same.slice(0, 4).join(", ") + (same.length > 4 ? " and " + (same.length - 4) + " more" : "") + ". Nothing is lost. Ask them who should finish first.", say: "" });
  }

  // What an owner finished in their real project, which the team copy may not have yet.
  const finished = (c) => (Array.isArray(c?.done) ? c.done : []).filter((d) => d?.at && recent(d.at, 24 * 60)).slice(0, 10).map((d) => ({ at: d.at, title: line(d.title, 120) }));
  for (const c of Object.values(computers)) for (const d of finished(c)) add(d.at, c.login, "finished in the main project: " + d.title);

  // Work nobody announced still shows up, from the files themselves.
  for (const c of Object.values(computers)) {
    const at = c.last?.at || c.seen, spots = places(c.changing || []);
    if (c.login === me || !spots.length || !recent(at, 24 * 60)) continue;
    add(at, c.login, (!c.last?.at ? "has unfinished work in " : recent(at, 15) ? "is changing " : "was changing ") + spots.slice(0, 2).map((p) => p.at + " (" + p.what + ")").join(" and ") + (spots.length > 2 ? ", and " + spots.slice(2).reduce((n, p) => n + p.n, 0) + " more" : ""));
  }

  // What couldn't flow by itself. Everything else does, without anyone asking for it.
  const wait = held(repo), some = (files) => files.slice(0, 4).join(", ") + (files.length > 4 ? " and " + (files.length - 4) + " more" : ""), step = rule.mine && (await mainFolder(repo).catch(() => null)) ? inStep(repo) : null;
  const stuck = (what, state, text, detail, say) => hidden[repo + "+" + what] !== state && needs.push({ key: repo + "+" + what, kind: "problem", state, at: new Date().toISOString(), text, detail, say });
  if (wait.clash && mine.length) stuck("clash", wait.clash.version, "You and the team changed the same lines", some(wait.clash.files) + ". Nothing was replaced. Your Claude or Codex puts the two together when it shares your work.", "Get the team's latest version and combine it with my work, so both are kept.");
  if (step && wait.give) stuck("give", wait.give.id, "Your latest didn't go to the team by itself", wait.give.why + ".", "Share my latest finished version with the team through Tel Aviv. It didn't go by itself: " + wait.give.why + ".");
  if (step && wait.take) stuck("take", wait.take.files.join("|"), "Work you let in is waiting for your folder", some(wait.take.files) + (wait.take.both ? ". You have finished work of your own there that isn't on GitHub yet." : ". You're still changing that, so nothing was touched."), "Save my work in the main folder, then get the latest from GitHub and combine it with mine, so both are kept.");

  const owners = rule.owners.map(nick).join(" or ");
  for (const p of pulls) {
    const all = await once("pull" + p.number + p.head.sha, () => gh.pullFiles(repo, p.number)), files = all.filter((f) => f.status !== "removed").map((f) => f.filename);
    const open = !p.merged_at && p.state !== "closed", ours = p.head.ref.startsWith("tel-aviv/") && !p.head.ref.startsWith("tel-aviv/job-"), key = repo + "!" + p.number;
    const base = { key, at: p.created_at, commit: files.length ? p.head.sha : "", ref: p.head.ref };
    if (open && ours && p.user.login !== me && rule.mine) {
      const n = (s) => all.filter(s).length, gone = n((f) => f.status === "removed"), fresh = n((f) => f.status === "added"), parts = [fresh && "adds " + count(fresh, "file"), all.length - gone - fresh && "changes " + count(all.length - gone - fresh, "file"), gone && "deletes " + count(gone, "file")].filter(Boolean);
      const found = await once("scripts" + p.head.sha, () => scriptsIn(config().projects[repo].folder, repo, p.head.sha)).catch((e) => (log("scripts", e.message), { warn: "Careful: Tel Aviv couldn't check this for hidden scripts yet.", loud: true, full: "" }));
      needs.push({ ...base, ...found, kind: "approve", state: p.head.sha, number: p.number, title: p.title, who: nick(p.user.login), deletes: gone, text: nick(p.user.login) + " wants to add: " + p.title, about: line(String(p.body || "").replace(/<!--[\s\S]*?-->/g, " "), 400), detail: parts.join(", ") + ". Nothing goes in until you click add it.", say: "Check " + nick(p.user.login) + "'s work \"" + p.title + "\" on branch " + p.head.ref + " before I let it in. Tell me in plain words what it does and if it breaks anything. Don't add it yourself." });
    } else if (open && ours && p.user.login === me && !rule.mine && !rule.automatic) active.push({ number: p.number, title: p.title, state: "approval", to: owners, where: "", mine: false, missing: "", now: "", at: p.created_at });
    else if (open && ours && p.user.login === me && hidden[key] !== "shared")
      needs.push({ ...base, kind: "done", state: "shared", text: "You shared " + p.title + ", but it isn't in the project yet", detail: "", say: "Add my shared work " + p.title + " to the project." });
    if (p.state === "closed" && !p.merged_at && p.user.login === me && hidden[key] !== "no" && Date.now() - new Date(p.created_at) < 14 * 86400000) {
      const a = await once("answer" + p.number, async () => (await gh.comments(repo, p.number)).filter((c) => c.user.login === me || rule.owners.includes(c.user.login)).map((c) => unpack("answer", c.body)).filter(Boolean).at(-1) || null);
      if (a) needs.push({ ...base, kind: "problem", state: "no", text: a.no ? owners + " said no to " + p.title : p.title + " clashes with newer work, so it wasn't added", detail: "Your files are still in your folder.", say: a.no ? "The owner said no to my shared work " + p.title + ". Help me see what to change." : "Get the latest, combine it with my work " + p.title + ", and share it again." });
    }
    add(p.merged_at || p.created_at, p.user.login, (p.merged_at ? "added to the project: " : "shared: ") + p.title, { files: names(files), commit: p.head.sha, ref: p.head.ref });
  }
  // Changes that went straight to GitHub without Tel Aviv still show up.
  for (const c of commits)
    if (c.parents.length < 2 && c.commit.author?.name !== "Tel Aviv") add(c.commit.author?.date, c.author?.login || c.commit.author?.name, "changed the project: " + c.commit.message.split("\n")[0]);

  try {
    for (const x of await outside(repo, rule))
          needs.push({ key: repo + "@" + x.id, kind: "outside", state: "outside", at: x.at, who: nick(x.who), before: x.before, after: x.after, text: nick(x.who) + (x.wiped ? " replaced the project's history without your OK" : " changed the project without your OK"), detail: x.wiped ? "Older work may be gone on GitHub. Put it back restores it." : "It went straight in, without Tel Aviv. Put it back takes it out and keeps everything since.", commit: x.wiped ? "" : x.after, ref: "", say: "" });
  } catch (e) {
    needs.push({ key: repo + "@", kind: "problem", state: "blind", at: new Date().toISOString(), text: "Can't check if someone changed the project directly", detail: e.message, say: "" });
  }

  const people = team.map((login) => {
    const c = computers[login.toLowerCase()];
    return {
      login, name: nick(login), me: login === me, set_up: !!c, online: !!c && Date.now() - new Date(c.seen) < 12 * 60000, seen: c?.seen || "",
      // Having one and it being able to run a friend's job aren't the same: that part has its own sign-in.
      can: c ? ["codex", "claude"].filter((ai) => c[ai]?.ready) : [], has: c ? ["claude", "codex"].filter((ai) => c[ai] && !/isn't installed/.test(c[ai].problem || "")) : [], done: finished(c)[0] || null, working: open.filter((o) => o.who === login), changing: c?.changing || [], places: places(c?.changing || []), last: c?.last?.at ? { file: line(String(c.last.file).split("/").at(-1), 60), at: c.last.at, now: recent(c.last.at, 15) } : null,
    };
  }).sort((a, b) => b.me - a.me || b.working.length - a.working.length || b.online - a.online || a.name.localeCompare(b.name));
  const w = warning(rule.live);
  if (w) needs.push({ key: repo + "~" + w.id, kind: "lost", state: "lost", at: new Date(w.at).toISOString(), keys: w.keys, from: w.from, text: count(w.names.length, "thing") + " in " + rule.live.name + " just got deleted or emptied", detail: w.names.slice(0, 6).join(", ") + (w.names.length > 6 ? " and " + (w.names.length - 6) + " more" : "") + ". Put it back returns only those.", say: "" });
  const order = { lost: 0, outside: 0, approve: 1, job: 2, problem: 3, done: 4 };
  needs.sort((a, b) => order[a.kind] - order[b.kind] || b.at.localeCompare(a.at));
  const safe = readJson(place("safe.json"), {})[repo] || null;
  if (rule.mine && safe?.state === "held" && safe.why && !/^waiting/.test(safe.why)) needs.push({ key: repo + "*", kind: "problem", state: "held", at: safe.at, text: "Your real project isn't getting new work", detail: "It's safe, but " + safe.why + ".", say: "My real project isn't getting new work from the Tel Aviv team copy because " + safe.why + ". Help me fix it." });
  if (rule.mine && safe?.state === "open") needs.push({ key: repo + "*", kind: "problem", state: "open", at: safe.at, text: safe.why + " can change your real project directly", detail: "So it isn't protected right now. Remove them from the real project on GitHub. They keep the team copy.", say: "Show me how to remove " + safe.why + " from my real project on GitHub. They should only have the team copy." });
  return { repo, me, safe, step: step === null ? null : step === undefined ? "ask" : step, rules: { ...rule, owners, roblox: hasStudio() }, people, needs, jobs: active, feed: feed.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 80), projects: Object.keys(config().projects || {}) };
}
