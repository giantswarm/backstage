import { ReactNode, useCallback, useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useApi } from '@backstage/frontend-plugin-api';
import {
  Cell,
  CellText,
  ColumnConfig,
  Flex,
  Link,
  Table,
  Text,
} from '@backstage/ui';
import {
  type CatalogFacet,
  CatalogFilterBar,
  CatalogNoMatch,
  countNoun,
  EmptyStateCard,
  INITIAL_ROWS,
  LoadingIndicator,
  ShowMore,
  type StackedRowItem,
  StackedRowList,
  ROW_TAGS_MAX,
  type FittingTier,
  TABLE_NAME_COLUMN_MIN_WIDTH,
  TagList,
  TAGS_COLUMN_MIN_WIDTH,
  tagsFacet,
  useCatalogFilters,
  useFittingColumns,
  useNow,
  formatLocalDateFull,
} from '@giantswarm/backstage-plugin-ui-react';
import { isGitOpsManaged } from '../../lib/gitops';
import type { ToolEffect } from '@giantswarm/backstage-plugin-ui-react';
import { formatRelativeTime } from '../../lib/formatRelativeTime';
import { workflowEffect } from '../../lib/workflowDisplay';
import { workflowRunKeys } from '../../lib/workflowRunKeys';
import { workflowShapeLabel } from '../../lib/workflowShape';
import { ActiveInstallationNote } from '../ActiveInstallationNote';
import { useMainSessionEnd } from '@giantswarm/backstage-plugin-gs-react';
import {
  musterApiRef,
  type ToolSummary,
  type WorkflowExecutionListResponse,
  type MusterWorkflow,
  QueryClientProvider,
} from '@giantswarm/backstage-plugin-muster-react';
import { SESSION_ENDED_DESCRIPTION } from '../../lib/sessionEnded';
import { useMusterInstance, useMusterSession } from '../MusterInstanceProvider';
import { SessionGate, useToolCatalogue, useWorkflowPageLinks } from '../shared';
import { WorkflowEffectBadge } from '../shared';
import {
  LAST_RUN_LABELS,
  LAST_RUN_ORDER,
  LAST_RUNS_WINDOW,
  type LastRunState,
  lastRunStates,
} from './lastRuns';

export type CustomizeWorkflowsPanelProps = {
  search: string;
  /**
   * The way to create a workflow, for the installation shown — the UI makes
   * none itself (D11), so the app passes agent-platform's hand-off to the
   * workflow agent. Under the filters, and on an empty list too.
   */
  createAssist?: (installation: string) => ReactNode;
};

type Row = {
  id: string;
  name: string;
  description: string;
  category?: string;
  tags: string[];
  steps: string;
  /** Derived read-only hint of `workflow_<name>`; absent while unknown. */
  effect?: ToolEffect;
  runs?: string;
  lastRunAt?: string;
  source: string;
};

/**
 * "12 runs · 2 days ago", "No runs yet": the age in full, never "about".
 * "Last run 2 days ago" where muster does not say how many there are.
 */
export function runsLabel(
  response: WorkflowExecutionListResponse,
  now = Date.now(),
): string {
  if (response.total === 0) {
    return 'No runs yet';
  }
  const latest = formatRelativeTime(response.executions?.[0]?.started_at, {
    strict: true,
    now,
  });
  if (response.total === null) {
    return latest ? `Last run ${latest}` : 'Has runs';
  }
  const runs = countNoun(response.total, 'run');
  return latest ? `${runs} · ${latest}` : runs;
}

const SOURCE_LABELS = {
  gitops: 'GitOps',
  manual: 'Manually added',
} as const;

/**
 * Each column's minimum width, px: its header and its usual value at 14px,
 * plus the cell's 24px padding, measured. All seven sum to 959px, so they fit
 * the Customize content column (984px at most) with room for the 24px the
 * layout needs above its minimum to come back after a narrower window.
 */
const WORKFLOW_COLUMN_MIN_WIDTHS: Readonly<Record<string, number>> = {
  name: TABLE_NAME_COLUMN_MIN_WIDTH,
  // "maintenance".
  category: 105,
  tags: TAGS_COLUMN_MIN_WIDTH,
  // "12 steps"; a grouped shape ("4 tool steps in 1 loop") ends in an
  // ellipsis, with the rest on hover and on the workflow's page.
  steps: 78,
  // The "Changes things" badge.
  effect: 123,
  // "123 runs · 59 minutes ago" on one line.
  runs: 186,
  // "Manually added".
  source: 123,
};

