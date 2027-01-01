import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { rmSync } from "node:fs";
import { folder, newId, writeJson, log } from "./util.mjs";
import { plain, line } from "./scripts.mjs";

const open = new Set(), slots = [];
// Closing the Team window takes unanswered popups with it. A running job keeps its own.
export const closePopups = () => open.forEach((c) => c.kill());

const script = join(dirname(fileURLToPath(import.meta.url)), "popup.ps1");
// Shows a window and waits for a real click. There is no timer that answers for anyone.
export function popup(data) {
  const file = join(folder("tmp"), "popup-" + newId() + ".json");
  // Several at once step up the screen instead of hiding each other.
  const slot = [0, 1, 2, 3, 4].find((i) => !slots[i]) ?? 5;
  slots[slot] = true;
  const shown = Object.fromEntries(["body", "uses", "warn", "full"].filter((k) => data[k]).map((k) => [k, plain(data[k])]));
  writeJson(file, { ...data, ...shown, from: line(data.from || "", 120), title: line(data.title || "", 160), slot });
  return new Promise((resolve) => {
    let out = "", err = "";
    const child = spawn("powershell.exe", ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-File", script, "-Data", file, "-Owner", String(process.pid)], { windowsHide: true });
    if (!data.live) open.add(child);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => (err += e.message));
    child.on("close", () => {
      open.delete(child);
      slots[slot] = false;
      rmSync(file, { force: true });
      if (err) log("popup", err);
      resolve(data.buttons.some((b) => b.value === out) || out === "done" ? out : "later");
    });
  });
}
