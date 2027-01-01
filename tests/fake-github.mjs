// A small pretend GitHub that only this computer can reach.
import { createServer } from "node:http";
import { createHash } from "node:crypto";
// Joins two versions the way GitHub's merge button does, or refuses if they clash.
export const mergeLikeGitHub = (run) => async (p) => {
  const main = run("rev-parse", "refs/heads/" + p.base.ref), head = run("rev-parse", "refs/heads/" + p.head.ref);
  let tree;
  try { tree = run("merge-tree", "--write-tree", main, head).split("\n")[0]; } catch { return false; }
  run("update-ref", "refs/heads/" + p.base.ref, (p.merge_commit_sha = run("commit-tree", tree, "-p", main, "-p", head, "-m", "Merge")), main);
  return true;
};
export function fakeGitHub(people) {
  const db = { issues: [], comments: {}, pulls: [], log: [], unchanged: 0, busy: 0, rule: "", activity: [] };
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {};
    const who = (req.headers.authorization || "").replace("Bearer ", "");
    const url = new URL(req.url, "http://x"), path = url.pathname.replace("/repos/team/other", "/repos/team/game");
    const send = (x, status = 200) => {
      const text = JSON.stringify(x), etag = '"' + createHash("sha1").update(text).digest("hex") + '"';
      if (req.method === "GET" && req.headers["if-none-match"] === etag) { db.unchanged++; res.writeHead(304); return res.end(); }
      res.writeHead(status, { "content-type": "application/json", etag }); res.end(text);
    };
    if (!people.includes(who)) return send({ message: "Bad credentials" }, 401);
    if (req.method !== "GET" && path !== "/graphql") db.log.push(req.method + " " + path);
    if (path === "/user") return send({ login: who });
    if (path === "/repos/owner/real") return send({ full_name: "owner/real", private: true, default_branch: "main", permissions: { push: who === people[0], admin: who === people[0] } }, who === people[0] ? 200 : 404);
    if (path === "/repos/owner/real/collaborators") return send([people[0], ...(db.realPeople || [])].map((login) => ({ login, permissions: { push: true, admin: login === people[0] } })));
    if (path.startsWith("/repos/owner/real")) return send({ message: "Not Found" }, 404);
    if (path === "/user/repos") return send((db.made = { full_name: "team/game", ...body }), 201);
    const asked = /^\/repos\/team\/game\/collaborators\/(.+)$/.exec(path);
    if (asked && req.method === "PUT") { (db.invited ||= []).push(asked[1]); return send({}, 201); }
    if (path.includes("/tel-aviv/compare/")) { const r = db.compare?.(path.split("/compare/")[1]); return r ? send(r) : send({ message: "Not Found" }, 404); }
    if (path === "/user/repository_invitations") return send((db.waiting || []).filter((i) => i.for === who));
    if (path.startsWith("/user/repository_invitations/")) { db.waiting = db.waiting.filter((i) => i.for !== who || String(i.id) !== path.split("/").pop()); return send(null, 200); }
    if (path === "/repos/team/game" && (db.waiting || []).some((i) => i.for === who)) return send({ message: "Not Found" }, 404);
    if (path === "/repos/team/game") return send({ private: true, default_branch: "main", permissions: { push: true } });
    if (path.endsWith("/collaborators")) return send(people.map((login) => ({ login, permissions: { push: true, admin: !db.admins || db.admins.includes(login) } })));
    if (path.endsWith("/issues") && req.method === "POST") {
      const i = { number: db.issues.length + 1, state: "open", title: body.title, body: body.body, user: { login: who }, labels: body.labels.map((name) => ({ name })), html_url: "https://github.test/" + (db.issues.length + 1), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), edited: false };
      db.issues.push(i);
      db.afterAdd?.(i);
      return send(i, 201);
    }
    if (path.endsWith("/issues")) {
      const label = url.searchParams.get("labels"), state = url.searchParams.get("state"), since = url.searchParams.get("since");
      return send(db.issues.filter((i) => i.labels.some((l) => l.name === label) && (state === "all" || i.state === state) && (!since || i.updated_at >= since)).reverse());
    }
    const m = /\/issues\/(\d+)(\/comments)?$/.exec(path);
    if (m?.[2]) {
      const rows = (db.comments[m[1]] ||= []);
      if (req.method === "GET") return send(rows);
      rows.push({ user: { login: who }, body: body.body });
      return send(rows.at(-1), 201);
    }
    if (m && req.method === "GET") return db.issues[m[1] - 1] ? send(db.issues[m[1] - 1]) : send({ message: "Not Found" }, 404);
    if (m && req.method === "PATCH") {
      const i = db.issues[m[1] - 1];
      if (body.body !== undefined) { i.body = body.body; i.edited = true; }
      if (body.state) { i.state = body.state; i.closed_at = new Date().toISOString(); }
      if (body.labels) i.labels = body.labels.map((name) => ({ name }));
      i.updated_at = new Date().toISOString();
      return send(i);
    }
    if (path === "/graphql") {
      const i = db.issues[body.variables.i - 1];
      return send({ data: { repository: { issue: i && { number: i.number, state: i.state.toUpperCase(), body: i.body, url: i.html_url, lastEditedAt: i.edited ? i.updated_at : null, author: i.user, labels: { nodes: i.labels } } } } });
    }
    if (path.endsWith("/pulls") && req.method === "GET") return send(db.pulls);
    if (path.endsWith("/files")) return send(db.pulls[path.split("/").at(-2) - 1001].files);
    if (path.endsWith("/commits")) return send(db.commits());
    if (path.endsWith("/pulls")) { db.pulls.push({ ...body, number: db.pulls.length + 1001, user: { login: who }, created_at: new Date().toISOString(), merged_at: null, base: { ref: body.base }, html_url: "https://github.test/pull/" + (db.pulls.length + 1001), ...db.describe(body.head) }); return send(db.pulls.at(-1), 201); }
    const merge = /\/pulls\/(\d+)\/merge$/.exec(path);
    if (merge) { if (db.busy-- > 0) return send({ message: "Base branch was modified. Review and try the merge again." }, 405); if (db.rule) return send({ message: db.rule }, 405); if ((await db.merge(db.pulls[merge[1] - 1001])) === false) return send({ message: "Pull Request is not mergeable" }, 405); Object.assign(db.pulls[merge[1] - 1001], { merged_at: new Date().toISOString(), state: "closed" }); db.did?.(who, "pr_merge"); return send({ merged: true }); }
    if (path.endsWith("/activity")) return send(db.activity.slice(0, 100));
    const pull = /\/pulls\/(\d+)$/.exec(path);
    if (pull && req.method === "GET") return send(db.pulls[pull[1] - 1001]);
    if (pull && req.method === "PATCH") return send(Object.assign(db.pulls[pull[1] - 1001], { state: body.state }));
    send({ message: "Not Found" }, 404);
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ db, server, url: "http://127.0.0.1:" + server.address().port })));
}
