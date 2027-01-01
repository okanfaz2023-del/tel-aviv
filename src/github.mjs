import { git } from "./git.mjs";
import { Problem, need, folder } from "./util.mjs";

// The address can only be changed to this same computer, for tests.
const test = process.env.TEL_AVIV_TEST_API;
const api = test && /^http:\/\/127\.0\.0\.1:\d+$/.test(test) ? test : "https://api.github.com";
let token;
const saved = new Map();

// Borrows the GitHub sign-in Git already has. It stays in memory and is never saved or logged.
async function signIn(login) {
  if (api === test) return process.env.TEL_AVIV_TEST_USER;
  if (token) return token;
  const text = await git(folder(), ["credential", "fill"], { input: "protocol=https\nhost=github.com\n\n", login }).catch(() => "");
  token = /^password=(.+)$/m.exec(text)?.[1];
  need(token, "You're not signed in to GitHub on this computer. Use connect_project and sign in when the GitHub window opens.");
  return token;
}

export async function call(method, path, body, { login = false, missing } = {}) {
  const key = await signIn(login);
  const old = method === "GET" ? saved.get(path) : undefined;
  let res;
  try {
    res = await fetch(api + path, {
      method,
      headers: {
        authorization: "Bearer " + key,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "tel-aviv",
        ...(old ? { "if-none-match": old.etag } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new Problem("Can't reach GitHub. Check the internet connection and try again.");
  }
  if (res.status === 304 && old) return structuredClone(old.data);
  if (res.status === 404 && missing !== undefined) return missing;
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.ok) {
    const etag = res.headers.get("etag");
    if (method === "GET" && etag && !/[?&]since=/.test(path)) {
      if (saved.size > 300) saved.clear();
      saved.set(path, { etag, data: structuredClone(data) });
    }
    return data;
  }
  if (res.status === 401) {
    token = undefined;
    throw new Problem("GitHub didn't accept the sign-in on this computer. Use connect_project to sign in again.");
  }
  const error = new Problem(
    res.status === 404 ? "GitHub can't find that, or your account doesn't have access to it."
      : res.status === 403 || res.status === 429 ? "GitHub said no: " + (data?.message || "access denied or too many requests") + "."
        : "GitHub couldn't do that: " + (data?.message || "error " + res.status) + ".");
  error.status = res.status;
  throw error;
}

let user;
export const me = async (options) => (user ||= (await call("GET", "/user", null, options)).login);
const at = (repo) => "/repos/" + repo;
export const repoInfo = (repo, options) => call("GET", at(repo), null, options);

async function pages(path) {
  const all = [];
  for (let page = 1; page <= 10; page++) {
    const rows = await call("GET", path + (path.includes("?") ? "&" : "?") + "per_page=100&page=" + page);
    all.push(...rows);
    if (rows.length < 100) break;
  }
  return all;
}
export const people = async (repo) =>
  (await pages(at(repo) + "/collaborators")).filter((p) => p.permissions?.push).map((p) => p.login);
export const admins = async (repo) => (await pages(at(repo) + "/collaborators")).filter((p) => p.permissions?.admin).map((p) => p.login);
export const issues = (repo, label, state = "open") =>
  pages(at(repo) + "/issues?state=" + state + "&labels=" + encodeURIComponent(label));
export const recent = (repo, kind, query) => call("GET", at(repo) + "/" + kind + "?per_page=40&" + query);
export const pullFiles = (repo, number) => pages(at(repo) + "/pulls/" + number + "/files");
export const pull = (repo, number) => call("GET", at(repo) + "/pulls/" + number);
export const addRepo = (data) => call("POST", "/user/repos", data);
export const invite = (repo, login) => call("PUT", at(repo) + "/collaborators/" + encodeURIComponent(login), { permission: "push" });
export const invitations = () => call("GET", "/user/repository_invitations?per_page=100");
export const accept = (id) => call("PATCH", "/user/repository_invitations/" + id);
export const activity = (repo, branch) => call("GET", at(repo) + "/activity?per_page=100&ref=" + encodeURIComponent("refs/heads/" + branch));
export const comments = (repo, number) => pages(at(repo) + "/issues/" + number + "/comments");
export const addIssue = (repo, data) => call("POST", at(repo) + "/issues", data);
export const editIssue = (repo, number, data) => call("PATCH", at(repo) + "/issues/" + number, data);
export const comment = (repo, number, body) => call("POST", at(repo) + "/issues/" + number + "/comments", { body });
export const addPull = (repo, data) => call("POST", at(repo) + "/pulls", data);
export const closePull = (repo, number) => call("PATCH", at(repo) + "/pulls/" + number, { state: "closed" });
export const mergePull = (repo, number, sha) => call("PUT", at(repo) + "/pulls/" + number + "/merge", { sha, merge_method: "merge" });

// Reads one issue, including whether anyone changed its text after it was sent.
export async function issue(repo, number) {
  const [owner, name] = repo.split("/");
  const r = await call("POST", "/graphql", {
    query: "query($o:String!,$n:String!,$i:Int!){repository(owner:$o,name:$n){issue(number:$i){number state body url lastEditedAt author{login} labels(first:30){nodes{name}}}}}",
    variables: { o: owner, n: name, i: number },
  });
  const x = r?.data?.repository?.issue;
  need(x, "GitHub can't find that job.");
  return { number: x.number, state: x.state.toLowerCase(), body: x.body, url: x.url, edited: !!x.lastEditedAt, author: x.author?.login, labels: x.labels.nodes.map((l) => l.name) };
}
