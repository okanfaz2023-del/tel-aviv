// The one MCP that both Claude and Codex use. It talks over standard input and output.
import { createInterface } from "node:readline";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { existsSync, readFileSync, statSync } from "node:fs";
import { version, Problem, log, home, place, readJson, writeJson, hide } from "./util.mjs";
import * as gh from "./github.mjs";
import { project } from "./git.mjs";
import { ping, isOn } from "./agent.mjs";
import * as jobs from "./jobs.mjs";
import * as work from "./work.mjs";
import { shareProject } from "./guard.mjs";
import * as studio from "./studio.mjs";
import { hasStudio } from "./studio.mjs";
import { restore } from "./net.mjs";

// Every word here and below is read by the AI in each chat, so it stays short.
const instructions = `Tel Aviv lets a small team work on one project, each from their own Claude or Codex. Use it only in a project connected to it, or when the user asks. Don't check or report as you go: that wastes their usage.

Sending work: when the user says something like "send this part to Jake's Codex", work out which part they mean and write the job yourself with send_job. The other side can't see this chat, so include all it needs: goal, decisions, what was tried, exact files, style, sizes, names and what not to touch.

The job must come out as if the user had carried on here. List connected tools it needs in "tools", programs in "apps", and in "differences" anything that won't be the same there: skill, tool, sign-in, setting, unsaved file, open program or model. Never hide a gap or work around one. If send_job says something is missing or different, tell the user plainly and help fix it.

Not breaking each other's work: before the first change in a piece of work, call claim once for the folders or files it touches. It also brings in the team's latest version. If someone else has them, stop and tell the user. Don't touch files it lists in leave_alone. Give separate jobs parts that don't overlap.

Results: right after send_job, call wait_for_job, so the user never has to wake you. Answers can also carry "news" about finished jobs. Show the result here with links to the files in "open", check it, and mention every difference, problem or missing item. use_result puts it in their project. When a piece of work is finished and you've checked it works, call share_work straight away without asking. It goes on its own branch and into the project, or waits for the owner's OK if they want that. Don't share half-finished or broken work, and never push or make branches yourself. Bring good job results in the same way, without asking. If changes clash, combine both people's work yourself with get_latest. Never drop anyone's.

Only people approve, by clicking: Run for a job, add it for a teammate's work. Never click those, merge or push yourself, or get around them any other way. Use plain words with the user, not git terms.`;

// Only people who have Roblox Studio get this part, so nobody else's usage goes on it.
const roblox = `

Roblox: call studio_open before using Studio and after get_latest, and work only in the game it names. If it says live, follow its rules instead of these. Otherwise everyone builds in their own copy. Never change, save or push to the real game, even if the project's notes say to. Scripts are edited in the project's files, then studio_open again to try them. Claim things built in Studio as studio/Workspace/Map/Tower.rbxm. Save them with studio_save before share_work, in small parts so others can build beside them. Two versions of one part can't be combined: ask whose to keep.`;

const str = (description) => ({ type: "string", description });
const strs = (description) => ({ type: "array", items: { type: "string" }, description });
const dir = str("Full path of the project folder you are working in.");
const num = (description) => ({ type: "integer", description });
const tool = (name, description, properties, required, run, hints = {}) => ({ name, description, run, inputSchema: { type: "object", properties, required, additionalProperties: false }, annotations: { destructiveHint: false, ...hints } });
const read = { readOnlyHint: true };

