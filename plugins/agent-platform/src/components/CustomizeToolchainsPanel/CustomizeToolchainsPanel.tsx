import { useCallback, useMemo } from 'react';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import {
  Alert,
  Cell,
  CellText,
  type ColumnConfig,
  Flex,
  Table,
  Text,
} from '@backstage/ui';
import {
  type CatalogFacet,
  CatalogFilterBar,
  CatalogNoMatch,
  DateComponent,
  EmptyStateCard,
  ExternalCellText,
  ExternalLink,
  type FittingTier,
  INITIAL_ROWS,
  LoadingIndicator,
  PageSection,
  ShowMore,
  StackedRowList,
  type StackedRowItem,
  StatusDot,
  safeWebURL,
  useCatalogFilters,
  useFittingColumns,
  useNow,
  useVisibleSort,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  useScopedToolchainInstallations,
  useToolchainDescription,
  useToolchainLists,
  useToolchainSourceLists,
} from '../../hooks/useToolchainManager';
import { usePortalSessionEnded } from '../../hooks/usePortalSessionEnded';
import { toolchainDetailRouteRef } from '../../routes';
import {
  sharedIdentityReason,
  sharedIdentityTitle,
} from '@giantswarm/backstage-plugin-muster-react';
import { listOf } from '../../lib/listOf';
import {
  imageTag,
  sharedToolchainNames,
  TOOLCHAIN_SOURCE_PARAM,
  TOOLCHAINS_BLOCKED,
  TOOLCHAINS_VIA,
  type Toolchain,
  type ToolchainList,
} from '../../lib/toolchainManager';
import { AddToolchainSourceButton } from '../AddToolchainSourceDialog';
import { PortalSessionEndedAlert } from '../PortalSessionEndedAlert';
import { SharedIdentityNote } from '../SharedIdentityNote';
import { ToolchainGrantPrompt } from '../ToolchainGrantPrompt';
import { ToolchainReadFailure } from '../ToolchainReadFailure';
import { ToolchainsUnchecked } from '../ToolchainsUnchecked';
import {
  searchToolchainRows,
  sortToolchainRows,
  sourceRows,
  type SourceRow,
  type ToolchainRow,
  toolchainRows,
  TOOLCHAINS_DEFAULT_SORT,
} from './toolchainRows';

export type CustomizeToolchainsPanelProps = {
  search: string;
};

/** The tools the toolchain's newest version declares, read from its image. */
function useToolsOf(row: ToolchainRow) {
  const description = useToolchainDescription(row.installation, row.name, {
    source: row.source,
  });
  const tools = description.data?.toolchain?.tools;
  return {
    isPending: description.isPending,
    error: description.error,
    text: tools
      ?.map(tool => tool.name)
      .sort((a, b) => a.localeCompare(b))
      .join(', '),
  };
}

function ToolsCell({ row }: { row: ToolchainRow }) {
  const tools = useToolsOf(row);
  if (tools.isPending) {
    return <CellText title="…" />;
  }
  if (tools.text === undefined) {
    return <CellText title="—" description={tools.error?.message} />;
  }
  return <CellText title={tools.text} />;
}

/** The tools as a stacked row's description. */
function ToolsText({ row }: { row: ToolchainRow }) {
  const tools = useToolsOf(row);
  return <>{tools.text ?? (tools.isPending ? '…' : '—')}</>;
}

/**
 * "0.6.1 · 4 older": the newest version and how many came before it, short
 * enough for its column whatever the count. Without a list of versions, the
 * newest the toolchain names.
 */
export function shortVersionsLabel(toolchain: Toolchain): string {
  const [newest, ...older] = (toolchain.versions ?? []).map(imageTag);
  if (newest === undefined) {
    return toolchain.version ? imageTag(toolchain.version) : '—';
  }
  return older.length > 0 ? `${newest} · ${older.length} older` : newest;
}

