/*
 * Decides what a run of .github/workflows/release-plugins.yaml does, and writes
 * it to the step output `mode`:
 *
 * - `version`: refresh the release pull request. A manual start on `main` with
 *   pending changeset files.
 * - `publish`: publish the plugins to npm. A push that merges the release pull
 *   request: it deletes changeset files and changes the version of a package
 *   that existed before, which is what `changeset version` does. Changeset
 *   files that are still pending do not matter: they came to `main` after the
 *   last refresh and belong to the next release.
 * - `nothing`: every other run.
 *
 * The answer depends on the event and its commits only, so a re-run of a failed
 * publish gives `publish` again. When git cannot compare the commits, the
 * script fails: `nothing` would lose a release without a trace.
 *
 * It uses Node.js built-ins only: the workflow runs it before it installs the
 * dependencies.
 *
 * Usage: node scripts/release-plugins-mode.mjs (in GitHub Actions)
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const RELEASE_REF = 'refs/heads/main';
const PACKAGE_JSON = /^(packages|plugins)\/[^/]+\/package\.json$/;

const isChangeset = file =>
  /^\.changeset\/[^/]+\.md$/.test(file) && file !== '.changeset/README.md';

/**
 * The mode of a run and the reason for it. `before` and `sha` are the commits
 * `main` pointed to before and after a push; a manual start has no `before`.
 */
export function decide({ eventName, ref, before, sha, cwd }) {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });

  if (eventName === 'workflow_dispatch') {
    if (ref !== RELEASE_REF) {
      throw new Error(`start this workflow on main, not on ${ref}`);
    }
    const pending = git('ls-tree', '-z', '--name-only', sha, '.changeset/')
      .split('\0')
      .filter(isChangeset);
    return pending.length > 0
      ? { mode: 'version', reason: `${pending.length} pending changeset(s)` }
      : { mode: 'nothing', reason: 'no pending changesets' };
  }

  if (eventName !== 'push') {
    throw new Error(`unexpected event ${eventName}`);
  }

  // `-z --name-status` prints status and path as alternating fields.
  const fields = git(
    'diff',
    '-z',
    '--no-renames',
    '--name-status',
    before,
    sha,
  ).split('\0');
  const filesWith = status =>
    fields.filter((_, i) => i % 2 === 1 && fields[i - 1] === status);

  const consumed = filesWith('D').filter(isChangeset);
  const versionAt = (commit, file) =>
    JSON.parse(git('show', `${commit}:${file}`)).version;
  const bumped = filesWith('M').filter(
    file =>
      PACKAGE_JSON.test(file) &&
      versionAt(before, file) !== versionAt(sha, file),
  );

  return consumed.length > 0 && bumped.length > 0
    ? {
        mode: 'publish',
        reason: `the push consumed ${consumed.length} changeset(s) and changed ${bumped.length} package version(s)`,
      }
    : {
        mode: 'nothing',
        reason: 'the push did not merge the release pull request',
      };
}

function main() {
  const { GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_OUTPUT } = process.env;
  const { mode, reason } = decide({
    eventName: GITHUB_EVENT_NAME,
    ref: process.env.GITHUB_REF,
    before: JSON.parse(fs.readFileSync(GITHUB_EVENT_PATH, 'utf8')).before,
    sha: process.env.GITHUB_SHA,
  });
  fs.appendFileSync(GITHUB_OUTPUT, `mode=${mode}\n`);
  console.log(`::notice title=release-plugins::${mode}: ${reason}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (error) {
    console.error(`::error title=release-plugins::${error.message}`);
    process.exit(1);
  }
}
