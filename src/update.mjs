// Finds and installs new versions of Tel Aviv. Nothing is installed without a click,
// and only what the owner of this project on GitHub has put there.
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { need, place, folder, readJson } from "./util.mjs";
import * as gh from "./github.mjs";
import { git, isSha } from "./git.mjs";

const source = "okanfaz2023-del/tel-aviv", url = process.env.TEL_AVIV_TEST_APP || "https://github.com/" + source + ".git";
const installed = () => readJson(join(dirname(dirname(fileURLToPath(import.meta.url))), "installed.json"), {}).commit;

// The new version and what changed in it, or null. Changes to the readme or tests don't count.
export async function newer() {
  const now = installed();
  if (!isSha(now) || (process.env.TEL_AVIV_TEST_API && !process.env.TEL_AVIV_TEST_APP)) return null;
  const r = await gh.call("GET", "/repos/" + source + "/compare/" + now + "...main", null, { missing: null });
  if (r?.status !== "ahead" || !r.files?.some((f) => /^(src\/|package\.json$)/.test(f.filename))) return null;
  return { commit: r.commits.at(-1).sha, news: r.commits.map((c) => c.commit.message.split("\n")[0]).slice(-5).reverse() };
}

// Downloads exactly the version that was shown, then hands over to its own installer, which
// checks that it starts before swapping it in. This window closes and comes back.
export async function update(commit) {
  need(isSha(commit), "That version can't be found.");
  const dir = place("update");
  rmSync(dir, { recursive: true, force: true });
  await git(folder(), ["clone", "--quiet", "--no-checkout", url, dir]);
  need(!(await git(dir, ["merge-base", "--is-ancestor", commit, "origin/main"], { ok: [0, 1, 128], raw: true })).code, "That version isn't there any more. Nothing was changed.");
  await git(dir, ["checkout", "--quiet", "--detach", commit]);
  return spawn(process.execPath, [join(dir, "src", "setup.mjs"), "--update"], { cwd: folder("neutral"), detached: true, stdio: "ignore", windowsHide: true });
}
