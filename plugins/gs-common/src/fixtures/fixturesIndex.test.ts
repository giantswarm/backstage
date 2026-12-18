// eslint-disable-next-line no-restricted-imports
import { execFileSync } from 'child_process';
// eslint-disable-next-line no-restricted-imports
import fs from 'fs';
// eslint-disable-next-line no-restricted-imports
import path from 'path';

import { FIXTURE_INSTALLATION } from '../fixtureMode';
import {
  fixturePublicAgentsOf,
  ORGANIZATION_STATES,
  SESSION_MESSAGES,
  SESSION_TURNS,
  SESSION_LATER_TURNS,
  UNCONFIRMED_AGENT_INSTALLATION,
  WITHOUT_TOOL_APPROVAL,
  type FixtureOrganization,
  type FixtureShows,
} from './builders';
import {
  baseDataSet,
  createFixtureDataSet,
  type FixtureDataSet,
} from './dataSet';
import {
  FIXTURE_INDEX_PAGES,
  fixturesIndexMarkdown,
  tableCell,
} from './fixturesIndex';
import { scenarioDataSet } from './scenarios';

/**
 * The drift guard of the index of seeded states (docs/fixtures-index.md):
 * the committed index is the generated one, and the notes of the seeded
 * items of the areas it covers each say something of their own.
 */

const ROOT = path.resolve(__dirname, '../../../..');
const INDEX = path.join(ROOT, 'docs/fixtures-index.md');

/**
 * Markdown as Prettier writes it, as `yarn fixtures index` and lint-staged
 * do. Prettier's CLI, in a process of its own: its API does not load in Jest.
 */
function prettier(markdown: string): string {
  return execFileSync(
    path.join(ROOT, 'node_modules/.bin/prettier'),
    ['--stdin-filepath', INDEX],
    { cwd: ROOT, input: markdown, encoding: 'utf8' },
  );
}

/**
 * The seeded items of the Customize pages the index covers besides the
 * sessions, by list.
 */
function customizeItems(
  data: FixtureDataSet,
): Record<string, readonly (FixtureShows & { installation: string })[]> {
  return {
    agents: data.agents,
    publicAgents: data.installations.flatMap(installation =>
      fixturePublicAgentsOf(data.organizations, installation.name),
    ),
    connectors: data.connectors,
    organizationConnectors: data.organizationConnectors,
    connectorFamilies: data.connectorFamilies,
    workspaces: data.workspaces,
    toolchains: data.toolchains,
    toolchainSources: data.toolchainSources,
  };
}

/**
 * The seeded items of models and model hosting, each with what makes two of
 * them the same kind on their page.
 */
function modelItems(data: ReturnType<typeof scenarioDataSet>) {
  const cache = new Map(
    data.gpuClusters.map(c => [`${c.installation}/${c.name}`, c.cache]),
  );
  const kind = new Map(
    data.modelBackends.map(b => [`${b.installation}/${b.name}`, b]),
  );
  return {
    models: data.models.map(m => ({ item: m, kind: m.state })),
    modelBackends: data.modelBackends.map(b => ({ item: b, kind: b.state })),
    gpuClusters: data.gpuClusters.map(c => ({ item: c, kind: `${c.cache}` })),
    gpuPools: data.gpuPools.map(p => ({ item: p, kind: p.state })),
    cacheClaims: data.cacheClaims.map(c => ({ item: c, kind: c.state })),
    hostedModels: data.hostedModels.map(m => {
      const backend = kind.get(`${m.installation}/${m.backend}`);
      const cached = cache.get(`${m.installation}/${backend?.cluster}`);
      return {
        item: m,
        kind: `${backend?.kind}/${m.state}/${backend?.kind === 'kserve' && cached}/${backend?.healthy}`,
      };
    }),
  };
}

/** A session's title without the number a repeated one gets. */
const titleOf = (title: string) => title.replace(/ \d+$/, '');

/**
 * What makes two organizations the same kind on their page: their state,
 * the person's role and what agent-manager's fixture seeds on them.
 */
const organizationKind = (o: FixtureOrganization) =>
  [o.state, o.role, ...(o.seeded ?? [])].join('/');

