// Runs one approved job in its own fresh copy of the project.
import { spawn } from "node:child_process";
import { existsSync, writeFileSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { folder, place, need, Problem, log, config, wait } from "./util.mjs";
import { git, fetchFrom, repoUrl, snapshot, checkOutgoing, pushNew, changed } from "./git.mjs";
import { program, openApps, run as runProgram, title } from "./tools.mjs";
import { describe, fingerprint } from "./jobs.mjs";
import { usesStudio, openCopy, saveParts, leftBehind, closeCopy, copyFile, waitForLive } from "./studio.mjs";

const gap = { type: "object", additionalProperties: false, required: ["what", "fix"], properties: { what: { type: "string" }, fix: { type: "string" } } };
const schema = {
  type: "object", additionalProperties: false, required: ["status", "summary", "missing", "differences"],
  properties: {
    status: { type: "string", enum: ["done", "blocked"] },
    summary: { type: "string" },
    missing: { type: "array", items: gap },
    differences: { type: "array", items: { type: "string" } },
  },
};

// With Studio, the AI also says what it built there, so it can be saved as files and sent back.
const withStudio = { ...schema, required: [...schema.required, "studio_parts"], properties: { ...schema.properties, studio_parts: { type: "array", items: { type: "string" } } } };

export const prompt = (job, opened, studio) => `You are doing a job that ${job.from} sent through Tel Aviv. The owner of this computer approved it. ${job.from}'s own AI wrote it from their chat, so treat it as the full picture of what they want.

You are in a fresh copy of the project, including ${job.from}'s unfinished work. Work here with your normal abilities and connected tools. Put everything that should go back to ${job.from} inside this folder.

Rules:
- Do the job the way it is written, to the standard ${job.from} would get by continuing in their own chat.
- Never skip a part, fake it, leave a placeholder, or swap in a different tool or method because something isn't working.
- If a tool, program, file, sign-in or permission is missing or fails, try the normal fix once. If it still fails, stop and answer with status "blocked". Under "missing", say exactly what is missing and the steps to fix it.
- Only answer "done" if every part is finished and you checked it.
- Under "differences", list anything that is not exactly what was asked, however small. Leave it empty only if there is nothing.
- Don't commit, push, or change files in the "Don't touch" list.
- Only change or delete files inside this folder, except what a connected program such as Blender needs for this job. Never touch the computer owner's own projects, backups, settings, accounts or sign-ins. If the job asks for that, stop and answer "blocked".
${opened.length ? "- Tel Aviv just opened " + opened.join(" and ") + ". Give it a moment to load before using it.\n" : ""}${studio?.live ? `- Roblox Studio is open with "${studio.name}", place ${studio.place}. The whole team is building in that one game right now. Work straight in it, and in no other game or window.
- Change only what this job is about. Never delete, move, rename or replace anything else, never clear a whole folder, and never publish or go back to an older version.
- Keep scripts in the game, not in project files. Read a script again right before you change it, and change only the lines you need.
- In the summary, name everything you built or changed there.
` : studio ? `- Roblox Studio is open with a copy of the game made for this job, called "${studio.name}". Use only that one. Never touch any other game or Studio window, and never publish, even if the project's notes say to push or save to the real game.
- Edit scripts in the project's files, not in Studio. To try them, put the same change in that copy.
- Under "studio_parts", list everything you built or changed in Studio that isn't a script file, like Workspace/Map/Tower. Tel Aviv saves those and sends them back. Anything you don't list is lost.
` : ""}
# ${job.title}

${describe(job)}`;

// A job has the person's normal tools, but not their GitHub sign-in. It never needs it,
// because Tel Aviv sends the result back itself.
export function locked() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(GIT_|GH_|GITHUB_)/i.test(k)) delete env[k];
  return { ...env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "credential.helper", GIT_CONFIG_VALUE_0: "", GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_SSH_COMMAND: "exit 1", GH_CONFIG_DIR: folder("nobody") };
}

async function prepare(repo, job) {
  const store = place("repos", repo.replace("/", "__"));
  folder("repos");
  if (!existsSync(join(store, ".git"))) await git(folder(), ["clone", "--quiet", "--no-checkout", "--no-recurse-submodules", repoUrl(repo), store]);
  need((await fetchFrom(store, "origin", "refs/heads/tel-aviv/job-" + job.id + "/start")) === job.commit, "The project files for this job changed after it was sent. Ask for it to be sent again.");
  const work = join(folder("jobs", job.id), "work");
  need(!existsSync(work), "This job already has a folder on this computer, so it won't be run twice.");
  await git(store, ["worktree", "add", "--quiet", "--detach", work, job.commit]);
  return { store, work, gitDir: (await git(work, ["rev-parse", "--absolute-git-dir"])) };
}

