/*
 * Fails when a plugin imports another plugin in a way docs/plugin-architecture.md
 * does not allow, or more often than the committed baseline says.
 *
 * It runs ESLint's `@backstage/no-mixed-plugin-imports` over every plugin's
 * `src/` with the disable comments ignored, so it counts each import that
 * breaks the rule, suppressed or not. (In `yarn lint` the rule only warns, and
 * @backstage/cli's per-package config overrides any level the root sets.)
 *
 * Two kinds of import may break the rule, and only up to the count in
 * `scripts/plugin-imports-baseline.json`, per source and target:
 *
 * - agent-platform → cluster-manager, the one named exception.
 * - fixture and test code importing another plugin's `./fixtures` or
 *   `./testUtils` entry point.
 *
 * Any other import between plugins fails. The baseline only goes down: when a
 * count drops below it, the check passes and says to lower it, which
 * `yarn lint:plugin-imports --update` does. `--update` never raises a count.
 *
 * `yarn ci:lint` runs this, in the node-build job's Verify step.
 *
 * Usage: node scripts/check-plugin-imports.mjs [--update]
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = path.join(root, 'scripts/plugin-imports-baseline.json');
const require = createRequire(path.join(root, 'package.json'));
const { ESLint } = require('eslint');

const SCOPE = '@giantswarm/backstage-plugin-';
const RULE = '@backstage/no-mixed-plugin-imports';
const DOC = 'docs/plugin-architecture.md';

/** The imports that may break the rule, up to the baseline. */
function isAllowed(source, target) {
  if (source === 'agent-platform' && target === 'cluster-manager') {
    return true;
  }
  return /\/(fixtures|testUtils)$/.test(target);
}

const short = name =>
  name.startsWith(SCOPE) ? name.slice(SCOPE.length) : name;

/** The module specifier of the import that starts at `line` (1-based). */
function specifierAt(lines, line) {
  for (let i = line - 1; i < Math.min(lines.length, line + 40); i++) {
    const match = lines[i].match(
      /(?:from\s+|import\s*\(\s*|require\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/,
    );
    if (match) {
      return match[1];
    }
  }
  return undefined;
}

const eslint = new ESLint({
  cwd: root,
  useEslintrc: false,
  allowInlineConfig: false,
  overrideConfig: {
    root: true,
    parser: '@typescript-eslint/parser',
    parserOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      ecmaFeatures: { jsx: true },
    },
    plugins: ['@backstage'],
    rules: { [RULE]: 'error' },
  },
});

const results = await eslint.lintFiles([
  'plugins/*/src/**/*.{ts,tsx,js,jsx,mjs,cjs}',
]);

/** @type {Map<string, string[]>} pair → the places it is imported */
const found = new Map();
const fatal = [];
for (const result of results) {
  const file = path.relative(root, result.filePath);
  const source = file.split(path.sep)[1];
  let lines;
  for (const message of result.messages) {
    if (message.fatal) {
      fatal.push(`${file}: ${message.message}`);
      continue;
    }
    lines ??= fs.readFileSync(result.filePath, 'utf8').split('\n');
    const specifier = specifierAt(lines, message.line);
    const target = specifier ? short(specifier) : '(unknown)';
    const pair = `${source} -> ${target}`;
    found.set(pair, [...(found.get(pair) ?? []), `${file}:${message.line}`]);
  }
}
if (fatal.length > 0) {
  console.error(
    `check-plugin-imports: ESLint could not parse:\n  ${fatal.join('\n  ')}`,
  );
  process.exit(1);
}

const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
const pairs = [...new Set([...Object.keys(baseline), ...found.keys()])].sort();

const failures = [];
const lower = [];
for (const pair of pairs) {
  const [source, target] = pair.split(' -> ');
  const places = found.get(pair) ?? [];
  const allowed = baseline[pair] ?? 0;
  if (places.length > 0 && !isAllowed(source, target)) {
    failures.push(
      `${pair}: ${places.length} import(s), and a plugin may not import this plugin at all:\n    ${places.join('\n    ')}`,
    );
  } else if (places.length > allowed) {
    failures.push(
      `${pair}: ${places.length} import(s), the baseline allows ${allowed}:\n    ${places.join('\n    ')}`,
    );
  } else if (places.length < allowed) {
    lower.push(`${pair}: ${allowed} → ${places.length}`);
  }
}

const total = [...found.values()].reduce((n, places) => n + places.length, 0);

if (failures.length > 0) {
  console.error(`check-plugin-imports: a plugin imports another plugin.

${failures.join('\n')}

A plugin never imports another plugin, and disabling ${RULE}
is not a fix. Move the symbol into a library and import it from there in both
plugins: \`-react\` for frontend-only code (gs-react, muster-react, ui-react, …),
\`-common\` for code the backend needs too. UI that belongs on another plugin's
page goes there through an extension input or the app's shell page instead.
When neither fits, stop and ask. Where things go: ${DOC}.

The baseline (${path.relative(root, baselinePath)}) only goes down; don't raise it.`);
  process.exit(1);
}

if (process.argv.includes('--update')) {
  const next = Object.fromEntries(
    pairs
      .filter(pair => (found.get(pair)?.length ?? 0) > 0)
      .map(pair => [pair, found.get(pair).length]),
  );
  fs.writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`);
  console.log(
    lower.length > 0
      ? `check-plugin-imports: lowered the baseline:\n  ${lower.join('\n  ')}`
      : 'check-plugin-imports: the baseline is current.',
  );
  process.exit(0);
}

if (lower.length > 0) {
  console.log(`check-plugin-imports: ${total} import(s) between plugins, fewer than the baseline:
  ${lower.join('\n  ')}
Lower it with \`yarn lint:plugin-imports --update\` and commit the change.`);
  process.exit(0);
}

console.log(
  `check-plugin-imports: ${total} import(s) between plugins, as the baseline allows.`,
);