/**
 * The columns a card too narrow for every one leaves out first: their
 * values go under the name.
 */
const WORKFLOW_COLUMNS_DROPPED_FIRST: readonly string[] = [
  'category',
  'tags',
  'source',
];

/**
 * The name cell of the narrow table: the name (the row's link), then the
 * category, source and description on one line, then the tags, so what the
 * hidden columns held, and what a filter matched, stays on the row.
 */
function NarrowNameCell({ row, href }: { row: Row; href?: string }) {
  const description = [row.category, row.source, row.description]
    .filter(Boolean)
    .join(' · ');
  return (
    <Cell>
      <Flex direction="column" gap="1" style={{ minWidth: 0 }}>
        {href ? (
          <Link href={href} variant="body-medium" truncate title={row.name}>
            {row.name}
          </Link>
        ) : (
          <Text as="p" variant="body-medium" truncate title={row.name}>
            {row.name}
          </Text>
        )}
        <Text
          as="p"
          variant="body-medium"
          color="secondary"
          truncate
          title={description}
        >
          {description}
        </Text>
        {row.tags.length > 0 && <TagList tags={row.tags} max={ROW_TAGS_MAX} />}
      </Flex>
    </Cell>
  );
}

/**
 * One rendered page of the table. The run queries live here, not above the
 * ShowMore, so only the workflows on screen ask muster for their latest run:
 * 300 workflows used to mean 300 `listExecutions` requests on open and again
 * on every search keystroke. A page is 20 workflows, and react-query's cache
 * (keyed per workflow, 30 s fresh) means a keystroke that keeps a workflow on
 * the page does not ask again.
 */