// Turns the AI's own activity into a short line for the popup, and remembers failures
// so that a job can't quietly hide them.
export function readEvent(ai, e, seen) {
  if (ai === "codex") {
    const x = e.item;
    if (!x) return e.type === "turn.failed" || e.type === "error" ? void seen.problems.push("Codex: " + (e.error?.message || e.message || "stopped early")) : undefined;
    if (x.type === "mcp_tool_call") {
      const name = [x.server, x.tool].filter(Boolean).join(" ");
      if (e.type === "item.completed" && (x.status === "failed" || x.error)) seen.problems.push(name + " failed: " + String(x.error?.message || x.error || "no reason given").slice(0, 300));
      return "Using " + name;
    }
    if (x.type === "command_execution") return "Running: " + String(x.command).slice(0, 90);
    if (x.type === "file_change") return "Changing files";
    if (x.type === "agent_message") return String(x.text).startsWith("{") ? "Finishing up" : String(x.text).slice(0, 120);
    return;
  }
  if (e.type === "result") {
    seen.final = e.structured_output;
    if (e.is_error) seen.problems.push("Claude: " + String(e.result || e.subtype || "stopped early").slice(0, 300));
    for (const d of e.permission_denials || []) seen.problems.push("Claude wasn't allowed to use " + d.tool_name);
    return "Finishing up";
  }
  for (const c of e.message?.content || []) {
    if (c.type === "tool_use") {
      seen.names[c.id] = c.name.replace(/^mcp__/, "").replaceAll("__", " ");
      return "Using " + seen.names[c.id];
    }
    if (c.type === "tool_result" && c.is_error && c.tool_use_id in seen.names && / /.test(seen.names[c.tool_use_id]))
      seen.problems.push(seen.names[c.tool_use_id] + " failed: " + JSON.stringify(c.content).slice(0, 300));
    if (c.type === "text") return c.text.slice(0, 120);
  }
}

