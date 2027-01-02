// Shows jobs, runs approved ones and reports back. It only runs while the Team window is open.
import { createServer, connect } from "node:net";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { config, home, place, folder, readJson, writeJson, log, wait, Problem } from "./util.mjs";
import * as gh from "./github.mjs";
import { label, stateOf, states, readJob, unpack, describe, fingerprint, setState, resultBody, shareComputer, busy, overlap } from "./jobs.mjs";
import { git, unfinished, newest, ownWork } from "./git.mjs";
import { getLatest } from "./work.mjs";
import { keep, secure, settle, scriptsIn } from "./guard.mjs";
import { giveLatest, held, hold, inStep, quiet, realNow, takeLatest } from "./step.mjs";
import { abilities, missing, title } from "./tools.mjs";
import { runJob, tidy } from "./runner.mjs";
import { popup as realPopup } from "./popup.mjs";

// The only message this accepts is "show waiting jobs". Nothing can approve a job through it.
const pipe = "\\\\.\\pipe\\tel-aviv-" + createHash("sha256").update(home).digest("hex").slice(0, 16);
export const ping = () =>
  new Promise((resolve) => {
    const s = connect(pipe, () => s.end("show"));
    s.on("error", () => resolve(false));
    s.on("close", (bad) => resolve(!bad));
  });

// Every approved job is written down before it starts, so it can never run twice.
const ledger = () => readJson(place("ledger.json"), {});
const record = (id, data) => writeJson(place("ledger.json"), { ...ledger(), [id]: { ...ledger()[id], ...data } });

// Whether Tel Aviv is open here. Unlike ping, this doesn't bring anything up.
export const isOn = () =>
  new Promise((resolve) => {
    const s = connect(pipe, () => (s.destroy(), resolve(true)));
    s.on("error", () => resolve(false));
  });

export class Agent {
  constructor({ popup = realPopup, say = () => {} } = {}) {
    this.popup = popup;
    this.say = say;
    this.later = new Set();
    this.told = new Map();
    this.queue = [];
    this.active = null;
    this.running = false;
    this.closing = false;
    this.shared = {};
    this.changing = {};
    this.stuck = {}; // a clash that was already looked at
    this.ahead = {}; // finished there, but still older in the team copy
    this.done = {}; // what an owner finished in their real project
    this.last = {}; // the file touched last in each project, so the team can see someone is on it
    this.warned = new Set();
    this.since = new Date(Date.now() - 60000).toISOString();
  }

  showAll() {
    this.later.clear();
    return this.check().catch((e) => log("check", e.message));
  }

  async check() {
    if (this.closing) return;
    const me = (await gh.me()).toLowerCase();
    const began = new Date().toISOString();
    for (const repo of Object.keys(config().projects || {}))
      try {
        for (const i of await gh.issues(repo, label.job)) {
          const job = unpack("job", i.body);
          const key = repo + "#" + i.number;
          if (!job || job.to?.toLowerCase() !== me || !["waiting", "setup"].includes(stateOf(i.labels))) continue;
          if (ledger()[job.id] || this.later.has(key) || this.active === key || this.queue.some((q) => q.key === key)) continue;
          this.queue.push({ key, repo, number: i.number });
        }
        await this.news(repo, me);
        const changing = await this.watch(repo, me);
        if (Date.now() - (this.shared[repo] || 0) > 10 * 60000 || changing) {
          if (Date.now() - (this.looked || 0) > 30 * 60000) {
            this.can = await abilities();
            this.looked = Date.now();
          }
          await shareComputer(repo, this.can, this.changing[repo], this.last[repo], this.done[repo], this.ahead[repo]);
          this.shared[repo] = Date.now();
        }
      } catch (e) {
        log("check", repo, e.message);
      }
    this.since = began;
    this.work();
  }