/** A toolchain's versions, newest first, and how long ago the newest came. */
function VersionsCell({
  toolchain,
  now,
}: {
  toolchain: Toolchain;
  now: number;
}) {
  return (
    <Cell>
      <Text as="p" variant="body-medium">
        {shortVersionsLabel(toolchain)}
      </Text>
      {toolchain.publishedAt && (
        <Text as="p" variant="body-small" color="secondary">
          Latest{' '}
          <DateComponent value={toolchain.publishedAt} relative now={now} />
        </Text>
      )}
    </Cell>
  );
}

const COLUMN_MIN_WIDTHS = {
  name: 160,
  // "0.6.1 · 12 older", and "Latest 59 minutes ago" under it.
  versions: 170,
  tools: 160,
  // "Environment" with its sort arrow.
  installation: 140,
} as const;

/** Left out first; its value joins the repository under the name. */
const DROPPED_FIRST = ['installation'] as const;

/** One read per installation, with the installation it is of. */
type InstallationRead<T> = {
  installation: string;
  isPending: boolean;
  error: Error | null;
  data?: T;
  /** When `data` was read: it changes with it. */
  dataUpdatedAt: number;
  refetch: () => unknown;
};

/** Changes when any read's data does: the key of what is built from them. */
function readsKey(reads: readonly InstallationRead<unknown>[]): string {
  return reads
    .map(read => `${read.installation}@${read.dataUpdatedAt}`)
    .join(' ');
}

/**
 * The toolchains of every installation in scope as one table, an Environment
 * column naming each row's installation where there are several, with what
 * could not be read above it.
 */
