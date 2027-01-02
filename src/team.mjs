// Runs the Team window: fetches what's happening, draws it, and does what gets clicked.
import { createServer, connect } from "node:net";
import { createInterface } from "node:readline";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { config, home, folder, place, newId, readJson, writeJson, hide, log, need, wait, Problem } from "./util.mjs";
import { git, hub, isSha } from "./git.mjs";
import { preview } from "./work.mjs";
import { teamData } from "./team-data.mjs";
import { decide, putBack, setRules, setLive, settle } from "./guard.mjs";
import { goLive, hasStudio } from "./studio.mjs";
import { watch, putBack as bringBack, dismiss } from "./net.mjs";
import { setStep } from "./step.mjs";
import { Agent, listen } from "./agent.mjs";
import { closePopups } from "./popup.mjs";
import { newer, update } from "./update.mjs";

const pipe = "\\\\.\\pipe\\tel-aviv-team-" + createHash("sha256").update(home).digest("hex").slice(0, 16);

// Gets a copy of a shared file to look at. It is only shown in its folder, never started.
export async function fetchFile(root, m) {
  need(isSha(m.commit), "That version can't be opened.");
  const have = () => git(root, ["cat-file", "-e", m.commit + "^{commit}"]).then(() => true, () => false);
  const from = await hub(root);
  if (!(await have())) await git(root, ["fetch", "--quiet", "--no-tags", from, m.commit]).catch(() => git(root, ["fetch", "--quiet", "--no-tags", from, "refs/heads/" + m.ref]));
  need(await have(), "That version isn't on GitHub any more.");
  const dir = folder("results", m.commit.slice(0, 12));
  const all = (await git(root, ["diff", "--name-only", "--no-renames", "--diff-filter=AM", "-z", m.commit + "^", m.commit])).split("\0").filter(Boolean);
  const names = m.path ? [m.path] : all;
  await preview(root, m.commit, names, dir);
  return m.path ? join(dir, ...m.path.split("/")) : dir;
}