export const tools = [
  tool("connect_project", "Set up a project on this computer. Links an existing folder, or downloads the project from GitHub. Opens GitHub's sign-in window if needed.", { folder: str("Full path of the project folder. If it's new, the project is downloaded there."), repo: str("GitHub project as owner/name. Leave out if the folder is linked, or to find the user's invitation."), name: str("What teammates call this person, such as Jake.") }, [], work.connect),
  tool("share_project", "Invite friends to a separate private team copy of a project the user owns. Nobody gets access to the real project. Only when the user asks.", { folder: dir, people: strs("GitHub names to invite.") }, ["folder", "people"], (a) => shareProject(a.folder, a)),
  tool("overview", "See the team, what each computer can do, who is working on what, and recent jobs. Not for routine checks.", { folder: dir }, ["folder"], (a) => work.overview(a.folder), read),
  tool("claim", "Call once before the first change. Keeps others off those folders or files. Fails if someone already has them.", { folder: dir, title: str("What is being worked on."), areas: strs("Folders or files, relative to the project.") }, ["folder", "title", "areas"], async (a) => {
    const r = await work.start(a.folder, a);
    // The window is what notices clashes, so it's opened, visibly, when work starts.
    if (!process.env.TEL_AVIV_TEST_API && !(await isOn())) openTeam();
    return hasStudio() ? { ...r, roblox: await studio.whereTo(a.folder) } : r;
  }),
  tool("release", "Give up a claim. For finished work, share_work ends it.", { folder: dir, number: num("The claim's number.") }, ["folder", "number"], (a) => work.finish(a.folder, a.number)),
  tool("send_job", "Send part of the work to a teammate's Claude or Codex. It runs on their computer and account after they click Run once. Includes the user's unfinished files. Checks first that their computer has the tools.", {
    folder: dir, to: str("Who should run it: their name or GitHub name."),
    ai: { type: "string", enum: ["codex", "claude", "either"], description: "Which app runs it. Use either if the user didn't say." },
    title: str("Short title."), summary: str("One or two sentences the teammate reads before clicking Run. Be honest about what it will do on their computer."),
    instructions: str("The full job, complete enough to do without this chat."), done_when: str("How to tell it's finished."),
    background: strs("Decisions and facts from the chat that matter."), tried: strs("What was tried and how it went."),
    areas: strs("Folders or files the job will change, relative to the project."), avoid: strs("What it must not touch."),
    files: strs("Full paths of extra files it needs that aren't in the project, or that the project ignores."),
    tools: strs("Every connected tool (MCP) needed, such as blender. Empty if none."), apps: strs("Programs that must be installed, such as Blender. Empty if none."),
    differences: strs("Everything that would not be the same as continuing in this chat. Empty only if you checked and there is nothing."),
    differences_accepted: { type: "boolean", description: "True only after the user was told about the differences and said that's okay." },
    leave_out: strs("Files to leave out because they can't go to GitHub and the job doesn't need them."),
  }, ["folder", "to", "ai", "title", "summary", "instructions", "done_when", "areas", "tools", "apps", "differences"], (a) => jobs.send(a.folder, a)),
  tool("open_team_window", "Open the Team window and bring back any job waiting for the user's OK.", {}, [], async () => (await ping(), { opened: openTeam() })),
  tool("get_result", "See how a job is going. If it finished, this puts its files in a separate preview folder. Doesn't change the project.", { folder: dir, job: num("The job's number.") }, ["folder", "job"], (a) => work.getResult(a.folder, a.job)),
  tool("wait_for_job", "Call right after send_job. Waits without using any usage until a job is finished or needs something, and gives its result like get_result.", { folder: dir, jobs: { type: "array", items: { type: "integer" }, description: "Every job you still wait for." } }, ["folder", "jobs"], (a, c) => work.waitForJob(a.folder, a.jobs, c)),
  tool("use_result", "Put a finished job's files into the user's project, combined with their own work. Changes nothing if they clash.", { folder: dir, job: num("The job's number.") }, ["folder", "job"], (a) => work.useResult(a.folder, a.job)),
  tool("cancel_job", "Cancel a job the user sent, if it hasn't started.", { folder: dir, job: num("The job's number.") }, ["folder", "job"], async (a) => (await jobs.cancel(a.folder, a.job), { cancelled: true })),
  tool("share_work", "Send the user's finished work to the project, on its own branch, checked against the latest version.", { folder: dir, title: str("Short title."), summary: str("What it does, in plain words. The owner decides by this."), add_to_main: { type: "boolean", description: "Leave out normally. False only if the user wants it kept out of the project for now." }, leave_out: strs("Files to leave out.") }, ["folder", "title"], async (a) => {
    const r = await work.shareWork(a.folder, a), { root, repo } = await project(a.folder), left = hasStudio() ? await studio.leftBehind(root, repo) : [];
    return left.length ? { ...r, only_in_studio: left, tell_the_user: "These are in the Studio copy but not in the project, so the team doesn't have them. Save them with studio_save and share again if they belong in it." } : r;
  }),
  tool("undo_work", "Take one merged piece of work back out of the project and keep everything added since. Only when the user asks.", { folder: dir, title: str("Title of the work to take out.") }, ["folder", "title"], (a) => work.undoWork(a.folder, a), { destructiveHint: true }),
  tool("get_latest", "Bring the team's latest version into the user's folder, keeping their unfinished work. If they clash, nothing changes and it gives both versions to combine.", { folder: dir, combined: strs("After a clash: files that now hold both people's changes."), version: str("After a clash: the version it gave.") }, ["folder"], (a) => work.getLatest(a.folder, a)),
  ...(hasStudio() ? [
    tool("studio_open", "Open the user's own copy of the Roblox game in Studio, or update it, with the project's latest scripts and parts. Or says which live game to use.", { folder: dir, go_live: { type: "boolean", description: "Only if the owner asks. True: everyone builds live in the Roblox game open in Studio, once the owner clicks yes. False: back to own copies." } }, ["folder"], (a) => studio.openFor(a.folder, a)),
    tool("studio_put_back", "Live games only, when the user asks: put things in the game back how they were, from this computer's automatic copies. Nothing else changes.", { folder: dir, parts: strs("Like Workspace/Map/Tower."), minutes_ago: num("How far back. Leave out for the version before the last change.") }, ["folder", "parts"], (a) => restore(a.folder, a)),
    tool("studio_save", "Save things built in the user's Studio copy as project files.", { folder: dir, parts: strs("Where they are in the game, like Workspace/Map/Tower."), from_real_game: { type: "boolean", description: "True to read them from the owner's open real game instead, to get existing maps into the project. Doesn't change the game." } }, ["folder", "parts"], (a) => studio.saveFor(a.folder, a)),
    tool("studio_to_game", "Owner only, and only when asked: put the team's approved version into the real game open in Studio. The user confirms with a click. Doesn't publish.", { folder: dir }, ["folder"], (a) => studio.toGame(a.folder)),
  ] : []),
];

