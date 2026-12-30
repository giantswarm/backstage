/*
 * Tests of release-plugins-mode.mjs. Each one makes the push in a git
 * repository of its own and runs the script the way the workflow does.
 *
 * Usage: node --test scripts/release-plugins-mode.test.mjs
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(
  new URL('./release-plugins-mode.mjs', import.meta.url),
);

// A git hook (pre-push runs ci:lint) sets GIT_DIR and its kin, which would
// point git at this repository instead of the test's own.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('GIT')),
);

const pkg = version => JSON.stringify({ name: 'a', version });
const BASE = {
  '.changeset/README.md': 'readme',
  '.changeset/one.md': 'one',
  '.changeset/two.md': 'two',
  'package.json': pkg('1.0.0'),
  'plugins/a/package.json': pkg('1.0.0'),
};

/** Runs the script on a push from BASE to BASE plus `changes` (null deletes). */
function run(t, changes, event = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-plugins-mode-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  const git = (...args) =>
    execFileSync(
      'git',
      [
        ...['-c', 'user.name=t', '-c', 'user.email=t@example.com'],
        ...['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null'],
        ...args,
      ],
      { cwd: repo, env, encoding: 'utf8' },
    ).trim();
  const commit = files => {
    for (const [file, content] of Object.entries(files)) {
      const target = path.join(repo, file);
      if (content === null) {
        fs.rmSync(target);
      } else {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content);
      }
    }
    git('add', '--all');
    git('commit', '--quiet', '--message', 'test');
    return git('rev-parse', 'HEAD');
  };

  git('init', '--quiet');
  const before = commit(BASE);
  const sha = commit(changes);
  const eventPath = path.join(dir, 'event.json');
  const output = path.join(dir, 'output');
  fs.writeFileSync(
    eventPath,
    JSON.stringify(
      event.name === 'workflow_dispatch'
        ? {}
        : { before: event.before ?? before },
    ),
  );
  fs.writeFileSync(output, '');
  const { status, stderr } = spawnSync(process.execPath, [script], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...env,
      GITHUB_EVENT_NAME: event.name ?? 'push',
      GITHUB_EVENT_PATH: eventPath,
      GITHUB_OUTPUT: output,
      GITHUB_REF: event.ref ?? 'refs/heads/main',
      GITHUB_SHA: sha,
    },
  });
  return { status, stderr, output: fs.readFileSync(output, 'utf8') };
}

describe('a push', () => {
  for (const [name, mode, changes] of [
    [
      'publishes when it merges the release pull request',
      'publish',
      {
        '.changeset/one.md': null,
        '.changeset/two.md': null,
        'plugins/a/package.json': pkg('1.1.0'),
      },
    ],
    [
      'publishes when changesets newer than the last refresh are still pending',
      'publish',
      { '.changeset/one.md': null, 'plugins/a/package.json': pkg('1.1.0') },
    ],
    [
      'does nothing when it adds a changeset',
      'nothing',
      { '.changeset/three.md': 'three', 'plugins/a/index.ts': 'code' },
    ],
    [
      'does nothing when it deletes a changeset and edits a package.json without a new version',
      'nothing',
      {
        '.changeset/one.md': null,
        'plugins/a/package.json': JSON.stringify({
          name: 'a',
          version: '1.0.0',
          dependencies: { b: '2.0.0' },
        }),
      },
    ],
    [
      'does nothing when it changes a version by hand',
      'nothing',
      { 'plugins/a/package.json': pkg('1.1.0') },
    ],
    [
      'does nothing when it deletes a changeset and adds a package',
      'nothing',
      { '.changeset/one.md': null, 'plugins/b/package.json': pkg('0.1.0') },
    ],
  ]) {
    it(name, t => {
      const { status, stderr, output } = run(t, changes);
      assert.equal(status, 0, stderr);
      assert.equal(output, `mode=${mode}\n`);
    });
  }

  it('fails when git does not have the commit before the push', t => {
    const { status, output } = run(
      t,
      { 'plugins/a/index.ts': 'code' },
      { before: '1'.repeat(40) },
    );
    assert.equal(status, 1);
    assert.equal(output, '');
  });
});

describe('a manual start', () => {
  const manual = { name: 'workflow_dispatch' };

  it('versions when changesets are pending', t => {
    const { output } = run(t, { 'plugins/a/index.ts': 'code' }, manual);
    assert.equal(output, 'mode=version\n');
  });

  it('versions, and does not publish, on the merge of the release pull request', t => {
    const { output } = run(
      t,
      { '.changeset/one.md': null, 'plugins/a/package.json': pkg('1.1.0') },
      manual,
    );
    assert.equal(output, 'mode=version\n');
  });

  it('does nothing when only the README is in .changeset', t => {
    const { output } = run(
      t,
      { '.changeset/one.md': null, '.changeset/two.md': null },
      manual,
    );
    assert.equal(output, 'mode=nothing\n');
  });

  it('fails on another branch than main', t => {
    const { status, output } = run(
      t,
      { 'plugins/a/index.ts': 'code' },
      { ...manual, ref: 'refs/heads/topic' },
    );
    assert.equal(status, 1);
    assert.equal(output, '');
  });
});
