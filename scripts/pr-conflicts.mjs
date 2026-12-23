#!/usr/bin/env node
// Keeps the red `conflicts` label on the open pull requests that no longer
// merge into the base branch, and takes it off once they do. Reads GitHub's
// own answer through the API; nothing is checked out.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=typora/… [PR_NUMBER=12] node scripts/pr-conflicts.mjs
//
// Without PR_NUMBER it goes over every open pull request
// (.github/workflows/pr-conflicts.yml, after a push to main).

import { fileURLToPath } from "node:url";
import { gh, ghAll, repo, syncLabels } from "./review/github.mjs";

export const LABEL = "conflicts";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The labels a pull request should have of the one managed here, or null while GitHub has no answer. */
export function wanted(pr) {
  if (pr.state !== "open" || typeof pr.mergeable !== "boolean") return null;
  return pr.mergeable ? [] : [LABEL];
}

/** GitHub works out `mergeable` in the background: null until it is done. */
async function settled(number, tries = 10) {
  for (let i = 0; ; i++) {
    const pr = await gh(`/repos/${repo()}/pulls/${number}`);
    if (pr.state !== "open" || typeof pr.mergeable === "boolean" || i >= tries) return pr;
    await wait(3000);
  }
}

async function ensureLabel() {
  try {
    await gh(`/repos/${repo()}/labels/${LABEL}`);
  } catch (error) {
    if (!/HTTP 404/.test(error.message)) throw error;
    await gh(`/repos/${repo()}/labels`, { method: "POST", body: { name: LABEL, color: "d73a4a", description: "Does not merge into main; the author has to resolve conflicts" } });
  }
}

async function main() {
  const one = process.env.PR_NUMBER;
  if (one && !/^[1-9]\d*$/.test(one)) throw new Error("PR_NUMBER must be a pull request number.");
  const numbers = one ? [Number(one)] : (await ghAll(`/repos/${repo()}/pulls?state=open`)).map((pr) => pr.number);
  await ensureLabel();
  for (const number of numbers) {
    const pr = await settled(number);
    const labels = wanted(pr);
    if (labels) await syncLabels(number, pr.labels.map((l) => l.name), labels, (l) => l === LABEL);
    console.log(`#${number}: ${labels ? (labels.length ? "conflicts" : "merges") : "unknown, left as it is"}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main().catch((error) => {
    console.error(error.stack ?? error.message);
    process.exit(2);
  });
