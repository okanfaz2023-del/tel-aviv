// Runs one piece of Tel Aviv as a chosen person.
const url = (f) => new URL("../src/" + f, import.meta.url).href;
const [data, team, util, guard, gh, studio] = await Promise.all(["team-data.mjs", "team.mjs", "util.mjs", "guard.mjs", "github.mjs", "studio.mjs"].map((f) => import(url(f))));
const r = await new Function("data", "team", "util", "guard", "gh", "studio", "return (async () => {" + process.argv[2] + "})()")(data, team, util, guard, gh, studio).catch((e) => ({ error: e.message }));
console.log(JSON.stringify(r ?? null));