  // Notices which files are being changed here, and warns if someone else is on them too.
  // Nobody has to say what they're doing, and it uses no Claude or Codex usage.
  async watch(repo, me) {
    const root = config().projects[repo].folder, main = (await gh.recent(repo, "commits", ""))[0]?.sha;
    if (!main) return false;
    const files = await unfinished(root, main), before = this.changing[repo];
    const own = await ownWork(repo, main).catch((e) => log("own work", repo, e.message)), all = [...new Set([...files, ...(own?.files || [])])].sort();
    this.changing[repo] = all;
    const was = this.last[repo], did = this.done[repo], led = this.ahead[repo];
    this.ahead[repo] = own?.ahead || [];
    this.done[repo] = own?.done || [];
    this.last[repo] = [newest(root, files), own?.last].filter(Boolean).sort((a, b) => b.at.localeCompare(a.at))[0];
    await keep(root, main);
    await settle(repo).catch((e) => log("settle", repo, e.message));
    await secure(root, repo).catch((e) => log("secure", repo, e.message));
    if (inStep(repo) === true)
      try {
        const now = await realNow(repo), sent = await giveLatest(root, repo, main, now), got = await takeLatest(repo, now);
        if (sent) this.say("your team just got your latest: " + sent.title);
        if (got) this.say("your folder just got " + got.files.length + (got.files.length === 1 ? " file" : " files") + " you let in");
        // It went to the team, or is about to, so nobody has to be told to ask for it.
        if (!held(repo).give) this.ahead[repo] = [];
      } catch (e) { log("in step", repo, e.message); }
    // The folder follows the team, also while there's unfinished work in it: that's kept and the team's
    // changes are added to it. Only after a quiet moment, so nothing moves while a file is being written.
    // If both changed the same lines, nothing moves, and whoever is working here combines them.
    const spot = main + files.join() + this.last[repo]?.at;
    const behind = (await git(root, ["rev-parse", "HEAD"])) !== main;
    if (!files.length || !behind) hold(repo, "clash");
    if (behind && (!files.length || (quiet(newest(root, files)) && this.stuck[repo] !== spot))) {
      const r = await getLatest(root).catch((e) => (e instanceof Problem ? void (/only on this computer/.test(e.message) && this.say(e.message)) : log("latest", repo, e.message)));
      this.stuck[repo] = r?.clash ? spot : "";
      if (r) hold(repo, "clash", r.clash ? { files: r.files.map((f) => f.file), version: main } : undefined);
      if (r?.updated?.length) this.say("your folder just got the team's latest" + (files.length ? ", added to your own work" : "") + ". " + r.updated.length + (r.updated.length === 1 ? " file" : " files") + " changed");
    }
    if (all.length || this.ahead[repo].length)
      for (const r of await busy(repo)) {
        if (r.quiet || r.who.toLowerCase() === me || r.from?.toLowerCase() === me) continue;
        const key = (f) => (r.kind === "newer" ? "newer " : "") + r.who + f, ours = r.kind === "unfinished" ? this.ahead[repo] : [];
        const same = overlap([...all, ...ours], r.areas, true).filter((f) => !this.warned.has(key(f)));
        if (!same.length) continue;
        same.forEach((f) => this.warned.add(key(f)));
        const who = r.name || r.who, done = same.every((f) => ours.includes(f));
        const [title, why] = r.kind === "newer" ? [who + " already changed " + (same.length === 1 ? "a file" : "files") + " you're on", "Theirs is finished, but it isn't in the team copy yet. Nothing is lost. Ask them to share it. Then tell your Claude or Codex to get the latest and combine it with yours."]
          : done ? ["You and " + who + " both changed the same " + (same.length === 1 ? "file" : "files"), "Yours is finished, but it isn't in the team copy yet, so " + who + " is on an older version. Nothing is lost. Share your latest with the team, then they can combine the two."]
          : [r.kind === "unfinished" ? "You and " + who + " are changing the same file" : "You're changing something " + who + " is working on", "Nothing is lost. Ask them who should finish it first. If you both carry on, Tel Aviv stops before anyone's work is replaced."];
        this.popup({
          from: "heads up", title,
          body: same.slice(0, 5).join("\n") + (same.length > 5 ? "\nand " + (same.length - 5) + " more" : "") + "\n\n" + why,
          buttons: [{ text: "OK", value: "ok", main: true }],
        });
      }
    // Saving the same file again counts too, but is only passed on once every two minutes.
    const again = this.last[repo]?.at !== was?.at && Date.now() - (this.shared[repo] || 0) > (process.env.TEL_AVIV_TEST_API ? 0 : 120000);
    return !before || again || did?.[0]?.at !== this.done[repo][0]?.at || (led || []).join("\n") !== this.ahead[repo].join("\n") || before.join("\n") !== all.join("\n");
  }

