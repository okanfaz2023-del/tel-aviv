// Stops passwords and keys from leaving the computer. Only clear matches count,
// because normal game code is full of words like "token" and "password".
const names =
  /(?:^|\/)(?:\.env(?:\.[^/]*)?|\.dev\.vars|\.npmrc|\.netrc|\.pypirc|\.git-credentials|auth\.json|\.credentials\.json|credentials\.json|id_(?:rsa|dsa|ecdsa|ed25519)|\.ssh\/.*|\.aws\/.*)$|\.(?:kdbx|p12|pfx|jks|pem|ppk)$/i;
const examples = /(?:^|\/)\.env\.(?:example|sample|template)$/i;
const keys =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----\s*[A-Za-z0-9+/=]{20}|github_pat_\w{30,}|\bgh[pousr]_[A-Za-z0-9]{30,}|\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}|\bxox[baprs]-[A-Za-z0-9-]{20,}|\bAKIA[0-9A-Z]{16}\b|\bglpat-[\w-]{20,}|\bAIza[\w-]{35}\b|\beyJ[\w-]{20,}\.[\w-]{20,}\.[\w-]{20,}|_\|WARNING:-DO-NOT-SHARE-THIS/;

export const secretName = (path) => names.test(path) && !examples.test(path);
export const secretText = (text) => keys.test(text);
// GitHub refuses anything larger than this.
export const maxFile = 100 * 1024 * 1024;
