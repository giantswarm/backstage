import type { SortDescriptor } from '@backstage/ui';
import {
  matchesQuery,
  type StatusDotTone,
} from '@giantswarm/backstage-plugin-ui-react';

import type {
  Toolchain,
  ToolchainSource,
  UnreachableSource,
} from '../../lib/toolchainManager';

/** A toolchain as one installation offers it: a row of the table. */
export type ToolchainRow = Toolchain & {
  id: string;
  installation: string;
};

/** One row per toolchain per installation, in the order given. */
export function toolchainRows(
  lists: readonly { installation: string; toolchains: readonly Toolchain[] }[],
): ToolchainRow[] {
  return lists.flatMap(({ installation, toolchains }) =>
    toolchains.map(toolchain => ({
      ...toolchain,
      id: `${installation}/${toolchain.source}/${toolchain.name}`,
      installation,
    })),
  );
}

/**
 * The rows matching a search, by name, source and repository, and by
 * environment where the list shows it (`withInstallation`): a hidden column
 * matches nothing.
 */
export function searchToolchainRows(
  rows: readonly ToolchainRow[],
  search: string,
  withInstallation: boolean,
): ToolchainRow[] {
  return search.trim()
    ? rows.filter(row =>
        matchesQuery(
          search,
          [
            row.name,
            row.source,
            row.repository,
            withInstallation ? row.installation : '',
          ].join(' '),
        ),
      )
    : [...rows];
}

export const TOOLCHAINS_DEFAULT_SORT: SortDescriptor = {
  column: 'name',
  direction: 'ascending',
};

const compareText = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

function compareDefault(a: ToolchainRow, b: ToolchainRow): number {
  return (
    compareText(a.name, b.name) ||
    compareText(a.repository, b.repository) ||
    compareText(a.installation, b.installation)
  );
}

/** By the sorted column, then by name, repository and environment. */
export function sortToolchainRows(
  rows: readonly ToolchainRow[],
  sort: SortDescriptor | undefined,
): ToolchainRow[] {
  const column = String(sort?.column ?? TOOLCHAINS_DEFAULT_SORT.column);
  const sign = sort?.direction === 'descending' ? -1 : 1;
  const compareColumn = (a: ToolchainRow, b: ToolchainRow) => {
    switch (column) {
      case 'installation':
        return compareText(a.installation, b.installation);
      case 'versions':
        // The newest release first reads as "descending".
        return (a.publishedAt ?? '').localeCompare(b.publishedAt ?? '');
      default:
        return compareDefault(a, b);
    }
  };
  return [...rows].sort(
    (a, b) => sign * compareColumn(a, b) || compareDefault(a, b),
  );
}

/** What a source is on one installation. */
export type SourceState = 'unreadable' | 'pending' | 'offered';

/** A state's words and tone, the one that needs a look first. */
export const SOURCE_STATES: readonly {
  state: SourceState;
  label: string;
  tone: StatusDotTone;
}[] = [
  { state: 'unreadable', label: 'Toolchains can’t be read', tone: 'danger' },
  { state: 'pending', label: 'Waiting for approval', tone: 'warning' },
  { state: 'offered', label: 'Offered', tone: 'success' },
];

/** A source's state on the installations that share it. */
export type SourceStateGroup = {
  state: SourceState;
  label: string;
  tone: StatusDotTone;
  installations: string[];
  /** Why its toolchains could not be read there; `unreadable` only. */
  reasons: string[];
};

/**
 * A source as the Sources list shows it: one per repository, whatever the
 * number of installations it is configured on.
 */
export type SourceRow = {
  id: string;
  repository: string;
  url: string;
  /** Each registry the installations name for it, usually one. */
  registries: string[];
  /** The installations it is on, sorted. */
  installations: string[];
  /** Its states, the one that needs a look first, each with where it holds. */
  states: SourceStateGroup[];
  /** Who added it, or the configuration, once each. */
  addedBy: string[];
  slackChannels: string[];
};

export const CONFIGURED_SOURCE = 'The installation’s configuration';

/** The repository a source is known by: GitHub names ignore case. */
const sourceKey = (repository: string) => repository.toLowerCase();

const distinct = (values: readonly (string | undefined)[]) => [
  ...new Set(values.filter((value): value is string => Boolean(value))),
];

/**
 * The sources of every installation, one row per repository: a source
 * configured on several installations is listed once, with its state on
 * each (an offered source whose toolchains could not be read there is
 * `unreadable`). Sorted by repository.
 */
export function sourceRows(
  lists: readonly {
    installation: string;
    sources: readonly ToolchainSource[];
    unreachable?: readonly UnreachableSource[];
  }[],
): SourceRow[] {
  const byKey = new Map<
    string,
    {
      repository: string;
      url: string;
      entries: {
        installation: string;
        source: ToolchainSource;
        state: SourceState;
        reason?: string;
      }[];
    }
  >();
  for (const { installation, sources, unreachable = [] } of lists) {
    for (const source of sources) {
      const key = sourceKey(source.repository);
      const broken = unreachable.find(
        entry => sourceKey(entry.repository) === key,
      );
      let state: SourceState = source.offered ? 'offered' : 'pending';
      if (broken && source.offered) {
        state = 'unreadable';
      }
      let row = byKey.get(key);
      if (!row) {
        row = { repository: source.repository, url: source.url, entries: [] };
        byKey.set(key, row);
      }
      row.entries.push({
        installation,
        source,
        state,
        ...(state === 'unreadable' && { reason: broken?.reason }),
      });
    }
  }
  return [...byKey.entries()]
    .map(([key, { repository, url, entries }]) => ({
      id: key,
      repository,
      url,
      registries: distinct(entries.map(entry => entry.source.registry)),
      installations: distinct(entries.map(entry => entry.installation)).sort(
        compareText,
      ),
      states: SOURCE_STATES.flatMap(({ state, label, tone }) => {
        const on = entries.filter(entry => entry.state === state);
        return on.length === 0
          ? []
          : [
              {
                state,
                label,
                tone,
                installations: distinct(
                  on.map(entry => entry.installation),
                ).sort(compareText),
                reasons: distinct(on.map(entry => entry.reason)),
              },
            ];
      }),
      addedBy: distinct(
        entries.map(entry => entry.source.addedBy ?? CONFIGURED_SOURCE),
      ),
      slackChannels: distinct(entries.map(entry => entry.source.slackChannel)),
    }))
    .sort((a, b) => compareText(a.repository, b.repository));
}