  // Tells the sender when something happens to a job they sent.
  async news(repo, me) {
    const rows = await gh.call("GET", "/repos/" + repo + "/issues?state=all&per_page=100&labels=" + label.job + "&since=" + this.since);
    for (const i of rows) {
      const job = unpack("job", i.body), state = stateOf(i.labels), key = repo + "#" + i.number;
      if (!job || i.user.login.toLowerCase() !== me || job.to.toLowerCase() === me) continue;
      if (!["ready", "blocked", "failed", "declined", "setup"].includes(state) || this.told.get(key) === state) continue;
      this.told.set(key, state);
      this.popup({
        from: job.to + "'s side", title: job.title,
        body: { ready: "Finished. Ask your Claude or Codex to bring in the result.", declined: job.to + " declined this job.", setup: "Waiting. Something is missing on their computer. Ask your Claude or Codex what it is.", blocked: "Stopped because something was missing. Ask your Claude or Codex what it is.", failed: "It didn't finish. Ask your Claude or Codex why." }[state],
        buttons: [{ text: "OK", value: "ok", main: true }],
      });
    }
  }

  async work() {
    if (this.active || this.closing) return;
    const next = this.queue.shift();
    if (!next) return;
    this.active = next.key;
    try {
      await this.offer(next);
    } catch (e) {
      log("offer", next.key, e.stack);
      this.later.add(next.key);
      if (e instanceof Problem) await this.popup({ from: "Tel Aviv", title: "A job can't be shown", body: e.message, buttons: [{ text: "OK", value: "ok", main: true }] });
    } finally {
      this.active = null;
    }
    this.work();
  }

  async load({ repo, number }) {
    const i = await gh.issue(repo, number);
    const job = readJob(i);
    if (i.edited) throw new Problem('The job "' + job.title + '" was changed after it was sent. Ask ' + job.from + " to send it again.");
    return { job, state: stateOf(i.labels), open: i.state === "open" };
  }

  async offer(item) {
    const { job } = await this.load(item);
    if (!(await gh.people(item.repo)).some((p) => p.toLowerCase() === job.from.toLowerCase())) throw new Problem(job.from + " isn't on this project any more.");
    const sides = job.ai === "either" ? ["codex", "claude"] : [job.ai];
    let warned = false;
    // The job runs in a copy of the sender's folder, so files there that control this person's AI are shown first.
    const found = await scriptsIn(config().projects[item.repo].folder, item.repo, job.commit).catch((e) => (log("job files", e.message), { loud: true, full: "", warn: "Careful: Tel Aviv couldn't check the files that come with this job." }));
    const risky = found?.loud ? found : null;
    for (;;) {
      const have = await abilities();
      const gaps = sides.map((ai) => ({ ai, gaps: missing(job, ai, have) }));
      const able = gaps.filter((g) => !g.gaps.length).map((g) => g.ai);
      const gapText = gaps.filter((g) => g.gaps.length).flatMap((g) => g.gaps.map((x) => x.what + ". " + x.fix));
      if (!able.length && !warned) {
        warned = true;
        await gh.comment(item.repo, item.number, resultBody({ state: "setup", summary: "This job is waiting. Something is missing on " + job.to + "'s computer.", missing: gaps.flatMap((g) => g.gaps), fingerprint: fingerprint(job) }));
        await setState(item.repo, item.number, "setup");
      }
      const tools = [...job.tools, ...job.apps].filter((t, i, all) => all.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i);
      const answer = await this.popup({
        from: job.from + " sent you a job", title: job.title, body: job.summary,
        uses: (able.length === 1 ? "Runs on your " + title[able[0]] + ", on this computer." : able.length ? "Runs on this computer." : "") + (tools.length ? " Uses " + tools.join(", ") + "." : ""),
        warn: [risky?.warn, able.length ? "" : "Can't run yet. Missing: " + [...new Set(gapText)].join(" ")].filter(Boolean).join("\n"), loud: !!risky,
        full: describe(job).replaceAll("**", "") + (risky?.full ? "\n\n\n" + risky.full : ""),
        buttons: [
          ...(able.length === 1 ? [{ text: "Run", value: "run:" + able[0], main: !risky }] : able.map((ai) => ({ text: "Run with " + title[ai], value: "run:" + ai, main: !risky }))),
          ...(able.length ? [] : [{ text: "Check again", value: "again", main: true }]),
          { text: "Decline", value: "decline", main: !!risky },
        ],
      });
      if (answer === "again") continue;
      if (answer === "decline") {
        const now = await this.load(item);
        if (!now.open) return;
        record(job.id, { state: "declined" });
        await gh.comment(item.repo, item.number, resultBody({ state: "declined", summary: job.to + " declined this job.", fingerprint: fingerprint(job) }));
        return setState(item.repo, item.number, "declined", true);
      }
      const ai = /^run:(codex|claude)$/.exec(answer)?.[1];
      if (!ai || !able.includes(ai)) return void this.later.add(item.key);
      return this.run(item, job, ai);
    }
  }