function openTeam() {
  spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "team.mjs")], { cwd: home, detached: true, stdio: "ignore", windowsHide: true }).on("error", (e) => log("team", e.message)).unref();
  return true;
}

// Each answer also carries word of jobs that finished since the last one.
async function news(path) {
  const { repo } = await project(path);
  const me = await gh.me(), file = place("news.json"), told = readJson(file, {}), out = [];
  for (const i of await gh.recent(repo, "issues", "state=all&sort=updated&labels=" + jobs.label.job)) {
    const state = jobs.stateOf(i.labels), key = repo + "#" + i.number;
    if (i.user.login !== me || !["ready", "blocked", "failed", "declined", "setup"].includes(state) || told[key] === state) continue;
    told[key] = state;
    const job = jobs.unpack("job", i.body);
    if (job && !(state === "ready" && i.state === "closed")) out.push({ job: i.number, title: job.title, from: job.to, meaning: jobs.states[state], next: "Use get_result and tell the user." });
  }
  if (out.length) writeJson(file, told);
  return out;
}
const markTold = (r, repo) => {
  if (!r?.job || !r?.state) return;
  // A problem the user has now been told about no longer needs them in the Team window.
  if (["blocked", "failed", "declined"].includes(r.state)) hide(repo + "#" + r.job, r.state);
  writeJson(place("news.json"), { ...readJson(place("news.json"), {}), [repo + "#" + r.job]: r.state });
};