describe('the index of seeded states', () => {
  it('is committed as `yarn fixtures index` writes it', () => {
    expect(fs.readFileSync(INDEX, 'utf8')).toBe(
      prettier(fixturesIndexMarkdown()),
    );
  });

  it('keeps a note with wide characters, a pipe or a line break in one cell', () => {
    const data = createFixtureDataSet();
    const [session] = data.sessions;
    const shows = 'Wide 漢字 and 🌼 | a pipe,\nand a second line.';
    const markdown = prettier(
      fixturesIndexMarkdown(
        { ...data, sessions: [{ ...session, shows }] },
        FIXTURE_INDEX_PAGES.filter(page => page.title === 'Session'),
      ),
    );
    const rows = markdown.split('\n').filter(line => line.startsWith('| '));
    expect(rows).toHaveLength(2 + 1);
    expect(rows[2]).toContain(tableCell(shows));
    expect(tableCell(shows)).toBe(
      'Wide 漢字 and 🌼 \\| a pipe, and a second line.',
    );
    // What lint-staged writes on commit is what the generator wrote.
    expect(prettier(markdown)).toBe(markdown);
  });

  it.each(['base', 'many', 'long-names'] as const)(
    'has one sentence for each kind of session of %s, in each installation',
    scenario => {
      const { sessions, installations } = scenarioDataSet(scenario);
      for (const session of sessions) {
        expect(session.shows).toMatch(/^\S.*\.$/);
      }
      for (const { name } of installations) {
        const notes = new Map<string, Set<string>>();
        for (const s of sessions.filter(i => i.installation === name)) {
          const kind = `${s.state}/${s.turn}/${s.message ?? ''}/${
            s.usage ?? ''
          }`;
          notes.set(kind, new Set([...(notes.get(kind) ?? []), s.shows]));
        }
        expect([...notes.values()].filter(set => set.size > 1)).toEqual([]);
      }
    },
  );

  it.each(['base', 'many', 'long-names', 'empty'] as const)(
    'has one sentence for each kind of model and model hosting item of %s, in each installation',
    scenario => {
      const data = scenarioDataSet(scenario);
      for (const [list, items] of Object.entries(modelItems(data))) {
        for (const { name } of data.installations) {
          const notes = new Map<string, Set<string>>();
          for (const { item, kind } of items) {
            expect([list, item.shows]).toEqual([
              list,
              expect.stringMatching(/^\S.*\.$/),
            ]);
            if (item.installation === name) {
              notes.set(
                kind,
                new Set([...(notes.get(kind) ?? []), item.shows]),
              );
            }
          }
          expect([
            list,
            [...notes.values()].filter(set => set.size > 1),
          ]).toEqual([list, []]);
        }
      }
    },
  );

  it('lists a model and a model hosting item of every note, on an installation that shows it', () => {
    const data = createFixtureDataSet();
    const index = fixturesIndexMarkdown(data);
    const reachable = new Set(
      data.installations.filter(i => i.state === 'reachable').map(i => i.name),
    );
    // Which items a page has a row for, from what the pages and the
    // managers' fixtures do, not from the notes: the model pages read the
    // cluster, model hosting goes through muster, KServe keeps no weights
    // without a model cache, and an Ollama host that does not answer lists
    // only its pulls.
    const hosted = (item: (typeof data.hostedModels)[number]) => {
      const backend = data.modelBackends.find(
        b => b.installation === item.installation && b.name === item.backend,
      );
      const cache = data.gpuClusters.find(
        c =>
          c.installation === item.installation && c.name === backend?.cluster,
      )?.cache;
      if (backend?.kind === 'kserve') {
        return item.state !== 'downloaded' || cache === true;
      }
      return (
        backend?.healthy === true ||
        item.state === 'downloading' ||
        item.state === 'pullFailed'
      );
    };
    const items = modelItems(data);
    const all = Object.entries(items).flatMap(([list, of]) =>
      of.map(({ item }) => ({
        item,
        shown:
          list === 'models' ||
          (reachable.has(item.installation) &&
            (list !== 'hostedModels' ||
              hosted(item as (typeof data.hostedModels)[number]))),
      })),
    );
    const shownNotes = new Set(all.filter(i => i.shown).map(i => i.item.shows));
    expect(shownNotes.size).toBeGreaterThan(0);
    for (const shows of shownNotes) {
      expect(index).toContain(tableCell(shows));
    }
    // An item a page of an installation it reaches has no row for has a
    // note of its own, which the index leaves out: no row points a tester
    // at a state that is not there.
    const hidden = all
      .filter(i => !i.shown && reachable.has(i.item.installation))
      .map(i => i.item.shows);
    expect(hidden.length).toBeGreaterThan(0);
    for (const shows of hidden) {
      expect([shows, shownNotes.has(shows)]).toEqual([shows, false]);
      expect(index).not.toContain(tableCell(shows));
    }
  });

  it('gives each note of the base data set one session name, in each installation', () => {
    const { sessions, installations } = baseDataSet();
    for (const { name } of installations) {
      const titles = new Map<string, Set<string>>();
      for (const s of sessions.filter(i => i.installation === name)) {
        titles.set(
          s.shows,
          new Set([...(titles.get(s.shows) ?? []), titleOf(s.title)]),
        );
        titles.set(
          titleOf(s.title),
          new Set([...(titles.get(titleOf(s.title)) ?? []), s.shows]),
        );
      }
      expect([...titles.values()].filter(set => set.size > 1)).toEqual([]);
    }
  });

  it('lists a session of every note, on an installation the portal reaches', () => {
    const data = createFixtureDataSet();
    const index = fixturesIndexMarkdown(data);
    for (const session of data.sessions) {
      expect(index).toContain(tableCell(session.shows));
    }
  });

  it.each(['base', 'many', 'long-names'] as const)(
    'has one sentence for every agent, connector, workspace and toolchain of %s',
    scenario => {
      for (const [list, items] of Object.entries(
        customizeItems(scenarioDataSet(scenario)),
      )) {
        for (const item of items) {
          expect({ list, shows: item.shows }).toEqual({
            list,
            shows: expect.stringMatching(/^\S.*\.$/),
          });
        }
      }
    },
  );

  it('lists every note of the Customize pages an installation the portal reaches shows', () => {
    const data = createFixtureDataSet();
    const index = fixturesIndexMarkdown(data);
    const reachable = data.installations
      .filter(installation => installation.state === 'reachable')
      .map(installation => installation.name);
    const notes = Object.values(customizeItems(data))
      .flat()
      .filter(item => reachable.includes(item.installation))
      .map(item => tableCell(item.shows));
    expect(notes.filter(note => !index.includes(note))).toEqual([]);
  });

  it("lists a removed organization's namespace of the base data set, on an installation the portal reaches", () => {
    const data = createFixtureDataSet();
    const index = fixturesIndexMarkdown(data);
    const reachable = data.installations
      .filter(installation => installation.state === 'reachable')
      .map(installation => installation.name);
    const shown = data.removedNamespaces.filter(removed =>
      reachable.includes(removed.installation),
    );

    expect(shown).not.toEqual([]);
    for (const removed of shown) {
      expect(removed.shows).toMatch(/^\S.*\.$/);
      expect(index).toContain(tableCell(removed.shows));
    }
  });

  it('marks the agents agent-manager seeds something on, once per installation', () => {
    const { agents, installations } = baseDataSet();
    for (const { name } of installations) {
      const seeded = agents
        .filter(agent => agent.installation === name && agent.seeded)
        .map(agent => [agent.state, agent.seeded]);
      // In any order: the seeds follow the data set's order of agents.
      const expected = [
        ...(name === UNCONFIRMED_AGENT_INSTALLATION
          ? [
              ['ready', ['gitOpsUnconfirmed']],
              ['notReady', ['writesWithdrawn']],
            ]
          : []),
        ...(name === WITHOUT_TOOL_APPROVAL
          ? []
          : [['ready', ['approvalException']]]),
        ...(name === FIXTURE_INSTALLATION
          ? [['ready', ['codingHarness']]]
          : []),
      ];
      expect(seeded).toHaveLength(expected.length);
      expect(seeded).toEqual(expect.arrayContaining(expected));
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

  it.each(['base', 'many', 'long-names'] as const)(
    'has a sentence for every workflow and cluster of %s, and one for each kind of workflow',
    scenario => {
      const { workflows, clusters } = scenarioDataSet(scenario);
      for (const item of [...workflows, ...clusters]) {
        expect(item.shows).toMatch(/^\S.*\.$/);
      }
      const notes = new Map<string, Set<string>>();
      for (const w of workflows) {
        const kind = `${w.state}/${w.gitops}/${Boolean(w.category)}/${w.tags.length}`;
        notes.set(kind, new Set([...(notes.get(kind) ?? []), w.shows]));
      }
      expect([...notes.values()].filter(set => set.size > 1)).toEqual([]);
    },
  );

  it('seeds every workflow and cluster state on the reached installations', () => {
    const { workflows, clusters, installations } = baseDataSet();
    const reachable = installations
      .filter(installation => installation.state === 'reachable')
      .map(installation => installation.name);
    const reached = (item: { installation: string }) =>
      reachable.includes(item.installation);
    const workflowNotes = workflows.filter(reached).map(w => w.shows);
    for (const part of [
      'Every step',
      'Validation warning',
      'as GitOps',
      'as manually added',
    ]) {
      expect(workflowNotes.some(note => note.includes(part))).toBe(true);
    }
    // The first installation alone shows every kind of cluster.
    const clusterNotes = clusters
      .filter(cluster => cluster.installation === FIXTURE_INSTALLATION)
      .map(cluster => cluster.shows);
    for (const part of [
      'Management cluster',
      'Creating',
      'Deleting',
      'managed through GitOps (GitOps delivery)',
      'applied by hand',
      'GPU nodes',
      'on Azure',
      'end of life',
      'Karpenter',
      'a node not ready',
      'older bundles',
    ]) {
      expect(clusterNotes.some(note => note.includes(part))).toBe(true);
    }
  });

  it.each(['base', 'many', 'long-names'] as const)(
    'has one sentence for each kind of organization and installation of %s',
    scenario => {
      const { organizations, installations } = scenarioDataSet(scenario);
      const stateOf = new Map(installations.map(i => [i.name, i.state]));
      const notes = new Map<string, Set<string>>();
      const note = (kind: string, shows: string) => {
        expect(shows).toMatch(/^\S.*\.$/);
        notes.set(kind, new Set([...(notes.get(kind) ?? []), shows]));
      };
      for (const o of organizations) {
        note(
          `organization/${stateOf.get(o.installation)}/${organizationKind(o)}`,
          o.shows,
        );
      }
      for (const i of installations) {
        note(`installation/${i.state}`, i.shows);
      }
      expect([...notes.values()].filter(set => set.size > 1)).toEqual([]);
    },
  );

  it('gives each kind of organization and installation of the base data set a note of its own', () => {
    const { organizations, installations } = baseDataSet();
    const stateOf = new Map(installations.map(i => [i.name, i.state]));
    const kinds = new Map<string, Set<string>>();
    const kind = (shows: string, of: string) =>
      kinds.set(shows, new Set([...(kinds.get(shows) ?? []), of]));
    for (const o of organizations) {
      kind(
        o.shows,
        stateOf.get(o.installation) === 'reachable'
          ? organizationKind(o)
          : 'unreachable',
      );
    }
    for (const i of installations) {
      kind(i.shows, `installation/${i.state}`);
    }
    expect([...kinds.values()].filter(set => set.size > 1)).toEqual([]);
  });

  it('lists an organization of every note and every installation', () => {
    const data = createFixtureDataSet();
    const index = fixturesIndexMarkdown(data);
    for (const item of [...data.organizations, ...data.installations]) {
      expect(index).toContain(tableCell(item.shows));
    }
  });

  it('seeds an organization in every state, and one the person is each role in, on the first installation', () => {
    const own = baseDataSet().organizations.filter(
      organization => organization.installation === FIXTURE_INSTALLATION,
    );
    for (const state of ORGANIZATION_STATES) {
      expect(own.some(organization => organization.state === state)).toBe(true);
    }
    for (const role of ['admin', 'editor', 'user'] as const) {
      expect(
        own.some(
          organization =>
            organization.state === 'ready' && organization.role === role,
        ),
      ).toBe(true);
    }
  });

  it('seeds a session of every turn and every message on the first installation', () => {
    const own = baseDataSet().sessions.filter(
      session => session.installation === FIXTURE_INSTALLATION,
    );
    for (const turn of [...SESSION_TURNS, ...SESSION_LATER_TURNS]) {
      expect(own.some(session => session.turn === turn)).toBe(true);
    }
    for (const message of SESSION_MESSAGES) {
      expect(own.some(session => session.message === message)).toBe(true);
    }
  });
});
