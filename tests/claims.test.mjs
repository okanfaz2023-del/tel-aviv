import { test } from "node:test";
import assert from "node:assert/strict";
import { overlap } from "../src/jobs.mjs";
import { ask, path } from "./world.mjs";

test("however a part is written, it covers the files in it", () => {
  const yes = (a, b) => { assert.ok(overlap([a], [b]).length, a + " should cover " + b); assert.ok(overlap([b], [a]).length, b + " should cover " + a); };
  const no = (a, b) => { assert.ok(!overlap([a], [b]).length, a + " shouldn't touch " + b); assert.ok(!overlap([b], [a]).length, b + " shouldn't touch " + a); };
  for (const all of [".", "./", "/", "*", "**", "**/*", "./**", "\\", "src", "/src/", "./src", "SRC", "src/./", "src\\*.lua", "src/*", "src/**", "src/*.lua", "**/*.lua", "src/**/*.lua", "*.lua", "**/door.*", "src/d??r.lua", "src/{door,window}.lua", "src/[cd]oor.lua", "sr*", "game/../src", "**/src"]) yes(all, "src/door.lua");
  for (const other of ["sound", "srcs", "src/door", "src/window.lua", "src/*.png", "**/*.png", "*.md", "src/sub/*.lua", "sound/**", "src/door.luau"]) no(other, "src/door.lua");
  yes("**/*.lua", "src"); yes("src/*.lua", "src/d*"); yes("src/**", "src/ui/*.png"); yes("assets/**/*.png", "assets/ui"); yes("**/*.lua", "assets.v2");
  no("src/*.lua", "src/*.png"); no("src/**", "sound/**"); no("**/*.lua", "docs/readme.md");
  // Files that really exist, compared with what somebody claimed.
  assert.deepEqual(overlap(["docs/readme", "src/a.lua", "app/[id].tsx"], ["**/*.lua", "app/[id].tsx"], true), ["src/a.lua", "app/[id].tsx"]);
  const t = Date.now();
  overlap(["*a".repeat(500)], ["*b".repeat(500) + "c"]);
  assert.ok(Date.now() - t < 1000, "a silly pattern can't freeze anything");
});

test("claiming the whole project or a pattern really keeps others off it", async () => {
  for (const area of [".", "*", "src/*.lua", "**/*.lua", path("alice", "src")]) {
    const mine = await ask("alice", "claim", { title: "All", areas: [area] });
    assert.ok(mine.number, JSON.stringify(mine));
    const r = await ask("jake99", "claim", { title: "Door", areas: ["src/door.lua"] });
    assert.ok(r.error, area); assert.match(r.text, /already on that/);
    if (area === ".") assert.match(r.text, /alice has the whole project/);
    await ask("alice", "release", { number: mine.number });
  }
  assert.match((await ask("alice", "claim", { title: "Other", areas: ["C:\\somewhere\\else"] })).text, /isn't in this project/);
  assert.ok((await ask("jake99", "claim", { title: "Door", areas: ["src/door.lua"] })).number, "free again once released");
});