// Lets the AI see pictures from a result instead of only their names.
function pictures(r) {
  const types = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };
  return (r?.open || []).filter((f) => types[f.split(".").pop().toLowerCase()] && existsSync(f) && statSync(f).size < 700000).slice(0, 4)
    .map((f) => ({ type: "image", data: readFileSync(f).toString("base64"), mimeType: types[f.split(".").pop().toLowerCase()] }));
}

const gives = (t) => ["get_result", "wait_for_job"].includes(t.name);
export async function handle(m, c) {
  if (m.method === "initialize") return { protocolVersion: ["2025-06-18", "2025-03-26", "2024-11-05"].includes(m.params?.protocolVersion) ? m.params.protocolVersion : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "telaviv", title: "Tel Aviv", version }, instructions: instructions + (hasStudio() ? roblox : "") };
  if (m.method === "ping") return {};
  if (m.method === "tools/list") return { tools: tools.map(({ run, ...t }) => t) };
  if (m.method === "tools/call") {
    const t = tools.find((x) => x.name === m.params?.name);
    const say = (text, isError = false) => ({ content: [{ type: "text", text }], isError });
    if (!t) return say("There's no tool with that name.", true);
    const args = m.params.arguments || {};
    const lost = t.inputSchema.required.filter((k) => args[k] === undefined);
    if (lost.length) return say("Missing: " + lost.join(", ") + ".", true);
    try {
      const r = await t.run(args, c);
      if (args.folder) {
        if (gives(t)) markTold(r, (await project(args.folder)).repo);
        const fresh = await news(args.folder).catch(() => []);
        if (fresh.length) r.news = fresh;
      }
      const answer = say(JSON.stringify(r), r?.sent === false);
      if (gives(t)) answer.content.push(...pictures(r));
      return answer;
    } catch (e) {
      if (!(e instanceof Problem)) log(t.name, e.stack);
      return say(e instanceof Problem ? e.message : "Tel Aviv hit a problem: " + e.message, true);
    }
  }
  throw Object.assign(new Error("Unknown method"), { code: -32601 });
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].toLowerCase()) {
  const write = (x) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...x }) + "\n");
  let open = 0, ended = false;
  const waits = new Map(), asked = new Set();
  const leave = () => ended && !open && process.exit(0);
  createInterface({ input: process.stdin }).on("line", async (line) => {
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return write({ id: null, error: { code: -32700, message: "Can't read that message." } });
    }
    if (m.method === "notifications/cancelled") waits.get(m.params?.requestId)?.abort();
    if (m.id === undefined) return;
    open++;
    const stop = new AbortController(), token = m.params?._meta?.progressToken;
    let n = 0, last = Date.now();
    waits.set(m.id, stop);
    if (m.params?.name === "wait_for_job") asked.add(m.id);
    // Apps give up on a tool that stays quiet too long, so a long wait says now and then that it's alive.
    const tick = () => { if (token !== undefined && Date.now() - last > (process.env.TEL_AVIV_TEST_API ? 400 : 20000)) { last = Date.now(); write({ method: "notifications/progress", params: { progressToken: token, progress: ++n, message: "Waiting for the job" } }); } };
    try {
      const result = await handle(m, { signal: stop.signal, tick });
      if (!stop.signal.aborted) write({ id: m.id, result });
    } catch (e) {
      write({ id: m.id, error: { code: e.code || -32603, message: e.message } });
    }
    waits.delete(m.id);
    open--;
    leave();
  }).on("close", () => {
    ended = true;
    // The app that was waiting is gone.
    for (const [id, w] of waits) if (asked.has(id)) w.abort();
    leave();
  });
}
