/*
 * Tests of check-plugin-imports.mjs. The sources are linted in memory at paths
 * inside real plugins, so the rule sees the workspace's packages and roles.
 *
 * Usage: node --test scripts/check-plugin-imports.test.mjs
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, findPluginImports } from './check-plugin-imports.mjs';

const P = '@giantswarm/backstage-plugin-';

async function importsOf(filePath, code) {
  return (await findPluginImports([{ filePath, code }])).map(
    ({ line, specifier }) => ({ line, specifier }),
  );
}

describe('findPluginImports', () => {
  it('names the module of each import, also over several lines and two on one line', async () => {
    const imports = await importsOf(
      'plugins/bot-prs/src/probe.ts',
      [
        `import { a } from '${P}ui-react'; import { b } from '${P}gs';`,
        `const c = import(`,
        `  '${P}muster'`,
        `);`,
        `const d = require(`,
        `  '${P}agent-platform',`,
        `);`,
        `export { e } from '${P}cluster-manager';`,
      ].join('\n'),
    );
    assert.deepEqual(imports, [
      { line: 1, specifier: `${P}gs` },
      { line: 2, specifier: `${P}muster` },
      { line: 5, specifier: `${P}agent-platform` },
      { line: 8, specifier: `${P}cluster-manager` },
    ]);
  });

  it('counts an import with a disable comment', async () => {
    const imports = await importsOf(
      'plugins/bot-prs/src/probe.ts',
      `// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- why\nimport { a } from '${P}gs';`,
    );
    assert.deepEqual(imports, [{ line: 2, specifier: `${P}gs` }]);
  });

  it('counts the modules jest.mock and jest.requireActual name', async () => {
    const imports = await importsOf(
      'plugins/bot-prs/src/probe.test.ts',
      [
        `jest.mock('${P}gs', () => ({`,
        `  ...jest.requireActual('${P}gs'),`,
        `}));`,
        `jest.mock('${P}gs-react');`,
        `jest.mock('./local');`,
      ].join('\n'),
    );
    assert.deepEqual(imports, [
      { line: 1, specifier: `${P}gs` },
      { line: 2, specifier: `${P}gs` },
    ]);
  });
});

describe('evaluate', () => {
  const at = (file, specifier, line = 1) => ({ file, line, specifier });

  it('passes the named exception at its baseline count', () => {
    const { failures, lower } = evaluate(
      [at('plugins/agent-platform/src/a.ts', `${P}cluster-manager`)],
      { 'agent-platform -> cluster-manager': 1 },
    );
    assert.deepEqual([failures, lower], [[], []]);
  });

  it('fails the named exception above its baseline', () => {
    const { failures } = evaluate(
      [
        at('plugins/agent-platform/src/a.ts', `${P}cluster-manager`),
        at('plugins/agent-platform/src/b.ts', `${P}cluster-manager`),
      ],
      { 'agent-platform -> cluster-manager': 1 },
    );
    assert.match(failures.join(), /2 import\(s\), the baseline allows 1/);
  });

  it('reports a count below the baseline, and the lower baseline', () => {
    const { failures, lower, counts } = evaluate([], {
      'agent-platform -> cluster-manager': 1,
    });
    assert.deepEqual(failures, []);
    assert.deepEqual(lower, ['agent-platform -> cluster-manager: 1 → 0']);
    assert.deepEqual(counts, {});
  });

  it('fails any other import between plugins, whatever the baseline says', () => {
    const { failures } = evaluate([at('plugins/bot-prs/src/a.ts', `${P}gs`)], {
      'bot-prs -> gs': 5,
    });
    assert.match(failures.join(), /bot-prs -> gs: a plugin may not import/);
  });

  it('lets fixture and test files import a fixtures or testUtils entry point, uncounted', () => {
    const files = [
      'plugins/agent-platform/src/a.test.ts',
      'plugins/agent-platform/src/components/A/A.test.tsx',
      'plugins/agent-platform/src/apis/fixtures/state.ts',
      'plugins/agent-platform/src/__fixtures__/x.ts',
      'plugins/agent-platform/src/testUtils/x.ts',
      'plugins/agent-platform/src/setupTests.ts',
      'plugins/agent-platform/src/apis/KagentFixtureApi.ts',
    ];
    const { failures, counts } = evaluate(
      files.flatMap(file => [
        at(file, `${P}gs/fixtures`),
        at(file, `${P}muster/testUtils`),
      ]),
      {},
    );
    assert.deepEqual([failures, counts], [[], {}]);
  });

  it('fails a fixtures or testUtils import from production code', () => {
    const { failures } = evaluate(
      [
        at('plugins/agent-platform/src/components/A/A.tsx', `${P}gs/fixtures`),
        at('plugins/agent-platform/src/lib/x.ts', `${P}muster/testUtils`),
      ],
      {},
    );
    assert.equal(failures.length, 2);
    assert.match(failures.join(), /only fixture and test files may import/);
  });
});
