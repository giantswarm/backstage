/*
 * Decides what a run of .github/workflows/release-plugins.yaml does, and writes
 * it to the step output `mode`:
 *
 * - `version`: a manual start on `main`. Refresh the release pull request.
 * - `publish`: the push that merged the release pull request. Publish the
 *   plugins to npm. Changeset files that are still pending do not matter: they
 *   came to `main` after the last refresh and belong to the next release.
 * - `nothing`: every other push.
 *
 * GitHub says which pull request a push merged. The answer is the same on a
 * re-run, so a re-run of a failed publish publishes again. When GitHub names no
 * pull request, the script fails: `main` takes pull requests only, and
 * `nothing` would lose a release without a trace.
 *
 * It uses Node.js built-ins only: the workflow runs it before it installs the
 * dependencies.
 *
 * Usage: GITHUB_TOKEN=... node scripts/release-plugins-mode.mjs (in GitHub Actions)
 */

import fs from 'node:fs';

const MAIN = 'refs/heads/main';
const RELEASE_BRANCH = 'changeset-release/main';

const {
  GITHUB_API_URL,
  GITHUB_EVENT_NAME,
  GITHUB_OUTPUT,
  GITHUB_REF,
  GITHUB_REPOSITORY,
  GITHUB_SHA,
  GITHUB_TOKEN,
} = process.env;

/** The pull request whose merge made the pushed commit. */
async function mergedPullRequest() {
  const response = await fetch(
    `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/commits/${GITHUB_SHA}/pulls`,
    {
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${GITHUB_TOKEN}`,
      },
    },
  );
  if (!response.ok) {
    throw new Error(
      `GitHub answered ${response.status} for the pull request of ${GITHUB_SHA}; re-run this job`,
    );
  }
  const merged = (await response.json()).find(
    pull => pull.merged_at && pull.merge_commit_sha === GITHUB_SHA,
  );
  if (!merged) {
    throw new Error(
      `GitHub names no merged pull request for ${GITHUB_SHA}; re-run this job`,
    );
  }
  return merged;
}

async function decide() {
  if (GITHUB_EVENT_NAME === 'workflow_dispatch') {
    if (GITHUB_REF !== MAIN) {
      throw new Error(`start this workflow on main, not on ${GITHUB_REF}`);
    }
    return 'version';
  }
  const { head, user } = await mergedPullRequest();
  // A fork can have a branch with the same name, and a person can open a pull
  // request from the release branch. The type and not the name of the author: a
  // renamed release bot must still publish.
  return head.ref === RELEASE_BRANCH &&
    head.repo?.full_name === GITHUB_REPOSITORY &&
    user.type === 'Bot'
    ? 'publish'
    : 'nothing';
}

try {
  const mode = await decide();
  fs.appendFileSync(GITHUB_OUTPUT, `mode=${mode}\n`);
  console.log(`release-plugins-mode: ${mode}`);
} catch (error) {
  console.error(`::error title=release-plugins-mode::${error.message}`);
  process.exitCode = 1;
}
