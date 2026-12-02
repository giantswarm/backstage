/*
 * Writes docs/fixtures-index.md, the index of the states fixture mode's base
 * data set shows, from the `shows` notes of its items
 * (plugins/gs-common/src/fixtures/fixturesIndex.ts). Run it with
 * `yarn fixtures index`; `fixturesIndex.test.ts` fails while the committed
 * file differs.
 */

import fs from 'node:fs';
import path from 'node:path';

import { fixturesIndexMarkdown } from '../plugins/gs-common/src/fixtures/fixturesIndex.ts';

const file = path.resolve(import.meta.dirname, '../docs/fixtures-index.md');
fs.writeFileSync(file, fixturesIndexMarkdown());
console.log(`Wrote ${path.relative(process.cwd(), file)}.`);
