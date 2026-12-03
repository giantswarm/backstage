import { createFixtureDataSet, type FixtureDataSet } from './dataSet';
import {
  FIXTURE_SERVING_PRESETS,
  UNLISTED_DOWNLOAD_SHOWS,
  type FixtureHostedModel,
} from './hostingBuilders';

/**
 * The index of seeded states (docs/fixtures-index.md): per page, one row per
 * state an item of the base data set shows (its `shows` note), with the
 * item's name and the path that opens it. `yarn fixtures index` writes it,
 * formatted by Prettier; `fixturesIndex.test.ts` fails when the committed
 * file differs.
 */

/** One state on a page: what shows it, what it shows, where. */
export type FixtureIndexRow = {
  /** The item's name as the page lists it. */
  name: string;
  shows: string;
  /** The path in the base scenario, without the host. */
  path: string;
};

/** A page of the index: its heading, its route and its rows. */
export type FixtureIndexPage = {
  title: string;
  /** The route template, as the app mounts the page. */
  route: string;
  rows: (data: FixtureDataSet) => FixtureIndexRow[];
};

/** The installations whose items a page can open: those the portal reaches. */
function reachable(data: FixtureDataSet): Set<string> {
  return new Set(
    data.installations
      .filter(installation => installation.state === 'reachable')
      .map(installation => installation.name),
  );
}

/**
 * The first item of each note, in the order of the list, from the
 * installations the portal reaches.
 */
function firstOfEachNote<T extends { installation: string; shows: string }>(
  data: FixtureDataSet,
  items: readonly T[],
  row: (item: T) => Omit<FixtureIndexRow, 'shows'>,
): FixtureIndexRow[] {
  const served = reachable(data);
  const rows = new Map<string, FixtureIndexRow>();
  for (const item of items) {
    if (served.has(item.installation) && !rows.has(item.shows)) {
      rows.set(item.shows, { ...row(item), shows: item.shows });
    }
  }
  return [...rows.values()];
}

/** The first item of each note, in the order of the list, wherever it is. */
function firstOfEachNoteAnywhere<T extends { shows: string }>(
  items: readonly T[],
  row: (item: T) => Omit<FixtureIndexRow, 'shows'>,
): FixtureIndexRow[] {
  const rows = new Map<string, FixtureIndexRow>();
  for (const item of items) {
    if (!rows.has(item.shows)) {
      rows.set(item.shows, { ...row(item), shows: item.shows });
    }
  }
  return [...rows.values()];
}

/** Model hosting's address, scoped to one installation by its Environment selector. */
const HOSTING = '/customize/models/hosting';
const scoped = (path: string, installation: string) =>
  `${path}?installation=${installation}`;

/**
 * A hosted model as Running models names it: a KServe download by its
 * Hugging Face repository, anything else by its own name.
 */
function hostedModelName(data: FixtureDataSet, model: FixtureHostedModel) {
  const kserve = data.modelBackends.some(
    b =>
      b.installation === model.installation &&
      b.name === model.backend &&
      b.kind === 'kserve',
  );
  const download =
    model.state === 'downloading' || model.state === 'pullFailed';
  return (
    (kserve &&
      download &&
      FIXTURE_SERVING_PRESETS.find(p => p.name === model.preset)?.model) ||
    model.name
  );
}

/**
 * The pages of the index. An area whose items carry notes adds its page
 * here.
 */
export const FIXTURE_INDEX_PAGES: readonly FixtureIndexPage[] = [
  {
    title: 'Session',
    route: '/sessions/:installation/:sessionId',
    rows: data =>
      firstOfEachNote(data, data.sessions, session => ({
        name: session.title,
        path: `/sessions/${session.installation}/${session.id}`,
      })),
  },
  {
    title: 'Model',
    route: '/customize/models/:installation/:namespace/:name',
    // The model pages read the ModelConfigs from the cluster, so a model of
    // an installation whose muster the portal cannot reach opens too.
    rows: data =>
      firstOfEachNoteAnywhere(data.models, model => ({
        name: model.displayName ?? model.name,
        path: `/customize/models/${model.installation}/${model.namespace}/${model.name}`,
      })),
  },
  {
    title: 'Model hosting: Running models',
    route: HOSTING,
    rows: data => [
      ...firstOfEachNote(data, data.modelBackends, backend => ({
        name: backend.kind === 'kserve' ? 'KServe' : 'Ollama',
        path: scoped(HOSTING, backend.installation),
      })),
      ...firstOfEachNote(
        data,
        data.hostedModels.filter(m => m.shows !== UNLISTED_DOWNLOAD_SHOWS),
        model => ({
          name: hostedModelName(data, model),
          path: scoped(HOSTING, model.installation),
        }),
      ),
    ],
  },
  {
    title: 'Model hosting: GPU pools',
    route: `${HOSTING}/capacity`,
    rows: data =>
      firstOfEachNote(data, data.gpuPools, pool => ({
        name: pool.name,
        path: scoped(`${HOSTING}/capacity`, pool.installation),
      })),
  },
  {
    title: 'Model hosting: Model cache',
    route: `${HOSTING}/cache`,
    rows: data => [
      ...firstOfEachNote(data, data.gpuClusters, cluster => ({
        name: cluster.name,
        path: scoped(`${HOSTING}/cache`, cluster.installation),
      })),
      ...firstOfEachNote(data, data.cacheClaims, claim => ({
        name: claim.name,
        path: scoped(`${HOSTING}/cache`, claim.installation),
      })),
    ],
  },
];

/** A markdown table cell: on one line, its pipes escaped. */
export function tableCell(text: string): string {
  return text.replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|');
}

/**
 * A markdown table, unpadded: Prettier pads its columns by the text's
 * display width, which `yarn fixtures index` leaves to it.
 */
function table(header: string[], rows: string[][]): string[] {
  const line = (row: string[]) => `| ${row.map(tableCell).join(' | ')} |`;
  return [
    line(header),
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map(line),
  ];
}

/**
 * The index's markdown, from the base data set unless another is given, as
 * Prettier reads it: `yarn fixtures index` writes it through Prettier.
 */
export function fixturesIndexMarkdown(
  data: FixtureDataSet = createFixtureDataSet(),
  pages: readonly FixtureIndexPage[] = FIXTURE_INDEX_PAGES,
): string {
  const lines = [
    '<!-- Generated by `yarn fixtures index` from the `shows` notes of the fixture data set. Do not edit it by hand: change the note and regenerate. -->',
    '',
    '# Fixture mode: seeded states',
    '',
    "Where fixture mode's base data set shows each state, by page: the item's name, what it shows and its path. Add the path to the URL `yarn fixtures start` prints. How the index is made and how to add a note: [`fixtures.md`](fixtures.md#the-index-of-seeded-states).",
  ];
  for (const page of pages) {
    lines.push(
      '',
      `## ${page.title}`,
      '',
      `\`${page.route}\``,
      '',
      ...table(
        ['Name', 'Shows', 'Path'],
        page.rows(data).map(row => [row.name, row.shows, `\`${row.path}\``]),
      ),
    );
  }
  return `${lines.join('\n')}\n`;
}
