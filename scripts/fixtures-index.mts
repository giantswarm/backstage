/*
 * Writes docs/fixtures-index.md, the index of the states fixture mode's base
 * data set shows, from the `shows` notes of its items
 * (plugins/gs-common/src/fixtures/fixturesIndex.ts), formatted as Prettier
 * writes it, so committing it changes nothing. Run it with
 * `yarn fixtures index`; `fixturesIndex.test.ts` fails while the committed
 * file differs.
 */

import fs from 'node:fs';
import path from 'node:path';

import { format, resolveConfig } from 'prettier';

import { fixturesIndexMarkdown } from '../plugins/gs-common/src/fixtures/fixturesIndex.ts';

const file = path.resolve(import.meta.dirname, '../docs/fixtures-index.md');

// Not top-level await, which tsconfig.storybook.json's module setting refuses.
async function main() {
  const options = await resolveConfig(file);
  fs.writeFileSync(
    file,
    await format(fixturesIndexMarkdown(), { ...options, filepath: file }),
  );
  console.log(`Wrote ${path.relative(process.cwd(), file)}.`);
}

main();
