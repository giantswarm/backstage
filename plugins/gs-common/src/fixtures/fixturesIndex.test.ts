// eslint-disable-next-line no-restricted-imports
import fs from 'fs';
// eslint-disable-next-line no-restricted-imports
import path from 'path';

import { FIXTURE_INSTALLATION } from '../fixtureMode';
import { SESSION_MESSAGES, SESSION_TURNS } from './builders';
import { baseDataSet, createFixtureDataSet } from './dataSet';
import { fixturesIndexMarkdown } from './fixturesIndex';
import { scenarioDataSet } from './scenarios';

/**
 * The drift guard of the index of seeded states (docs/fixtures-index.md):
 * the committed index is the generated one, and every seeded item of the
 * areas it covers has a note saying what it shows.
 */

const INDEX = path.resolve(__dirname, '../../../../docs/fixtures-index.md');

describe('the index of seeded states', () => {
  it('is committed as `yarn fixtures index` writes it', () => {
    expect(fs.readFileSync(INDEX, 'utf8')).toBe(fixturesIndexMarkdown());
  });

  it.each(['base', 'many', 'long-names'] as const)(
    'has a note on every session of %s',
    scenario => {
      const missing = scenarioDataSet(scenario).sessions.filter(
        session => session.shows.trim() === '',
      );
      expect(missing).toEqual([]);
    },
  );

  it('lists a session of every note, on an installation the portal reaches', () => {
    const data = createFixtureDataSet();
    const index = fixturesIndexMarkdown(data);
    for (const session of data.sessions) {
      expect(index).toContain(session.shows);
    }
  });

  it('names each session of the base data set after what it shows, once per installation', () => {
    const { sessions } = baseDataSet();
    const titles = sessions.map(
      session => `${session.installation}/${session.title}`,
    );
    expect(new Set(titles).size).toBe(titles.length);
    expect(
      sessions
        .filter(session => session.installation === FIXTURE_INSTALLATION)
        .map(session => session.title),
    ).toEqual(
      expect.arrayContaining([
        'Turn running',
        'Approval pending',
        'Runtime lost',
        'Long user message',
      ]),
    );
  });

  it('seeds a session of every turn and every message on the first installation', () => {
    const own = baseDataSet().sessions.filter(
      session => session.installation === FIXTURE_INSTALLATION,
    );
    for (const turn of SESSION_TURNS) {
      expect(own.some(session => session.turn === turn)).toBe(true);
    }
    for (const message of SESSION_MESSAGES) {
      expect(own.some(session => session.message === message)).toBe(true);
    }
  });
});