function WorkflowRows({
  workflows,
  installation,
  hasSession,
  tools,
  hasCategory,
  hasTags,
}: {
  workflows: MusterWorkflow[];
  installation: string;
  hasSession: boolean;
  tools: ToolSummary[] | undefined;
  /** Whether any workflow listed has a category; else the column takes no room. */
  hasCategory: boolean;
  /** Whether any workflow listed has tags; else the column takes no room. */
  hasTags: boolean;
}) {
  const musterApi = useApi(musterApiRef);
  const workflowLinks = useWorkflowPageLinks();
  const now = useNow(60_000, hasSession);
  const hrefOf = useCallback(
    (row: Row) => workflowLinks.workflow(row.name, installation),
    [workflowLinks, installation],
  );

  // muster lists executions newest first, so one per workflow gives the
  // latest run, and `total` counts them all (muster 6 gives none).
  const runs = useQueries({
    queries: workflows.map(workflow => ({
      // The workflow page's own latest-run read: the same request.
      queryKey: workflowRunKeys.latest(installation, workflow.getName()),
      queryFn: () =>
        musterApi.listExecutions({
          workflowName: workflow.getName(),
          limit: 1,
          installation,
        }),
      enabled: hasSession,
      staleTime: 30_000,
    })),
  });

  const rows = workflows.map<Row>((workflow, index) => {
    const response = runs[index]?.data;
    const effect = workflowEffect(workflow.getName(), tools);
    const category = workflow.getCategory();
    return {
      id: workflow.getName(),
      name: workflow.getName(),
      description: workflow.getDescription() ?? '',
      ...(category ? { category } : {}),
      tags: workflow.getTags(),
      // The steps at every depth: a loop's steps count, not only the loop.
      steps: workflowShapeLabel(workflow.getSteps()),
      ...(effect ? { effect } : {}),
      ...(response
        ? {
            runs: runsLabel(response, now),
            lastRunAt: response.executions?.[0]?.started_at,
          }
        : {}),
      source: SOURCE_LABELS[isGitOpsManaged(workflow) ? 'gitops' : 'manual'],
    };
  });

  const columnsFor = useCallback(
    (tier: FittingTier): ColumnConfig<Row>[] => [
      {
        id: 'name',
        label: 'Workflow',
        isRowHeader: true,
        defaultWidth: '3fr',
        // The name is the row's link (M21): reachable by keyboard and opens
        // in a new tab on cmd/middle-click; the whole row stays clickable too.
        // Narrow, the category, source and tags go under it.
        cell: row =>
          tier === 'narrow' ? (
            <NarrowNameCell row={row} href={hrefOf(row)} />
          ) : (
            <CellText
              title={row.name}
              description={row.description}
              href={hrefOf(row)}
            />
          ),
      },
      {
        id: 'category',
        label: 'Category',
        defaultWidth: '1fr',
        isHidden: !hasCategory,
        cell: row => <CellText title={row.category ?? ''} />,
      },
      {
        id: 'tags',
        label: 'Tags',
        defaultWidth: '1.4fr',
        isHidden: !hasTags,
        cell: row => (
          <Cell>
            <TagList tags={row.tags} max={ROW_TAGS_MAX} />
          </Cell>
        ),
      },
      {
        id: 'steps',
        label: 'Steps',
        defaultWidth: '1.4fr',
        cell: row => <CellText title={row.steps} />,
      },
      {
        id: 'effect',
        label: 'Access',
        defaultWidth: '1.2fr',
        // Always the same outer element: react-aria's table collection caches
        // the rendered cells, and a cell whose element type changes when the
        // catalogue resolves suspends the whole update. A row without a known
        // hint stays empty, claiming nothing.
        cell: row => (
          <Cell>
            {row.effect ? <WorkflowEffectBadge effect={row.effect} /> : null}
          </Cell>
        ),
      },
      {
        id: 'runs',
        label: 'Runs',
        defaultWidth: '1.5fr',
        cell: row => (
          <Cell>
            <span
              title={
                row.lastRunAt ? formatLocalDateFull(row.lastRunAt) : undefined
              }
            >
              {row.runs}
            </span>
          </Cell>
        ),
      },
      {
        id: 'source',
        label: 'Source',
        defaultWidth: '1.2fr',
        cell: row => <CellText title={row.source} />,
      },
    ],
    [hasCategory, hasTags, hrefOf],
  );
  // Every column while their minimums fit the card; without category, tags
  // and source below that; stacked rows below that and at phone width.
  const fit = useFittingColumns(columnsFor, {
    minWidths: WORKFLOW_COLUMN_MIN_WIDTHS,
    dropFirst: WORKFLOW_COLUMNS_DROPPED_FIRST,
  });

  let list;
  if (fit.isCompact) {
    // The compact layout, at phone width and in a card too narrow for the
    // narrow columns (T22 B9): a stacked row per workflow, the name (the
    // row's link) and its access badge, then category · tags · steps · runs ·
    // source, then two lines of what it does.
    const items = rows.map<StackedRowItem>(row => {
      const href = hrefOf(row);
      return {
        id: row.id,
        title: row.name,
        ...(href ? { href } : {}),
        ...(row.effect
          ? { status: <WorkflowEffectBadge effect={row.effect} /> }
          : {}),
        facts: [
          row.category,
          row.tags.length > 0 ? (
            <TagList tags={row.tags} max={ROW_TAGS_MAX} />
          ) : null,
          row.steps,
          row.runs,
          row.source,
        ],
        ...(row.description ? { description: row.description } : {}),
      };
    });
    list = <StackedRowList rows={items} aria-label="Workflows" />;
  } else {
    list = (
      <Table<Row>
        columnConfig={fit.columns}
        data={rows}
        // Never bui's page mode: it draws its pagination footer even at three
        // rows. ShowMore above windows the sorted list instead.
        pagination={{ type: 'none' }}
        rowConfig={{ getHref: hrefOf }}
      />
    );
  }
  return <div ref={fit.ref}>{list}</div>;
}