function ToolchainsList({
  reads,
  search,
  showsInstallation,
}: {
  reads: InstallationRead<ToolchainList>[];
  search: string;
  showsInstallation: boolean;
}) {
  const now = useNow(60_000);
  const detailRoute = useRouteRef(toolchainDetailRouteRef);
  const key = readsKey(reads);
  const { rows, shared } = useMemo(() => {
    const listed = reads.filter(read => read.data && !read.data.status);
    return {
      rows: toolchainRows(
        listed.map(read => ({
          installation: read.installation,
          toolchains: read.data!.toolchains,
        })),
      ),
      // A name two offered sources of one installation publish opens the
      // page of the row's source.
      shared: new Map(
        listed.map(read => [
          read.installation,
          sharedToolchainNames(read.data!.toolchains),
        ]),
      ),
    };
    // `reads` is new on every render; `key` changes with their data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const hrefOf = useCallback(
    (row: ToolchainRow) => {
      const path = detailRoute?.({
        installation: row.installation,
        name: row.name,
      });
      return path && shared.get(row.installation)?.has(row.name)
        ? `${path}?${TOOLCHAIN_SOURCE_PARAM}=${encodeURIComponent(row.source)}`
        : path;
    },
    [detailRoute, shared],
  );

  const facets = useMemo<CatalogFacet<ToolchainRow>[]>(
    () => [{ id: 'source', label: 'Source', value: row => row.repository }],
    [],
  );
  const searched = useMemo(
    () => searchToolchainRows(rows, search, showsInstallation),
    [rows, search, showsInstallation],
  );
  const filters = useCatalogFilters({ items: rows, searched, facets });

  const columnsFor = useCallback(
    (tier: FittingTier): ColumnConfig<ToolchainRow>[] => [
      {
        id: 'name',
        label: 'Toolchain',
        isRowHeader: true,
        isSortable: true,
        defaultWidth: '2fr',
        cell: row => (
          <CellText
            title={row.name}
            href={hrefOf(row)}
            description={
              tier !== 'full' && showsInstallation
                ? `${row.repository} · ${row.installation}`
                : row.repository
            }
          />
        ),
      },
      {
        id: 'versions',
        label: 'Versions',
        isSortable: true,
        defaultWidth: '1fr',
        cell: row => <VersionsCell toolchain={row} now={now} />,
      },
      {
        id: 'tools',
        label: 'Tools',
        defaultWidth: '3fr',
        cell: row => <ToolsCell row={row} />,
      },
      ...(showsInstallation
        ? ([
            {
              id: 'installation',
              label: 'Environment',
              isSortable: true,
              defaultWidth: '1fr',
              cell: (row: ToolchainRow) => (
                <Cell>
                  <Text variant="body-medium" truncate title={row.installation}>
                    {row.installation}
                  </Text>
                </Cell>
              ),
            },
          ] satisfies ColumnConfig<ToolchainRow>[])
        : []),
    ],
    [hrefOf, now, showsInstallation],
  );
  const fit = useFittingColumns(columnsFor, {
    minWidths: COLUMN_MIN_WIDTHS,
    dropFirst: DROPPED_FIRST,
  });
  const { sort, onSortChange } = useVisibleSort(
    TOOLCHAINS_DEFAULT_SORT,
    TOOLCHAINS_DEFAULT_SORT,
    fit.hiddenIds,
  );
  // The stacked rows have no headers to sort by: the default order.
  const sorted = useMemo(
    () =>
      sortToolchainRows(
        filters.filtered,
        fit.isCompact ? TOOLCHAINS_DEFAULT_SORT : sort,
      ),
    [filters.filtered, fit.isCompact, sort],
  );
  const stackedOf = (row: ToolchainRow): StackedRowItem => {
    const href = hrefOf(row);
    return {
      id: row.id,
      title: row.name,
      ...(href ? { href } : {}),
      facts: [
        shortVersionsLabel(row),
        showsInstallation && row.installation,
        row.repository,
      ],
      description: <ToolsText row={row} />,
    };
  };

  const failures = reads.filter(read => read.error);
  const grants = reads.filter(read => read.data?.status);
  const unreachable = unreachableAlerts(reads, showsInstallation);
  // An installation still being read may add rows: the list says so, and
  // says neither "none" nor "no match" until every one answered.
  const pending = reads
    .filter(read => read.isPending)
    .map(read => read.installation);
  const isReading = rows.length === 0 && pending.length > 0;
  const shown = filters.filtered.length;

  let body;
  if (isReading) {
    body = <LoadingIndicator label="Reading the toolchains…" />;
  } else if (rows.length === 0) {
    body =
      failures.length > 0 || grants.length > 0 ? null : (
        <EmptyStateCard
          title="No toolchains published yet"
          description="A toolchain is published once its source’s CI checked it. Create one, or add a source that has some."
        />
      );
  } else if (shown === 0) {
    body =
      pending.length > 0 ? null : (
        <CatalogNoMatch
          plural="toolchains"
          search={search}
          isFiltered={filters.isFiltered}
          onClearFilters={filters.clear}
        />
      );
  } else {
    // Only the rows shown read their tools (one `describe_toolchain` each):
    // the rest wait behind Show more.
    body = (
      <ShowMore items={sorted} initial={INITIAL_ROWS} noun="toolchain">
        {page =>
          fit.isCompact ? (
            <StackedRowList
              aria-label="Toolchains"
              rows={page.map(stackedOf)}
            />
          ) : (
            <Table<ToolchainRow>
              aria-label="Toolchains"
              columnConfig={fit.columns}
              data={page}
              sort={{ descriptor: sort, onSortChange }}
              pagination={{ type: 'none' }}
            />
          )
        }
      </ShowMore>
    );
  }

  return (
    <Flex direction="column" gap="5">
      <CatalogFilterBar
        dimensions={filters.dimensions}
        onSelect={filters.select}
        // While nothing matches, the message below offers the way back: one
        // "Clear filters", not two.
        onClear={shown > 0 || pending.length > 0 ? filters.clear : undefined}
      />
      {rows.length > 0 && pending.length > 0 && (
        <LoadingIndicator
          label={`Reading the toolchains on ${listOf(pending)}…`}
        />
      )}
      {failures.map(read => (
        <ToolchainReadFailure
          key={read.installation}
          installation={read.installation}
          error={read.error!}
          title={`The toolchains on ${read.installation} could not be read`}
          onRetry={read.refetch}
        />
      ))}
      {grants.map(read => (
        <InstallationGrant
          key={read.installation}
          installation={read.installation}
          answer={read.data!}
          showsInstallation={showsInstallation}
        />
      ))}
      {unreachable.map(alert => (
        <Alert
          key={alert.key}
          status="warning"
          title={alert.title}
          description={alert.description}
        />
      ))}
      {/* Measured whatever it holds, so the layout is known before the
          rows arrive. */}
      <div ref={fit.ref}>{body}</div>
    </Flex>
  );
}

/**
 * The sources whose toolchains could not be read, once each: a source
 * unreadable on several installations names them in one alert.
 */
function unreachableAlerts(
  reads: InstallationRead<ToolchainList>[],
  showsInstallation: boolean,
): { key: string; title: string; description: string }[] {
  const bySource = new Map<
    string,
    { repository: string; installations: string[]; reasons: Set<string> }
  >();
  for (const read of reads) {
    for (const source of read.data?.unreachable ?? []) {
      const key = source.repository.toLowerCase();
      const entry = bySource.get(key) ?? {
        repository: source.repository,
        installations: [],
        reasons: new Set<string>(),
      };
      entry.installations.push(read.installation);
      if (source.reason) {
        entry.reasons.add(source.reason);
      }
      bySource.set(key, entry);
    }
  }
  return [...bySource.entries()].map(([key, entry]) => ({
    key,
    title: `The toolchains of ${entry.repository} could not be read${
      showsInstallation ? ` on ${listOf(entry.installations)}` : ''
    }`,
    description: [...entry.reasons].join(' '),
  }));
}

/** The grant an installation's read asks for, named where there are several. */
function InstallationGrant({
  installation,
  answer,
  showsInstallation,
}: {
  installation: string;
  answer: ToolchainList;
  showsInstallation: boolean;
}) {
  if (!showsInstallation) {
    return <ToolchainGrantPrompt installation={installation} answer={answer} />;
  }
  return (
    <Flex direction="column" gap="2">
      <Text variant="body-medium" weight="bold" as="h3">
        On {installation}
      </Text>
      <ToolchainGrantPrompt installation={installation} answer={answer} />
    </Flex>
  );
}

/**
 * A source's state on the installations it is on: one dot where they all
 * agree, else one per state with the installations it holds on, the one
 * that needs a look first. Why its toolchains could not be read, under it.
 */
function SourceStates({
  row,
  showsInstallation,
}: {
  row: SourceRow;
  showsInstallation: boolean;
}) {
  const differs = showsInstallation && row.states.length > 1;
  return (
    <Flex direction="column" gap="1">
      {row.states.map(group => (
        <Flex key={group.state} direction="column" gap="0.5">
          <Flex align="center" gap="1" style={{ flexWrap: 'wrap' }}>
            <StatusDot tone={group.tone} label={group.label} />
            {differs && (
              <Text variant="body-medium" color="secondary">
                on {listOf(group.installations)}
              </Text>
            )}
          </Flex>
          {group.reasons.map(reason => (
            <Text key={reason} as="p" variant="body-small" color="secondary">
              {reason}
            </Text>
          ))}
        </Flex>
      ))}
    </Flex>
  );
}

/** The repository's page on GitHub, a new tab; its name alone without one. */
function RepositoryLink({ row }: { row: SourceRow }) {
  const href = safeWebURL(row.url);
  return href ? (
    <ExternalLink href={href}>{row.repository}</ExternalLink>
  ) : (
    <>{row.repository}</>
  );
}

const SOURCE_COLUMN_MIN_WIDTHS = {
  repository: 160,
  installations: 130,
  // "Toolchains can’t be read" with its dot.
  state: 220,
  addedBy: 120,
} as const;

/** Left out first; their values join the repository under its name. */
const SOURCE_DROPPED_FIRST = ['installations'] as const;

/**
 * The sources of every installation in scope, once each (`sourceRows`):
 * where it is configured, its state on each, who added it. Add source asks
 * which environment where there are several.
 */
function SourcesSection({
  installations,
  toolchainReads,
  showsInstallation,
}: {
  installations: string[];
  toolchainReads: InstallationRead<ToolchainList>[];
  showsInstallation: boolean;
}) {
  const lists = useToolchainSourceLists(installations);
  const reads = installations.map((installation, index) => ({
    installation,
    query: lists[index],
    toolchains: toolchainReads[index],
  }));
  const key = `${reads
    .map(read => `${read.installation}@${read.query.dataUpdatedAt}`)
    .join(' ')} ${readsKey(toolchainReads)}`;
  const rows = useMemo(
    () =>
      sourceRows(
        reads
          .filter(read => read.query.data && !read.query.data.status)
          .map(read => ({
            installation: read.installation,
            sources: read.query.data!.sources,
            unreachable: read.toolchains?.data?.unreachable,
          })),
      ),
    // `reads` is new on every render; `key` changes with their data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  // An installation whose toolchains could not be read or ask for a grant
  // says so above, once: its sources' read fails the same way.
  const failures = reads.filter(
    read => read.query.error && !read.toolchains?.error,
  );
  const grants = reads.filter(
    read => read.query.data?.status && !read.toolchains?.data?.status,
  );

  const columnsFor = useCallback(
    (tier: FittingTier): ColumnConfig<SourceRow>[] => [
      {
        id: 'repository',
        label: 'Repository',
        isRowHeader: true,
        defaultWidth: '2fr',
        cell: row => (
          <ExternalCellText
            title={row.repository}
            href={safeWebURL(row.url)}
            description={[
              row.registries.join(', '),
              // Narrow, the Environments column is left out.
              tier !== 'full' &&
                showsInstallation &&
                row.installations.join(', '),
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        ),
      },
      ...(showsInstallation
        ? ([
            {
              id: 'installations',
              label: 'Environments',
              defaultWidth: '1fr',
              cell: (row: SourceRow) => (
                <Cell>
                  <Text as="p" variant="body-medium">
                    {row.installations.join(', ')}
                  </Text>
                </Cell>
              ),
            },
          ] satisfies ColumnConfig<SourceRow>[])
        : []),
      {
        id: 'state',
        label: 'State',
        defaultWidth: '1.5fr',
        cell: row => (
          <Cell>
            <SourceStates row={row} showsInstallation={showsInstallation} />
          </Cell>
        ),
      },
      {
        id: 'addedBy',
        label: 'Added by',
        defaultWidth: '1fr',
        cell: row => (
          <CellText
            title={row.addedBy.join(', ')}
            description={row.slackChannels.join(', ') || undefined}
          />
        ),
      },
    ],
    [showsInstallation],
  );
  const fit = useFittingColumns(columnsFor, {
    minWidths: SOURCE_COLUMN_MIN_WIDTHS,
    dropFirst: SOURCE_DROPPED_FIRST,
  });

  // A source's state on an installation takes its sources and its
  // toolchains (which say where a source can't be read): until both are in,
  // the list may be missing a source or a state.
  const pending = reads
    .filter(read => read.query.isPending || read.toolchains?.isPending)
    .map(read => read.installation);

  let body;
  if (rows.length === 0 && pending.length > 0) {
    body = <LoadingIndicator label="Reading the toolchain sources…" />;
  } else if (rows.length === 0) {
    body = null;
  } else if (fit.isCompact) {
    body = (
      <StackedRowList
        aria-label="Toolchain sources"
        rows={rows.map(row => ({
          id: row.id,
          title: <RepositoryLink row={row} />,
          facts: [
            showsInstallation && row.installations.join(', '),
            row.addedBy.join(', '),
            row.registries.join(', '),
          ],
          details: (
            <SourceStates row={row} showsInstallation={showsInstallation} />
          ),
        }))}
      />
    );
  } else {
    body = (
      <Table<SourceRow>
        aria-label="Toolchain sources"
        columnConfig={fit.columns}
        data={rows}
        pagination={{ type: 'none' }}
      />
    );
  }
  return (
    <PageSection
      title="Sources"
      description="The repositories whose CI checks and publishes the toolchains, each listed once with the environments it is on. An added source offers its toolchains once an owner of the installation approves it."
      action={<AddToolchainSourceButton installations={installations} />}
    >
      <Flex direction="column" gap="3">
        {failures.map(read => (
          <ToolchainReadFailure
            key={read.installation}
            installation={read.installation}
            error={read.query.error!}
            title={
              showsInstallation
                ? `The toolchain sources on ${read.installation} could not be read`
                : 'The toolchain sources could not be read'
            }
            onRetry={read.query.refetch}
          />
        ))}
        {grants.map(read => (
          <InstallationGrant
            key={read.installation}
            installation={read.installation}
            answer={{ ...read.query.data!, toolchains: [] }}
            showsInstallation={showsInstallation}
          />
        ))}
        {rows.length > 0 && pending.length > 0 && (
          <LoadingIndicator
            label={`Reading the toolchain sources on ${listOf(pending)}…`}
          />
        )}
        {/* Measured whatever it holds, so the layout is known before the
            rows arrive. */}
        <div ref={fit.ref}>{body}</div>
      </Flex>
    </PageSection>
  );
}

/** The toolchains and the sources of the installations in scope. */
function ToolchainsAndSources({
  installations,
  search,
}: {
  installations: string[];
  search: string;
}) {
  const lists = useToolchainLists(installations);
  const reads: InstallationRead<ToolchainList>[] = installations.map(
    (installation, index) => ({
      installation,
      isPending: lists[index].isPending,
      error: lists[index].error,
      data: lists[index].data,
      dataUpdatedAt: lists[index].dataUpdatedAt,
      refetch: lists[index].refetch,
    }),
  );
  const showsInstallation = installations.length > 1;
  return (
    <>
      <ToolchainsList
        reads={reads}
        search={search}
        showsInstallation={showsInstallation}
      />
      <SourcesSection
        installations={installations}
        toolchainReads={reads}
        showsInstallation={showsInstallation}
      />
    </>
  );
}

/**
 * The Toolchains tab of the shell's Customize screen: the toolchains the
 * sources of the installations in scope with the toolchain-manager publish,
 * as one table with each row's environment, each with its versions and its
 * newest version's tools; then the sources, each once with the environments
 * it is on, and Add source. A toolchain's name opens its page. Read as the
 * person, with their grant of the toolchain-manager's GitHub App, which it
 * asks for first.
 *
 * Every column while their minimums fit; without Environment, named under
 * the toolchain, below that; a stacked row per toolchain below that and at
 * phone width.
 */
export function CustomizeToolchainsPanel({
  search,
}: CustomizeToolchainsPanelProps) {
  const { installations, sharedIdentity, hasToolchains, unchecked, recheck } =
    useScopedToolchainInstallations();
  // The portal refused the session token: the reads of every installation's
  // toolchains, sources and tools fail the same way until a sign-in, which
  // is the one thing to say.
  const sessionEnded = usePortalSessionEnded();
  if (sessionEnded) {
    return <PortalSessionEndedAlert />;
  }

  if (hasToolchains === false) {
    return sharedIdentity.length > 0 ? (
      <EmptyStateCard
        title={sharedIdentityTitle(TOOLCHAINS_BLOCKED, sharedIdentity)}
        description={sharedIdentityReason(TOOLCHAINS_VIA, sharedIdentity)}
      />
    ) : (
      <EmptyStateCard
        title="Toolchains are not available here"
        description="No environment in scope runs the toolchain-manager. Pick another environment, or ask your platform team to turn toolchains on."
      />
    );
  }
  if (hasToolchains === 'unchecked') {
    return <ToolchainsUnchecked unchecked={unchecked} onRetry={recheck} />;
  }
  if (hasToolchains === undefined) {
    return <LoadingIndicator label="Reading the toolchains…" />;
  }
  return (
    <Flex direction="column" gap="7">
      <Text variant="body-medium" color="secondary">
        The tools a coding agent’s session mounts beside its harness, each
        version published from a source repository. Pick them when you start a
        session, or keep the agent’s defaults.
      </Text>
      <SharedIdentityNote
        installations={sharedIdentity}
        blocked={TOOLCHAINS_BLOCKED}
        via={TOOLCHAINS_VIA}
      />
      <ToolchainsAndSources installations={installations} search={search} />
    </Flex>
  );
}
