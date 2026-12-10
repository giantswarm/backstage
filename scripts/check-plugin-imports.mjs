/*
 * Fails when a plugin imports another plugin in a way docs/plugin-architecture.md
 * does not allow, or when the count of the one allowed exception differs from
 * the committed baseline.
 *
 * It runs ESLint's `@backstage/no-mixed-plugin-imports` over every plugin's
 * `src/` with the disable comments ignored, so it sees each import that breaks
 * the rule, suppressed or not. (In `yarn lint` the rule only warns, and
 * @backstage/cli's per-package config overrides any level the root sets.) It
 * also checks the module named in `jest.mock()`, `jest.requireActual()` and
 * their kin, which the rule alone does not look at.
 *
 * - Fixture and test files may import another plugin's `./fixtures` or
 *   `./testUtils` entry point; those imports are not counted. From any other
 *   file, the same import fails.
 * - agent-platform → cluster-manager, the one named exception, may stay at
 *   the count in `scripts/plugin-imports-baseline.json`.
 * - Any other import between plugins fails.
 *
 * The baseline has to match: a count above it fails, and so does one below
 * it, so that a pull request that removes imports also lowers the baseline
 * (`yarn lint:plugin-imports --update`, which never raises a count).
 *
 * `yarn ci:lint` runs this and its tests (check-plugin-imports.test.mjs), in
 * the node-build job's Verify step.
 *
 * Usage: node scripts/check-plugin-imports.mjs [--update]
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const baselinePath = path.join(root, 'scripts/plugin-imports-baseline.json');
const require = createRequire(path.join(root, 'package.json'));
const { ESLint } = require('eslint');
const backstageRule = require('@backstage/eslint-plugin').rules[
  'no-mixed-plugin-imports'
];

const SCOPE = '@giantswarm/backstage-plugin-';
const DOC = 'docs/plugin-architecture.md';

/** The named exception, held at its baseline count. */
const NAMED_EXCEPTION = 'agent-platform -> cluster-manager';

/**
 * Fixture and test files, by their path in the plugin's `src/`: the same set
 * the root `.eslintrc.js` lets import fixture modules, without stories.
 */
const FIXTURE_OR_TEST_FILE = [
  /\.test\.[cm]?[jt]sx?$/,
  /(^|\/)setupTests\.[jt]sx?$/,
  /(^|\/)(__tests__|testUtils|__testUtils__|testing|fixtures|__fixtures__)\//,
  /FixtureApi\.[jt]sx?$/,
  /Fixtures\.[jt]sx?$/,
];

/** `jest.<method>('<module>')` calls whose module counts as an import. */
const JEST_MODULE_METHODS = new Set([
  'mock',
  'doMock',
  'unmock',
  'dontMock',
  'requireActual',
  'requireMock',
  'createMockFromModule',
]);

function specifierOf(node) {
  const literal =
    node.type === 'CallExpression' ? node.arguments[0] : node.source;
  return typeof literal?.value === 'string' ? literal.value : undefined;
}

/**
 * Backstage's rule, recording what it reports with the module it names
 * instead of a message, and run on `jest.mock()` and its kin as if they were
 * `require()`.
 */
function recordingRule(record) {
  return {
    meta: backstageRule.meta,
    create(context) {
      const recordingContext = Object.create(context, {
        report: {
          value: ({ node }) =>
            record({
              file: context.physicalFilename ?? context.filename,
              line: node.loc.start.line,
              specifier: specifierOf(node),
            }),
        },
      });
      const visitors = backstageRule.create(recordingContext);
      const visitCall = visitors.CallExpression;
      return {
        ...visitors,
        CallExpression(node) {
          const { callee } = node;
          if (
            visitCall &&
            callee.type === 'MemberExpression' &&
            callee.object.type === 'Identifier' &&
            callee.object.name === 'jest' &&
            callee.property.type === 'Identifier' &&
            JEST_MODULE_METHODS.has(callee.property.name) &&
            node.arguments[0]?.type === 'Literal'
          ) {
            visitCall({
              ...node,
              callee: { type: 'Identifier', name: 'require' },
              arguments: [node.arguments[0]],
            });
            return;
          }
          visitCall?.(node);
        },
      };
    },
  };
}

function eslintRecording(record) {
  return new ESLint({
    cwd: root,
    useEslintrc: false,
    allowInlineConfig: false,
    plugins: {
      'plugin-imports': { rules: { record: recordingRule(record) } },
    },
    overrideConfig: {
      root: true,
      parser: '@typescript-eslint/parser',
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
      plugins: ['plugin-imports'],
      rules: { 'plugin-imports/record': 'error' },
    },
  });
}

/**
 * The imports between plugins in `sources` (`{ filePath, code }`, paths
 * relative to the repository), or in every plugin's `src/` when it is left
 * out. Each: `{ file, line, specifier }`.
 */
