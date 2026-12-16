import { useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import {
  ButtonLink,
  Cell,
  CellText,
  type ColumnConfig,
  Flex,
  Table,
  Text,
} from '@backstage/ui';
import {
  type BreadcrumbItem,
  DateComponent,
  EmptyStateCard,
  formatCount,
  LoadingIndicator,
  PageSection,
  ShellPage,
  ShellPageFactsSkeleton,
  ShellPageTitleSkeleton,
  StackedRowList,
  type StackedRowItem,
  useFittingColumns,
  useNow,
} from '@giantswarm/backstage-plugin-ui-react';

import { useCustomizePaths } from '../../hooks/useCustomizePaths';
import { useEgressRemedy } from '../../hooks/useEgressRemedy';
import {
  type BlockedAgent,
  type BlockedDestination,
  type BlockedSession,
  useEgressBlocks,
} from '../../hooks/useEgressBlocks';
import { useSessionAgentIndex } from '../../hooks/useSessionAgentIndex';
import { BLOCK_WINDOW_LABELS, destinationIdOf } from '../../lib/egressBlocks';
import {
  BLOCKED_CONNECTIONS_COPY as COPY,
  EGRESS_ALERT_COPY,
  listInSentence,
} from '../../lib/egressCopy';
import { remedyNeedsAgent } from '../../lib/egressRemedy';
import {
  agentDetailRouteRef,
  blockedConnectionsRouteRef,
  sessionDetailRouteRef,
} from '../../routes';
import {
  BlockWindowSelect,
  blockWindowSearch,
  useBlockWindow,
} from '../BlockWindowSelect';
import { EgressRemedyText } from '../EgressRemedy';
import { SESSION_TITLE_FALLBACK } from '../SessionsDataProvider/helpers';

/** A destination's address, as its route carries it. */
export type BlockedDestinationParams = {
  installation: string;
  scheme: string;
  /** `-` for a host the gateway did not name. */
  host: string;
  /** `-` for a port it did not give. */
  port: string;
};

const AGENT_MIN_WIDTHS = {
  agent: 160,
  attempts: 112,
  lastSeen: 160,
  remedy: 280,
} as const;

const SESSION_MIN_WIDTHS = {
  session: 200,
  agent: 140,
  attempts: 112,
  lastSeen: 160,
} as const;

type AgentRow = BlockedAgent & { id: string };
type SessionRow = BlockedSession & { id: string };

/**
 * What the person can do about the destination for one agent: the
 * remedy the session page's alert offers (`useEgressRemedy`), read only
 * for this agent and only where the destination's scheme needs the agent.
 */
function AgentRemedy({
  agent,
  destination,
}: {
  agent: BlockedAgent;
  destination: BlockedDestination;
}) {
  const remedyFor = useEgressRemedy({
    installation: agent.installation,
    agent: { namespace: agent.namespace, name: agent.name },
    enabled: remedyNeedsAgent(destination.scheme),
  });
  return (
    <EgressRemedyText
      destination={destination}
      names={{ agent: agent.displayName, subject: agent.displayName }}
      remedy={remedyFor(destination.scheme)}
    />
  );
}

/** The person's own Session by its title; someone else's by its id. */
function sessionTitle(row: BlockedSession): string {
  return row.session ? (row.session.title ?? SESSION_TITLE_FALLBACK) : row.id;
}

function lastSeen(lastAt: number, now: number) {
  return (
    <DateComponent value={new Date(lastAt).toISOString()} relative now={now} />
  );
}

function AgentsSection({
  destination,
  now,
}: {
  destination: BlockedDestination;
  now: number;
}) {
  const agentRoute = useRouteRef(agentDetailRouteRef);
  const hrefOf = useCallback(
    (agent: BlockedAgent) =>
      agentRoute?.({
        installation: agent.installation,
        namespace: agent.namespace,
        name: agent.name,
      }),
    [agentRoute],
  );
  const columnsFor = useCallback(
    (): ColumnConfig<AgentRow>[] => [
      {
        id: 'agent',
        label: COPY.columns.agent,
        isRowHeader: true,
        defaultWidth: '1.2fr',
        cell: row => (
          <CellText
            title={row.displayName}
            description={row.namespace}
            href={hrefOf(row)}
          />
        ),
      },
      {
        id: 'attempts',
        label: COPY.columns.attempts,
        defaultWidth: '0.6fr',
        cell: row => <CellText title={formatCount(row.attempts)} />,
      },
      {
        id: 'lastSeen',
        label: COPY.columns.lastSeen,
        defaultWidth: '0.8fr',
        cell: row => (
          <Cell>
            <Text variant="body-medium">{lastSeen(row.lastAt, now)}</Text>
          </Cell>
        ),
      },
      {
        id: 'remedy',
        label: COPY.columns.remedy,
        defaultWidth: '2.4fr',
        cell: row => (
          <Cell>
            <AgentRemedy agent={row} destination={destination} />
          </Cell>
        ),
      },
    ],
    [destination, hrefOf, now],
  );
  const fit = useFittingColumns(columnsFor, { minWidths: AGENT_MIN_WIDTHS });
  const rows: AgentRow[] = destination.agents.map(agent => ({
    ...agent,
    id: `${agent.namespace}/${agent.name}`,
  }));
  const stacked: StackedRowItem[] = rows.map(row => {
    const href = hrefOf(row);
    return {
      id: row.id,
      title: row.displayName,
      ...(href ? { href } : {}),
      facts: [
        row.namespace,
        COPY.destination.meta(row.attempts),
        lastSeen(row.lastAt, now),
      ],
      // The remedy holds links, so it goes where a row may hold them.
      details: <AgentRemedy agent={row} destination={destination} />,
    };
  });

  let body;
  if (rows.length === 0) {
    let note: string = COPY.destination.noAgents;
    if (destination.sessionsUnread) {
      note = COPY.destination.sessionsUnread;
    }
    body = (
      <Text as="p" variant="body-medium" color="secondary">
        {note}
      </Text>
    );
  } else if (fit.isCompact) {
    body = (
      <StackedRowList
        aria-label={COPY.destination.agentsTitle}
        rows={stacked}
      />
    );
  } else {
    body = (
      <Table<AgentRow>
        aria-label={COPY.destination.agentsTitle}
        columnConfig={fit.columns}
        data={rows}
        pagination={{ type: 'none' }}
      />
    );
  }
  return (
    <PageSection
      title={COPY.destination.agentsTitle}
      description={
        rows.length > 0 ? COPY.destination.agentsDescription : undefined
      }
    >
      <div ref={fit.ref}>{body}</div>
    </PageSection>
  );
}

function SessionsSection({
  destination,
  now,
}: {
  destination: BlockedDestination;
  now: number;
}) {
  const sessionRoute = useRouteRef(sessionDetailRouteRef);
  // Only the person's own Sessions open: kagent shows them no one else's.
  const hrefOf = useCallback(
    (row: BlockedSession) =>
      row.session
        ? sessionRoute?.({
            installation: row.session.installation,
            sessionId: row.session.sessionId,
          })
        : undefined,
    [sessionRoute],
  );
  const columnsFor = useCallback(
    (): ColumnConfig<SessionRow>[] => [
      {
        id: 'session',
        label: COPY.columns.session,
        isRowHeader: true,
        defaultWidth: '2fr',
        cell: row => (
          <CellText
            title={sessionTitle(row)}
            description={row.notYours ? COPY.destination.notYours : undefined}
            href={hrefOf(row)}
          />
        ),
      },
      {
        id: 'agent',
        label: COPY.columns.agent,
        defaultWidth: '1fr',
        cell: row => (
          <CellText title={row.agent?.displayName ?? COPY.noAgentKnown} />
        ),
      },
      {
        id: 'attempts',
        label: COPY.columns.attempts,
        defaultWidth: '0.6fr',
        cell: row => <CellText title={formatCount(row.attempts)} />,
      },
      {
        id: 'lastSeen',
        label: COPY.columns.lastSeen,
        defaultWidth: '0.8fr',
        cell: row => (
          <Cell>
            <Text variant="body-medium">{lastSeen(row.lastAt, now)}</Text>
          </Cell>
        ),
      },
    ],
    [hrefOf, now],
  );
  const fit = useFittingColumns(columnsFor, { minWidths: SESSION_MIN_WIDTHS });
  const rows: SessionRow[] = destination.sessions.map(row => ({
    ...row,
    id: row.id,
  }));

  const others = destination.otherSessions;
  // Where some are not named, that sentence says it all.
  const noneNamed =
    rows.length === 0 && destination.sessionCount > 0 && others.count === 0
      ? COPY.destination.noSessions
      : undefined;
  const notes = [
    destination.sessionsUnread ? COPY.destination.sessionsUnread : noneNamed,
    others.count > 0
      ? (destination.ownershipKnown
          ? COPY.destination.otherSessions
          : COPY.destination.unnamedSessions)(
          others.count,
          others.attempts,
          listInSentence(others.namespaces),
          rows.length > 0,
        )
      : undefined,
    destination.unnamedActorAttempts > 0
      ? COPY.destination.unnamedActors(destination.unnamedActorAttempts)
      : undefined,
  ].filter((note): note is string => Boolean(note));

  let list = null;
  if (rows.length > 0 && fit.isCompact) {
    list = (
      <StackedRowList
        aria-label={COPY.destination.sessionsTitle}
        rows={rows.map(row => {
          const href = hrefOf(row);
          return {
            id: row.id,
            title: sessionTitle(row),
            ...(href ? { href } : {}),
            facts: [
              row.agent?.displayName,
              row.notYours ? COPY.destination.notYours : undefined,
              COPY.destination.meta(row.attempts),
              lastSeen(row.lastAt, now),
            ],
          };
        })}
      />
    );
  } else if (rows.length > 0) {
    list = (
      <Table<SessionRow>
        aria-label={COPY.destination.sessionsTitle}
        columnConfig={fit.columns}
        data={rows}
        pagination={{ type: 'none' }}
      />
    );
  }
  return (
    <PageSection title={COPY.destination.sessionsTitle}>
      <Flex direction="column" gap="3">
        <div ref={fit.ref}>{list}</div>
        {notes.map(note => (
          <Text key={note} as="p" variant="body-medium" color="secondary">
            {note}
          </Text>
        ))}
      </Flex>
    </PageSection>
  );
}

/** Why no egress setting can allow it, where none can; nothing otherwise. */
function allowanceNote(destination: BlockedDestination): string | undefined {
  switch (destination.allowance) {
    case 'not-http':
      return `${EGRESS_ALERT_COPY.tcpReason}. ${EGRESS_ALERT_COPY.remedy.tcp(
        'the agent',
        destination.host,
      )}`;
    case 'unnamed':
      return COPY.unnamedHostReason;
    default:
      return undefined;
  }
}

/**
 * One blocked destination's page, under Blocked outgoing connections: how
 * often the egress gateway refused it on its installation over the time
 * range (`?window=`), the agents of the person's Sessions that met it with
 * what allows it for each (`useEgressRemedy`, read only here), and the
 * Sessions: the person's named and linked, other people's counted.
 */
export function BlockedDestinationPage(params: BlockedDestinationParams) {
  const { customize, networkPolicies } = useCustomizePaths();
  const listRoute = useRouteRef(blockedConnectionsRouteRef);
  const [window, setWindow] = useBlockWindow();
  const agentIndex = useSessionAgentIndex();
  const blocks = useEgressBlocks({
    window,
    installation: params.installation,
    agentIndex,
  });
  const now = useNow(60_000);
  const id = destinationIdOf(params);
  const destination = blocks.destinations.find(
    candidate => candidate.id === id,
  );
  const listHref = listRoute && `${listRoute()}${blockWindowSearch(window)}`;
  const named =
    params.host === '-'
      ? COPY.unnamedHost
      : (destination?.name ??
        `${params.scheme}://${params.host}${params.port === '-' ? '' : `:${params.port}`}`);
  const breadcrumbs: BreadcrumbItem[] = [
    { label: 'Customize', href: customize },
    { label: 'Network policies', href: networkPolicies?.() },
    { label: COPY.title, href: listHref },
    { label: named },
  ];
  const frame = {
    breadcrumbs,
    documentTitle: [named, COPY.title],
    actions: <BlockWindowSelect value={window} onChange={setWindow} />,
  };

  if (!destination && blocks.isLoading) {
    return (
      <ShellPage
        title={<ShellPageTitleSkeleton label={`Reading ${named}…`} />}
        {...frame}
      >
        <ShellPageFactsSkeleton />
      </ShellPage>
    );
  }
  if (!destination) {
    // "Nothing blocked here" only where the installation was read.
    const failure = blocks.failures[0];
    let notRead: string | undefined;
    if (failure) {
      notRead = failure.message;
    } else if (blocks.withoutMetrics.includes(params.installation)) {
      notRead = COPY.withoutMetrics(params.installation);
    } else if (blocks.environmentsUnread) {
      notRead = `${COPY.environmentsUnread}. ${COPY.environmentsUnreadDetail}`;
    } else if (!blocks.installations.includes(params.installation)) {
      notRead = COPY.destination.unknownInstallation(params.installation);
    }
    return (
      <ShellPage title={named} {...frame}>
        <EmptyStateCard
          title={
            notRead
              ? COPY.readFailure(params.installation)
              : COPY.destination.notFoundTitle
          }
          description={
            notRead ??
            COPY.destination.notFound(BLOCK_WINDOW_LABELS[window].toLowerCase())
          }
          actions={
            listHref ? (
              <ButtonLink href={listHref} variant="secondary">
                {COPY.destination.back}
              </ButtonLink>
            ) : undefined
          }
        />
      </ShellPage>
    );
  }

  const note = allowanceNote(destination);
  return (
    <ShellPage
      title={named}
      {...frame}
      meta={
        <>
          {[
            params.installation,
            destination.host
              ? undefined
              : COPY.unnamedHostDetail(destination.scheme, destination.port),
            COPY.destination.meta(destination.attempts),
          ]
            .filter(Boolean)
            .join(' · ')}{' '}
          · last seen {lastSeen(destination.lastAt, now)}
        </>
      }
    >
      <Flex direction="column" gap="6">
        <Flex direction="column" gap="2">
          {note && (
            <Text as="p" variant="body-medium">
              {note}
            </Text>
          )}
          <Text as="p" variant="body-medium" color="secondary">
            {EGRESS_ALERT_COPY.impact}
          </Text>
        </Flex>
        {blocks.isReadingSessions ? (
          <LoadingIndicator label={COPY.destination.readingSessions} />
        ) : (
          <>
            <AgentsSection destination={destination} now={now} />
            <SessionsSection destination={destination} now={now} />
          </>
        )}
      </Flex>
    </ShellPage>
  );
}

/** The page at `blocked/<installation>/<scheme>/<host>/<port>`, from the address. */
export function BlockedDestinationRoute() {
  const { installation = '', scheme = '', host = '', port = '' } = useParams();
  return (
    <BlockedDestinationPage
      installation={installation}
      scheme={scheme}
      host={host}
      port={port}
    />
  );
}