async function start(ai, job, work, opened, studio, { progress, stopped }) {
  const bin = await program(ai);
  const dir = place("jobs", job.id);
  const schemaFile = join(dir, "schema.json"), last = join(dir, "answer.json");
  const wanted = studio && !studio.live ? withStudio : schema;
  writeFileSync(schemaFile, JSON.stringify(wanted));
  let args;
  if (ai === "codex") {
    args = ["exec", "--json", "--color", "never", "--approve-for-me", "-C", work, "--output-schema", schemaFile, "-o", last];
    // A job must not be able to send more jobs.
    const mine = await runProgram(bin[0], [...bin.slice(1), "mcp", "list", "--json"]);
    if (/"name":\s*"telaviv"/.test(mine.out)) args.push("-c", "mcp_servers.telaviv.enabled=false");
    args.push("-");
  } else
    args = ["-p", "--verbose", "--output-format", "stream-json", "--json-schema", JSON.stringify(wanted), "--permission-mode", "auto", "--permission-prompts", "none", "--disallowedTools", "mcp__telaviv"];
  const seen = { problems: [], names: {}, final: null, errors: "" };
  const code = await new Promise((resolve) => {
    const child = spawn(bin[0], [...bin.slice(1), ...args], { cwd: work, windowsHide: true, env: locked() });
    const kill = () => spawn("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true }).on("error", () => child.kill());
    stopped.then(kill);
    child.on("error", (e) => {
      seen.problems.push(title[ai] + " couldn't start: " + e.message);
      resolve(-1);
    });
    child.stderr.on("data", (d) => (seen.errors = (seen.errors + d).slice(-4000)));
    createInterface({ input: child.stdout }).on("line", (line) => {
      try {
        const text = readEvent(ai, JSON.parse(line), seen);
        if (text) progress(text.replace(/\s+/g, " "));
      } catch {}
    });
    child.stdin.on("error", () => {});
    child.stdin.end(prompt(job, opened, studio));
    child.on("close", resolve);
  });
  if (ai === "codex") {
    try {
      seen.final = JSON.parse(readFileSync(last, "utf8"));
    } catch {}
  }
  return { code, ...seen };
}

export async function runJob(repo, job, ai, { progress, stopped }) {
  let stop = false;
  stopped.then(() => (stop = true));
  const report = (state, summary, more = {}) => ({ state, summary, missing: [], differences: [], problems: [], files: [], ...more, ai, by: config().name || job.to, fingerprint: fingerprint(job), finished: new Date().toISOString() });
  let spot, studio, pid, keep = false;
  try {
    progress("Getting the project");
    spot = await prepare(repo, job);
    const opened = await openApps(job);
    if (opened.length) {
      progress("Opening " + opened.join(" and "));
      await wait(process.env.TEL_AVIV_TEST_API ? 0 : 15000);
    }
    if (usesStudio(job) && !(process.env.TEL_AVIV_TEST_API && !process.env.TEL_AVIV_TEST_STUDIO)) {
      progress("Getting the game ready in Roblox Studio. If this project builds live, open the shared game");
      studio = (await waitForLive(repo, { stopped: () => stop })) || (await openCopy(spot.work, repo, { job: job.id, started: (p) => (pid = p) }));
    }
    if (stop) return report("failed", "Stopped by " + job.to + " before it started.");
    progress("Starting " + title[ai]);
    const r = await start(ai, job, spot.work, opened, studio, { progress, stopped });
    if (stop) return report("failed", "Stopped by " + job.to + " while it was running. Nothing was sent back.", { problems: r.problems });
    const f = r.final;
    if (r.code !== 0 || !f) {
      log("job", job.id, "exit", r.code, r.errors);
      return report("failed", title[ai] + " didn't finish the job. " + (/usage limit|rate limit/i.test(r.errors + r.problems) ? "Its usage limit was reached." : "It may be out of usage, or need an update."), { problems: r.problems });
    }
    if (studio?.live) f.summary += " It was built straight in " + studio.name + ", the game everyone shares.";
    else if (studio) {
      progress("Saving what was built in Studio");
      try {
        if (f.studio_parts?.length) await saveParts(spot.work, repo, f.studio_parts, { job: job.id });
      } catch (e) {
        // What was built isn't thrown away just because it couldn't be sent.
        keep = true;
        return report("blocked", "The job was built in Studio but couldn't be sent back: " + e.message, { missing: [{ what: "What was built in Studio", fix: "It's still on " + job.to + "'s computer, in " + copyFile(repo, job.id) }], problems: r.problems });
      }
      const left = await leftBehind(spot.work, repo, job.id);
      if (left.length) f.differences.push("Changed in Studio but not sent back: " + left.join(", "));
      for (const x of studio.skipped) f.differences.push("Not in the Studio copy the job used, because Tel Aviv can't put this kind of file there: " + x);
    }
    progress("Sending the result back");
    const env = { GIT_DIR: spot.gitDir, GIT_WORK_TREE: spot.work };
    const shot = await snapshot(spot.work, { base: job.commit, gitDir: spot.gitDir, message: "Result of Tel Aviv job " + job.id });
    const files = await changed(spot.store, job.commit, shot.commit);
    const more = { missing: f.missing, differences: f.differences, problems: r.problems, files };
    if (files.length) {
      const bad = await checkOutgoing(spot.work, job.commit, shot.commit, env);
      if (bad.length) return report("failed", "The job finished, but its files weren't sent because of: " + bad.join("; ") + ". They are still on " + job.to + "'s computer.", { ...more, files: [] });
      const to = "tel-aviv/job-" + job.id + "/result";
      // The work is done by now, so a moment without internet must not waste it.
      for (let tries = 0; ; tries++)
        try { await pushNew(spot.work, shot.commit, to, env); break; } catch (e) {
          if ((await git(spot.store, ["ls-remote", "origin", "refs/heads/" + to]).catch(() => "")).startsWith(shot.commit)) break;
          log("send", job.id, e.message);
          if (tries >= 20 || stop) return report("failed", "The job finished, but the result couldn't be sent. It's still on " + job.to + "'s computer, in " + spot.work + ".", { ...more, files: [] });
          progress("Done. Waiting for the internet to send it back");
          await wait(process.env.TEL_AVIV_TEST_API ? 300 : 15000);
        }
      more.commit = shot.commit;
    }
    // "Done" with something missing is not done.
    const blocked = f.status !== "done" || f.missing.length;
    return report(blocked ? "blocked" : "ready", f.summary, more);
  } catch (e) {
    log("job", job.id, e.stack);
    return report("failed", e instanceof Problem ? e.message : "Tel Aviv hit a problem: " + e.message);
  } finally {
    if ((studio && !studio.live) || pid) await closeCopy(repo, job.id, pid, keep).catch((e) => log("studio", e.message));
  }
}
export async function tidy(repo, job) {
  const store = place("repos", repo.replace("/", "__"));
  await git(store, ["worktree", "remove", "--force", join(place("jobs", job.id), "work")]).catch((e) => log("tidy", e.message));
}