async function main() {
  let chosen = "", note = null, problem = "", status = process.env.TEL_AVIV_PRACTICE ? "practice project. the people are pretend and nothing leaves this PC" : "", data = null, closed = false, fresh = null;
  const seen = new Map(); // what each project looked like last, so switching is instant
  const file = join(folder("tmp"), "team-" + newId() + ".json");
  const copied = new Map(); // when each live game was last copied
  const backedUp = (live) => (Date.now() - (copied.get(live.id) || 0) < 200000 ? "live in " + live.name + ". copies are kept by themselves, so anything wrecked can be put back" : "live in " + live.name + ". open it in Studio so Tel Aviv can keep copies of it");
  const calm = () => (data?.rules?.live ? backedUp(data.rules.live) : data?.safe?.state === "safe" ? "your real project is locked. only you can change it" : "on. jobs can reach you while this window is open");
  const draw = () => !closed && writeJson(file, { data: data && { ...data, needs: data.needs.map(({ full, ...n }) => n) }, problem, status: status || calm(), note, update: fresh, empty: !current(), tabs: repos().map((r) => ({ repo: r, name: r.split("/")[1], on: r === current(), needs: seen.get(r)?.data.needs.length || 0 })) });
  const say = (x) => ((note = { id: newId(), ...x }), draw());
  const server = createServer((s) => {
    s.on("error", () => {});
    s.once("data", () => say({ kind: "front" }));
  });
  await new Promise((ok) => {
    // One window is enough. A second click brings the first one forward.
    server.once("error", () => connect(pipe, function () { this.end("front"); }).on("close", () => process.exit(0)).on("error", () => process.exit(1)));
    server.listen(pipe, ok);
  });
  const repos = () => Object.keys(config().projects || {});
  const current = () => (repos().includes(chosen) ? chosen : repos()[0]);
  const agent = new Agent({ say: (t) => ((status = t), draw()) });
  // What the owner clicked, in the window or a popup. Only what was on screen counts.
  const answer = async (repo, n, yes) => {
    const root = config().projects[repo].folder;
    status = "working on it...";
    draw();
    try {
      if (n.kind === "approve") status = await decide(root, repo, { number: n.number, sha: n.state, yes });
      else if (n.kind === "lost") {
        const r = await bringBack(seen.get(repo).data.rules.live, n);
        status = r.put_back.length ? "put back " + r.put_back.length + (r.put_back.length === 1 ? " thing" : " things") : "it was already back";
      } else if (n.kind === "outside") {
        const r = await putBack(root, repo, { before: n.before, after: n.after, name: "Put back what " + n.who + " changed", fixing: true });
        need(r.added, "GitHub didn't allow it: " + (r.refused || r.waiting));
        hide(n.key, n.state);
        await settle(repo);
        status = "put back. " + r.files.length + (r.files.length === 1 ? " file" : " files") + " restored";
      }
    } catch (e) {
      if (!(e instanceof Problem)) log("answer", e.stack);
      status = e instanceof Problem ? e.message : "Something went wrong.";
    }
    draw();
  };
  let picking = false;
  const told = new Set();
  const announce = (repo, needs) => {
    for (const n of needs) {
      const id = n.key + n.state;
      if (!["approve", "outside"].includes(n.kind) && !(n.kind === "lost" && seen.get(repo)?.data.rules.mine) || told.has(id) || closed) continue;
      told.add(id);
      question(repo, n);
    }
  };
  const asking = new Set();
  const question = (repo, n) => {
      const id = n.key + n.state, ok = n.kind === "approve", add = { text: n.deletes ? "Add it, deletes " + n.deletes : "Add it", value: "yes", main: !n.loud };
      if (asking.has(id)) return;
      asking.add(id);
      agent.popup({
        from: (ok ? n.who + " finished something" : n.kind === "lost" ? "something big was deleted" : "someone went around you") + (repos().length > 1 ? " in " + repo.split("/")[1] : ""), title: ok ? n.title : n.text, body: (n.about ? n.who + " says: " + n.about + "\n\n" : "") + n.detail, warn: [n.warn, n.deletes && "This deletes files. Make sure you expect that."].filter(Boolean).join("\n"), loud: n.loud, full: n.full, read: "Read what's inside",
        buttons: ok ? [add, { text: "Say no", value: "no", main: n.loud }, { text: "Later", value: "later" }] : [{ text: "Put it back", value: "yes", main: true }, { text: "Leave it", value: "later" }],
      }).then((a) => (asking.delete(id), ["yes", "no"].includes(a) && answer(repo, n, a === "yes").then(read)));
  };
  // Asked once for each project. Closing the question counts as not answered.
  const offered = new Set();
  const offer = (repo, now) => {
    if (now.step !== "ask" || offered.has(repo) || closed) return;
    offered.add(repo);
    agent.popup({
      from: repo.split("/")[1], title: "Keep everyone up to date by itself?",
      body: "What you finish goes to your team's copy by itself. Work you let in lands in your own folder by itself." + (now.rules.automatic ? "" : " You still OK everything your friends add.") + "\n\nOnly what you've saved to GitHub is sent, never anything half done. Your team can see everything you send. It doesn't use your Claude or Codex.",
      buttons: [{ text: "Yes, by itself", value: "yes", main: true }, { text: "No, when I say", value: "no" }],
    }).then((a) => ["yes", "no"].includes(a) && (setStep(repo, a === "yes"), (status = a === "yes" ? "everyone stays up to date by itself now" : "your work goes to the team when you say so"), read()));
  };
  let reading = null;
  const read = () => (reading ||= (async () => {
    await null;
    const repo = current();
    if (!repo) {
      // Nothing is wrong, there just isn't a project yet. The window shows how to start.
      [data, problem, reading] = [null, "", null];
      return draw();
    }
    try {
      const now = await teamData(repo);
      seen.set(repo, { data: now, at: Date.now() });
      if (repo === current()) [data, problem] = [now, ""];
      announce(repo, now.needs);
      offer(repo, now);
    } catch (e) {
      if (repo === current()) problem = e instanceof Problem ? e.message : "Something went wrong while updating.";
      if (!(e instanceof Problem)) log("team", e.stack);
    }
    draw();
    reading = null;
  })());
  // The other projects are looked at too, just less often, so nothing waits unnoticed.
  let around = false;
  const readOthers = async () => {
    if (around || closed) return;
    around = true;
    for (const repo of repos()) {
      if (repo === current() || Date.now() - (seen.get(repo)?.at || 0) < (process.env.TEL_AVIV_TEST_API ? 5000 : 60000)) continue;
      try {
        const now = await teamData(repo);
        seen.set(repo, { data: now, at: Date.now() });
        announce(repo, now.needs);
        offer(repo, now);
        draw();
      } catch (e) {
        if (!(e instanceof Problem)) log("team", repo, e.stack);
      }
    }
    around = false;
  };
  draw();
  const ps = spawn("powershell.exe", ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-File", join(dirname(fileURLToPath(import.meta.url)), "team.ps1"), "-Data", file, "-Owner", String(process.pid)], { windowsHide: true });
  ps.stderr.on("data", (d) => log("team window", d));
  // Closing the window turns Tel Aviv off. A job that is already running finishes
  // first, and its own small window stays on screen until then.
  const leave = async () => {
    if (closed) return;
    closed = agent.closing = true;
    rmSync(file, { force: true });
    server.close();
    closePopups();
    while (agent.running) await wait(500);
    process.exit(0);
  };
  ps.on("close", leave);
  ps.on("error", leave);
  createInterface({ input: ps.stdout }).on("line", async (line) => {
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return;
    }
    const repo = current(), root = config().projects?.[repo]?.folder;
    try {
      if (m.type === "update") {
        need(fresh && m.commit === fresh.commit, "That changed while you were looking. Try again.");
        need(!agent.running && !agent.active, "A job is running. Update when it's done.");
        status = "getting the new version. this window closes and comes back";
        draw();
        (await update(fresh.commit)).on("error", (e) => log("update", e.message)).unref();
        return;
      }
      if (m.type === "project") {
        if (!repos().includes(m.repo)) return;
        chosen = m.repo;
        [data, problem, status] = [seen.get(chosen)?.data || null, "", ""];
        draw();
        await reading;
        await read();
      } else if (m.type === "show") agent.showAll();
      else if (m.type === "hide") {
        const n = data?.needs.find((x) => x.key === m.key && !["job", "approve"].includes(x.kind));
        if (n) hide(n.key, n.state);
        if (n?.kind === "lost") dismiss(data.rules.live);
        if (n?.kind === "outside") await settle(repo);
        await reading;
        await read();
      } else if (m.type === "answer") {
        const n = data?.needs.find((x) => x.key === m.key && x.state === m.state && ["approve", "outside", "lost"].includes(x.kind));
        if (!n) status = "that changed while you were looking. check it again";
        // With scripts in it, adding always goes through the popup that shows them.
        else if (m.yes === true && n.warn) question(repo, n);
        else await answer(repo, n, m.yes === true);
        await reading;
        await read();
      } else if (m.type === "rules" && m.repo === repo) {
        await setRules(repo, m.automatic === true);
        status = m.automatic ? "friends' finished work now goes into " + repo + " by itself" : "friends now ask you before anything goes into " + repo;
        await reading;
        await read();
      } else if (m.type === "step" && m.repo === repo && data?.rules.mine) {
        setStep(repo, m.on === true);
        status = m.on ? "what you finish goes to the team by itself, and work you let in lands in your folder" : "your work goes to the team when you say so";
        await reading;
        await read();
      } else if (m.type === "live" && m.repo === repo) {
        need(!picking, "Answer the question that's already open first.");
        picking = true;
        status = m.live === true ? "looking at the game open in Studio..." : "switching...";
        draw();
        try {
          if (m.live === true) {
            const r = await goLive(root, repo, (d) => agent.popup(d));
            status = r.live ? "everyone now builds live in " + r.name : "nothing changed. everyone keeps their own copy";
          } else {
            await setLive(repo, null);
            status = "back to own copies. what was built live is still in that game";
          }
        } catch (e) {
          if (!(e instanceof Problem)) throw e;
          // Too long for the line at the bottom.
          agent.popup({ from: "build live together", title: "Not live yet", body: e.message.replace(/ (?=\d\. )/g, "\n"), buttons: [{ text: "OK", value: "ok", main: true }] });
          status = "nothing changed";
        } finally { picking = false; }
        await reading;
        await read();
      } else if (m.type === "open") {
        status = "opening...";
        draw();
        const path = await fetchFile(root, m);
        status = "opened in File Explorer";
        draw();
        if (existsSync(path)) spawn("explorer.exe", [m.path ? '/select,"' + path + '"' : '"' + path + '"'], { windowsVerbatimArguments: true, detached: true, stdio: "ignore" }).on("error", () => {}).unref();
      }
    } catch (e) {
      if (!(e instanceof Problem)) log("team", e.stack);
      status = e instanceof Problem ? e.message : "Something went wrong.";
      draw();
    }
  });
  // Said once, after an update brought this window back.
  const after = readJson(place("updated.json"), null);
  rmSync(place("updated.json"), { force: true });
  if (after) agent.popup(after.ok ? { from: "tel aviv", title: "Updated", body: "You're on the new version. Restart Claude and Codex so they use it too.", buttons: [{ text: "OK", value: "ok", main: true }] } : { from: "tel aviv", title: "The update didn't work", body: "You're still on the version you had, and nothing was lost. Tell whoever made the update.", buttons: [{ text: "OK", value: "ok", main: true }] });
  const look = async () => {
    fresh = await newer().catch((e) => (log("new version", e.message), fresh));
    draw();
  };
  look();
  setInterval(() => closed || look(), 15 * 60000);
  // In a live game, copies are kept the whole time this window is open.
  let copying = false;
  const keepCopies = async () => {
    if (copying || closed) return;
    copying = true;
    for (const repo of repos()) {
      const live = seen.get(repo)?.data.rules.live;
      if (!live || !hasStudio()) continue;
      try {
        const r = await watch(live);
        copied.set(live.id, Date.now());
        if (r.lost) await reading, await read();
        // The first copies can be done before or after the line about going live is shown.
        else if (status.startsWith("everyone now builds live")) status = "";
        draw();
      } catch (e) {
        if (!(e instanceof Problem)) log("copies", e.stack);
      }
    }
    copying = false;
  };
  await read();
  readOthers();
  keepCopies();
  setInterval(keepCopies, process.env.TEL_AVIV_TEST_API ? 1500 : 60000);
  setInterval(() => closed || read().then(readOthers), 12000);
  // If Tel Aviv was closed during a job and opened again, the earlier one is still
  // finishing it. Wait for that, so the job isn't mistaken for a broken one.
  const on = status;
  while (!closed && !(await listen(agent))) {
    status = "finishing a job from before. new jobs show up after it";
    draw();
    await wait(2000);
  }
  if (closed) return;
  if (status.startsWith("finishing")) status = on;
  draw();
  await agent.recover().catch((e) => log("recover", e.message));
  while (!closed) {
    await agent.check().catch((e) => log("check", e.message));
    await wait(15000);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
