/*
 * Tests of release-plugins-mode.mjs. Each one runs the script the way the
 * workflow does, against a local stand-in for the GitHub API.
 *
 * Usage: node --test scripts/release-plugins-mode.test.mjs
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(
  new URL('./release-plugins-mode.mjs', import.meta.url),
);
const workflow = fileURLToPath(
  new URL('../.github/workflows/release-plugins.yaml', import.meta.url),
);
const REPO = 'giantswarm/backstage';
const SHA = 'a'.repeat(40);

const pull = (ref, changes = {}) => ({
  merged_at: '2026-11-06T08:56:44Z',
  merge_commit_sha: SHA,
  user: { type: 'Bot' },
  head: { ref, repo: { full_name: REPO } },
  ...changes,
});

/** Runs the script; the API answers `pulls` for the pushed commit. */
async function run(t, { pulls = [], status = 200, ...env }) {
  const server = http.createServer((request, response) => {
    const known = request.url === `/repos/${REPO}/commits/${SHA}/pulls`;
    response.writeHead(known ? status : 404);
    response.end(JSON.stringify(known ? pulls : {}));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-plugins-mode-'));
  t.after(() => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const output = path.join(dir, 'output');
  fs.writeFileSync(output, '');
  const child = spawn(process.execPath, [script], {
    stdio: 'ignore',
    env: {
      ...process.env,
      GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
      GITHUB_EVENT_NAME: 'push',
      GITHUB_OUTPUT: output,
      GITHUB_REF: 'refs/heads/main',
      GITHUB_REPOSITORY: REPO,
      GITHUB_SHA: SHA,
      GITHUB_TOKEN: 'test',
      ...env,
    },
  });
  const [code] = await once(child, 'close');
  return { code, output: fs.readFileSync(output, 'utf8') };
}

describe('a push', () => {
  it('publishes when it merged the release pull request', async t => {
    assert.deepEqual(
      await run(t, { pulls: [pull('changeset-release/main')] }),
      {
        code: 0,
        output: 'mode=publish\n',
      },
    );
  });

  it('does nothing when it merged another pull request', async t => {
    assert.deepEqual(await run(t, { pulls: [pull('my-feature')] }), {
      code: 0,
      output: 'mode=nothing\n',
    });
  });

  it('does nothing when the branch of that name is in a fork', async t => {
    const fork = pull('changeset-release/main', {
      head: {
        ref: 'changeset-release/main',
        repo: { full_name: 'someone/backstage' },
      },
    });
    assert.deepEqual(await run(t, { pulls: [fork] }), {
      code: 0,
      output: 'mode=nothing\n',
    });
  });

  it('does nothing when a person opened the pull request from the release branch', async t => {
    const manual = pull('changeset-release/main', { user: { type: 'User' } });
    assert.deepEqual(await run(t, { pulls: [manual] }), {
      code: 0,
      output: 'mode=nothing\n',
    });
  });

  it('fails when GitHub names only a pull request that another push merged', async t => {
    const other = pull('changeset-release/main', {
      merge_commit_sha: 'b'.repeat(40),
    });
    assert.deepEqual(await run(t, { pulls: [other] }), { code: 1, output: '' });
  });

  it('fails when GitHub answers with an error', async t => {
    assert.deepEqual(await run(t, { status: 502 }), { code: 1, output: '' });
  });
});

describe('a manual start', () => {
  it('versions, and does not publish, when main is at the merge of the release pull request', async t => {
    assert.deepEqual(
      await run(t, {
        GITHUB_EVENT_NAME: 'workflow_dispatch',
        pulls: [pull('changeset-release/main')],
      }),
      { code: 0, output: 'mode=version\n' },
    );
  });

  it('fails on another branch than main', async t => {
    assert.deepEqual(
      await run(t, {
        GITHUB_EVENT_NAME: 'workflow_dispatch',
        GITHUB_REF: 'refs/heads/topic',
      }),
      { code: 1, output: '' },
    );
  });
});

describe('the workflow', () => {
  // The version step has a publish-script too, which the action runs when no
  // changeset is pending.
  it('gives the publish command and the npm token to the publish step only', () => {
    const steps = fs
      .readFileSync(workflow, 'utf8')
      .split(/^ {6}- /m)
      .slice(1);
    const canPublish = steps.filter(step =>
      /yarn release:publish|secrets\.NPM_TOKEN/.test(step),
    );
    assert.equal(canPublish.length, 1);
    assert.match(
      canPublish[0],
      /^ {8}if: steps\.decide\.outputs\.mode == 'publish'$/m,
    );
  });
});