export async function findPluginImports(sources) {
  const found = [];
  const eslint = eslintRecording(imp => found.push(imp));
  const results = sources
    ? (
        await Promise.all(
          sources.map(({ filePath, code }) =>
            eslint.lintText(code, { filePath: path.join(root, filePath) }),
          ),
        )
      ).flat()
    : await eslint.lintFiles(['plugins/*/src/**/*.{ts,tsx,js,jsx,mjs,cjs}']);
  const fatal = results.flatMap(result =>
    result.messages
      .filter(message => message.fatal)
      .map(
        message =>
          `${path.relative(root, result.filePath)}: ${message.message}`,
      ),
  );
  if (fatal.length > 0) {
    throw new Error(`ESLint could not parse:\n  ${fatal.join('\n  ')}`);
  }
  return found.map(imp => ({ ...imp, file: path.relative(root, imp.file) }));
}

const short = name =>
  name.startsWith(SCOPE) ? name.slice(SCOPE.length) : name;

/**
 * Sorts the imports against the baseline (`{ "<source> -> <target>": n }`):
 * `failures` (lines that say what is wrong), `lower` (pairs whose count
 * dropped below the baseline, also failures) and `counts`, the baseline these
 * imports call for.
 */
export function evaluate(imports, baseline) {
  /** @type {Map<string, string[]>} */
  const counted = new Map();
  const forbidden = new Map();
  for (const { file, line, specifier } of imports) {
    const source = file.split(/[\\/]/)[1];
    const target = specifier ? short(specifier) : '(unknown)';
    const pair = `${source} -> ${target}`;
    const place = `${file}:${line}`;
    const inSrc = file.split(/[\\/]/).slice(3).join('/');
    const entryPoint = /\/(fixtures|testUtils)$/.test(target);
    if (entryPoint && FIXTURE_OR_TEST_FILE.some(re => re.test(inSrc))) {
      continue;
    }
    const bucket = pair === NAMED_EXCEPTION ? counted : forbidden;
    bucket.set(pair, [...(bucket.get(pair) ?? []), place]);
  }

  const failures = [];
  for (const [pair, places] of [...forbidden].sort()) {
    const why = /\/(fixtures|testUtils)$/.test(pair)
      ? 'only fixture and test files may import this entry point'
      : 'a plugin may not import this plugin';
    failures.push(`${pair}: ${why}:\n    ${places.join('\n    ')}`);
  }

  const lower = [];
  const counts = {};
  for (const pair of [
    ...new Set([...Object.keys(baseline), ...counted.keys()]),
  ].sort()) {
    const places = counted.get(pair) ?? [];
    const allowed = pair === NAMED_EXCEPTION ? (baseline[pair] ?? 0) : 0;
    if (places.length > 0) {
      counts[pair] = places.length;
    }
    if (places.length > allowed) {
      failures.push(
        `${pair}: ${places.length} import(s), the baseline allows ${allowed}. Imports here:\n    ${places.join('\n    ')}`,
      );
    } else if (places.length < (baseline[pair] ?? 0)) {
      lower.push(`${pair}: ${baseline[pair]} → ${places.length}`);
    }
  }
  return { failures, lower, counts };
}

async function main() {
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  const { failures, lower, counts } = evaluate(
    await findPluginImports(),
    baseline,
  );
  const baselineFile = path.relative(root, baselinePath);

  if (failures.length > 0) {
    console.error(`check-plugin-imports: a plugin imports another plugin.

${failures.join('\n')}

A plugin never imports another plugin, and disabling
@backstage/no-mixed-plugin-imports is not a fix. Move the symbol into a
library and import it from there in both plugins: \`-react\` for frontend-only
code (gs-react, muster-react, ui-react, …), \`-common\` for code the backend
needs too. UI that belongs on another plugin's page goes there through an
extension input or the app's shell page instead. When neither fits, stop and
ask. Where things go: ${DOC}.

Don't raise the baseline (${baselineFile}).`);
    process.exit(1);
  }

  if (process.argv.includes('--update')) {
    fs.writeFileSync(baselinePath, `${JSON.stringify(counts, null, 2)}\n`);
    console.log(
      lower.length > 0
        ? `check-plugin-imports: lowered the baseline:\n  ${lower.join('\n  ')}\nCommit ${baselineFile}.`
        : 'check-plugin-imports: the baseline is current.',
    );
    return;
  }

  if (lower.length > 0) {
    console.error(`check-plugin-imports: fewer imports between plugins than the baseline says:
  ${lower.join('\n  ')}
Run \`yarn lint:plugin-imports --update\` and commit ${baselineFile}, so the
imports removed cannot come back.`);
    process.exit(1);
  }

  const total = Object.values(counts).reduce((n, count) => n + count, 0);
  console.log(
    `check-plugin-imports: ${total} import(s) of ${NAMED_EXCEPTION}, as the baseline says; no other imports between plugins outside fixtures and tests.`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(error => {
    console.error(`check-plugin-imports: ${error.message}`);
    process.exit(1);
  });
}