  async run(item, job, ai) {
    // The tap covers exactly what was shown, so check nothing changed since.
    const now = await this.load(item);
    if (fingerprint(now.job) !== fingerprint(job)) throw new Problem("The job changed while you were reading it, so it wasn't run.");
    if (!now.open || !["waiting", "setup"].includes(now.state)) throw new Problem('"' + job.title + '" is no longer waiting. It was ' + (states[now.state] || now.state) + ".");
    if (ledger()[job.id]) throw new Problem("This job already ran on this computer.");
    record(job.id, { state: "running", repo: item.repo, number: item.number, to: job.to, fingerprint: fingerprint(job), started: new Date().toISOString() });
    this.running = true;
    try {
      await this.carryOut(item, job, ai);
    } finally {
      this.running = false;
    }
  }
  async carryOut(item, job, ai) {
    await setState(item.repo, item.number, "running");
    const live = join(folder("jobs", job.id), "progress.txt");
    const progress = (t) => writeFileSync(live, t);
    progress("Starting");
    let stop;
    const stopped = new Promise((r) => (stop = r));
    const show = this.popup({ from: title[ai] + " is working on a job from " + job.from, title: job.title, body: "Starting", live, buttons: [{ text: "Stop", value: "stop" }] }).then((a) => a === "stop" && stop());
    const result = await runJob(item.repo, job, ai, { progress, stopped });
    progress("#done");
    // Kept until the sender has it, in case the internet or this computer goes off first.
    record(job.id, { state: result.state, unsent: result });
    await this.report(item, result);
    record(job.id, { unsent: undefined });
    if (result.state === "ready") await tidy(item.repo, job);
    await show;
    this.running = false;
    if (result.state !== "ready") await this.popup({ from: "Job from " + job.from, title: job.title, body: result.summary, warn: result.missing.map((m) => m.what + ": " + m.fix).join(" "), buttons: [{ text: "OK", value: "ok", main: true }] });
  }
  async report(item, result) {
    for (let tries = 0; ; tries++)
      try {
        await gh.comment(item.repo, item.number, resultBody(result));
        return await setState(item.repo, item.number, result.state, result.state !== "ready");
      } catch (e) {
        log("report", item.key, e.message);
        if (tries >= 20) throw e;
        await wait(process.env.TEL_AVIV_TEST_API ? 50 : 30000);
      }
  }

  // If the computer was shut down during a job, say so instead of leaving it "running".
  async recover() {
    for (const [id, x] of Object.entries(ledger()))
      if (x.unsent) await this.report({ repo: x.repo, number: x.number, key: id }, x.unsent).then(() => record(id, { unsent: undefined }), (e) => log("recover", e.message));
      else
      if (x.state === "running") {
        record(id, { state: "failed" });
        await this.report({ repo: x.repo, number: x.number, key: id }, { state: "failed", summary: x.to + "'s computer or Tel Aviv was closed while this was running. Send it again to restart it.", missing: [], differences: [], problems: [], files: [], fingerprint: x.fingerprint }).catch((e) => log("recover", e.message));
      }
  }
}

// Listens only for "show waiting jobs", so an AI can ask for the popup but never answer it.
export const listen = (agent) =>
  new Promise((resolve) => {
    const server = createServer((s) => {
      s.on("error", () => {});
      s.once("data", () => agent.showAll());
    });
    server.on("error", () => resolve(null));
    server.listen(pipe, () => resolve(server));
  });
