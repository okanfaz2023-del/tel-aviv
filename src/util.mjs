import { homedir } from "node:os";
import { join } from "node:path";
import { mkdirSync, readFileSync, writeFileSync, renameSync, appendFileSync, statSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";

export const version = "0.1.0";
// Kept in the user's own folder, not AppData. Windows gives Claude and Codex a
// private copy of AppData, so files saved there would not be seen by both.
export const home = process.env.TEL_AVIV_HOME || join(homedir(), ".tel-aviv");
export const place = (...parts) => join(home, ...parts);
export function folder(...parts) {
  const dir = place(...parts);
  mkdirSync(dir, { recursive: true });
  return dir;
}

// A problem the person can act on. Its text is shown to them as it is.
export class Problem extends Error {}
export const need = (ok, text) => {
  if (!ok) throw new Problem(text);
};

export const newId = () => randomBytes(5).toString("hex");
export const sha256 = (text) => createHash("sha256").update(text).digest("hex");

export function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}
export function writeJson(file, data) {
  mkdirSync(join(file, ".."), { recursive: true });
  const temp = file + "." + newId();
  writeFileSync(temp, JSON.stringify(data, null, 2));
  renameSync(temp, file);
}

export const config = () => readJson(place("config.json"), { projects: {} });
export function saveProject(repo, path) {
  const data = config();
  data.projects ||= {};
  data.projects[repo] = { folder: path };
  writeJson(place("config.json"), data);
}

export function log(...parts) {
  try {
    const file = join(folder(), "tel-aviv.log");
    try {
      if (statSync(file).size > 2_000_000) renameSync(file, file + ".old");
    } catch {}
    appendFileSync(file, new Date().toISOString() + " " + parts.map(String).join(" ") + "\n");
  } catch {}
}
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Things the user has dealt with, so the Team window stops listing them.
export const hide = (key, state) => writeJson(place("hidden.json"), { ...readJson(place("hidden.json"), {}), [key]: state });