function WorkflowsTable({
  search,
  installation,
  createAssist,
}: {
  search: string;
  installation: string;
  createAssist?: CustomizeWorkflowsPanelProps['createAssist'];
}) {
  const { workflows, activeInstallationInfo } = useMusterInstance();
  const session = useMusterSession();
  const hasSession =
    session.authenticated || !(activeInstallationInfo?.requiresAuth ?? false);

  // The whole per-session tool catalogue, one call: it carries the derived
  // readOnlyHint of every `workflow_<name>` tool. The hint is per-session, so
  // it is read here rather than off the CRs.
  const catalogue = useToolCatalogue(installation, hasSession);

  // The Last run filter's one read (T49): the installation's newest runs,
  // one request however many workflows there are.
  const musterApi = useApi(musterApiRef);
  const lastRuns = useQuery({
    queryKey: workflowRunKeys.lastRuns(installation),
    queryFn: () =>
      musterApi.listExecutions({ installation, limit: LAST_RUNS_WINDOW }),
    enabled: hasSession,
    staleTime: 30_000,
  });
  const facets = useMemo<CatalogFacet<MusterWorkflow>[]>(() => {
    const tags = tagsFacet<MusterWorkflow>(workflow => workflow.getTags());
    if (!lastRuns.data) {
      return [tags];
    }
    const stateOf = lastRunStates(lastRuns.data);
    return [
      {
        id: 'lastRun',
        label: 'Last run',
        value: workflow => stateOf(workflow.getName()),
        optionLabel: value => LAST_RUN_LABELS[value as LastRunState] ?? value,
        order: LAST_RUN_ORDER,
      },
      tags,
    ];
  }, [lastRuns.data]);

  const needle = search.trim().toLowerCase();
  // Sorted before ShowMore slices it, so the first page is the first 20 by
  // name, not whichever 20 the CR list happened to return first.
  const sorted = useMemo(
    () => [...workflows].sort((a, b) => a.getName().localeCompare(b.getName())),
    [workflows],
  );
  const searched = useMemo(
    () =>
      needle
        ? sorted.filter(workflow =>
            [
              workflow.getName(),
              workflow.getDescription() ?? '',
              workflow.getCategory() ?? '',
              ...workflow.getTags(),
            ].some(field => field.toLowerCase().includes(needle)),
          )
        : sorted,
    [sorted, needle],
  );
  const filters = useCatalogFilters({ items: sorted, searched, facets });
  const visible = filters.filtered;
  // From every workflow listed, not the page shown: Show more must not add a
  // column and move the table to another layout.
  const hasCategory = visible.some(workflow => workflow.getCategory());
  const hasTags = visible.some(workflow => workflow.getTags().length > 0);

  const assist = createAssist?.(installation);
  if (workflows.length === 0) {
    return (
      <Flex direction="column" gap="4">
        {assist}
        <EmptyStateCard
          title="No workflows yet"
          description="Workflows run a sequence of tool calls as one tool agents can use."
        />
      </Flex>
    );
  }
  const list =
    visible.length === 0 ? (
      <CatalogNoMatch
        plural="workflows"
        search={search}
        isFiltered={filters.isFiltered}
        onClearFilters={filters.clear}
      />
    ) : (
      // Keyed on the search and filters, so a new query starts again from
      // its first page.
      <ShowMore
        key={`${needle}|${filters.key}`}
        items={visible}
        initial={INITIAL_ROWS}
        noun="workflow"
      >
        {page => (
          <WorkflowRows
            workflows={page}
            installation={installation}
            hasSession={hasSession}
            tools={catalogue.data?.tools ?? undefined}
            hasCategory={hasCategory}
            hasTags={hasTags}
          />
        )}
      </ShowMore>
    );
  return (
    <Flex direction="column" gap="4">
      <CatalogFilterBar
        dimensions={filters.dimensions}
        onSelect={filters.select}
        onClear={filters.clear}
      />
      {!hasSession && (
        <SessionGate
          session={session}
          installation={installation}
          context="Run counts and the read-only badge need a Muster session."
        />
      )}
      {assist}
      {list}
    </Flex>
  );
}

function Panel({ search, createAssist }: CustomizeWorkflowsPanelProps) {
  const { activeInstallation, isLoading } = useMusterInstance();
  const sessionEnd = useMainSessionEnd();

  let body;
  if (sessionEnd && (isLoading || !activeInstallation)) {
    body = (
      <EmptyStateCard
        title="Could not read your workflows"
        description={SESSION_ENDED_DESCRIPTION}
      />
    );
  } else if (isLoading) {
    body = <LoadingIndicator label="Reading your workflows…" />;
  } else if (!activeInstallation) {
    body = (
      <EmptyStateCard
        title="No workflows here"
        description="None of your environments runs Muster, which runs workflows."
      />
    );
  } else {
    body = (
      <WorkflowsTable
        search={search}
        installation={activeInstallation}
        createAssist={createAssist}
      />
    );
  }
  return (
    <Flex direction="column" gap="2">
      <ActiveInstallationNote />
      {body}
    </Flex>
  );
}

/**
 * The Workflows tab of the shell's Customize screen — read-only (decision
 * D11): the active muster's workflows with their category, step count,
 * "Reads / Changes things" badge (the readOnlyHint muster derives on each
 * `workflow_<name>` tool, read-only only when every step's tool is), run
 * count with the latest run, and whether GitOps or muster's own store holds
 * the definition. Each row opens the workflow's page. Filtered by how the
 * last run went, once runs tell the workflows apart (T49), and by tags. Must be mounted
 * inside a `CustomizeMusterProvider`.
 */
export function CustomizeWorkflowsPanel(props: CustomizeWorkflowsPanelProps) {
  return (
    <QueryClientProvider>
      <Panel {...props} />
    </QueryClientProvider>
  );
}
