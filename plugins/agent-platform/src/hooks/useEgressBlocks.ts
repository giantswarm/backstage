import { useMemo } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import {
  applyInstallationScope,
  mimirQueryRetry,
  useInstallations,
  useInstallationScope,
  useMimirQueryFn,
  useMimirRangeQueryFn,
} from '@giantswarm/backstage-plugin-gs-react';
import type { KagentSession } from '@giantswarm/backstage-plugin-agent-platform-common';
import { isAwaitingData } from '@giantswarm/backstage-plugin-ui-react';

import { kagentApiRef } from '../apis';
import {
  allowanceOf,
  blockRange,
  blockRangeKey,
  type BaselineSample,
  type BlockAllowance,
  type BlockWindow,
  destinationName,
  destinationsOf,
  egressBaselineQuery,
  egressBlocksQuery,
  FINE_STEP_SECONDS,
  fineRanges,
  lastRisePoints,
  type EgressBlockAttempts,
  type EgressDestination,
  readEgressBlocks,
  sessionIdOfActor,
} from '../lib/egressBlocks';
import { BLOCKED_CONNECTIONS_COPY as COPY } from '../lib/egressCopy';
import {
  type SessionAgentIndex,
  toAgentIdentifier,
} from '../components/SessionsDataProvider/helpers';
import {
  EGRESS_BLOCKS_WINDOW_INDEX,
  egressBlocksQueryKey,
  kagentInstallationsQueryKey,
  sessionAgentsQueryKey,
  sessionsQueryKey,
} from '../lib/queryKeys';
import { useKagentInstallations } from './useKagentInstallations';

/** Fine reads of one installation in flight at once. */
const FINE_READS_AT_ONCE = 4;

/** `run` on every item, `size` at a time, the results in the items' order. */
async function inBatches<T, R>(
  items: readonly T[],
  size: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let index = 0; index < items.length; index += size) {
    results.push(
      ...(await Promise.all(items.slice(index, index + size).map(run))),
    );
  }
  return results;
}

/**
 * An agent of a refused Session: one of the person's, or someone else's of
 * an agent the person can list.
 */
export type BlockedAgent = {
  installation: string;
  namespace: string;
  name: string;
  /** Its `ui.giantswarm.io/display-name`, else its name. */
  displayName: string;
  attempts: number;
  /** Unix ms. */
  lastAt: number;
};

/**
 * A refused Session and its refusals of the destination: one of the
 * person's (`session`, linked), or another of an agent the person can list,
 * by its id and agent only.
 */
export type BlockedSession = {
  /** The session id. */
  id: string;
  /** The person's own Session, where their list names it. */
  session?: KagentSession;
  /**
   * Known not to be the person's: their list was read whole and does not
   * name it. False where that list failed or was cut short.
   */
  notYours: boolean;
  agent?: { namespace: string; name: string; displayName: string };
  attempts: number;
  /** Unix ms. */
  lastAt: number;
};

export type BlockedDestination = EgressDestination & {
  /** `https://host`, `tcp://host:5432`; undefined for a folded host. */
  name?: string;
  allowance: BlockAllowance;
  /** The agents of the Sessions named below, most attempts first. */
  agents: BlockedAgent[];
  sessions: BlockedSession[];
  /** Every Session that met it, readable or not. */
  sessionCount: number;
  /**
   * Sessions neither the person's list nor the agents they can list name,
   * counted; with their namespaces.
   */
  otherSessions: { count: number; attempts: number; namespaces: string[] };
  /**
   * Whether a Session left out of the person's list is known not to be
   * theirs: their list was read whole.
   */
  ownershipKnown: boolean;
  /**
   * Refusals of actors that are no Session: folded past the gateway's
   * bound (`other`) or another kind of actor.
   */
  unnamedActorAttempts: number;
  /**
   * The person's Sessions could not be read here, so no Session is named
   * and none is counted as someone else's.
   */
  sessionsUnread: boolean;
};

export type EgressBlocksView = {
  destinations: BlockedDestination[];
  /** The installations asked. */
  installations: string[];
  /** In scope, but without metrics (`mimirEnabled: false`). */
  withoutMetrics: string[];
  /** Not read: a failed read, or an installation reported unreachable. */
  failures: { installation: string; message: string }[];
  /** Read, with their refusals known: what a count may speak for. */
  read: string[];
  /** The list of installations that run agents could not be read. */
  environmentsUnread: boolean;
  isLoading: boolean;
  /** The person's Sessions, to name them, are still being read. */
  isReadingSessions: boolean;
  recheck: () => void;
};

/**
 * The person's Sessions on an installation, by their actor's id, and
 * whether the list was read whole.
 */
type OwnSessions = {
  sessions: Map<string, KagentSession>;
  complete: boolean;
};

function ownSessionsOf(
  read: { sessions: KagentSession[]; complete: boolean } | undefined,
): OwnSessions | undefined {
  return read
    ? {
        sessions: new Map(
          read.sessions.map(session => [
            session.sessionId.toLowerCase(),
            session,
          ]),
        ),
        complete: read.complete,
      }
    : undefined;
}

/**
 * How the agents of refused Sessions are named: the agents the person can
 * list (`useSessionAgentIndex`), by `installation|namespace/name`.
 */
export type BlockedAgentNames = (agent: {
  installation: string;
  namespace: string;
  name: string;
}) => string | undefined;

function join(
  destination: EgressDestination,
  own: OwnSessions | undefined,
  sessionAgents: Map<string, { namespace: string; name: string }> | undefined,
  namesOf: BlockedAgentNames,
): BlockedDestination {
  const sessions = own?.sessions;
  const agents = new Map<string, BlockedAgent>();
  const readable = new Map<string, BlockedSession>();
  const others = new Map<string, EgressBlockAttempts>();
  let unnamedActorAttempts = 0;
  const sessionIds = new Set<string>();
  for (const attempt of destination.actors) {
    const id = sessionIdOfActor(attempt.actor);
    if (!id) {
      unnamedActorAttempts += attempt.count;
      continue;
    }
    sessionIds.add(`${attempt.atespace}/${id}`);
    const session = sessions?.get(id);
    // Someone else's: named by its agent where the person can list it.
    const theirs = session ? undefined : sessionAgents?.get(id);
    const theirName = theirs
      ? namesOf({ installation: destination.installation, ...theirs })
      : undefined;
    if (!session && theirName === undefined) {
      others.set(`${attempt.atespace}/${id}`, attempt);
      continue;
    }
    // A Session runs in its agent's namespace, the actor's atespace.
    const agentRef = session?.agent ?? theirs;
    const agent = agentRef?.name
      ? {
          namespace: agentRef.namespace,
          name: agentRef.name,
          displayName:
            theirName ??
            namesOf({ installation: destination.installation, ...agentRef }) ??
            agentRef.name,
        }
      : undefined;
    readable.set(id, {
      id: session?.sessionId ?? id,
      ...(session && { session }),
      notYours: !session && own?.complete === true,
      ...(agent && { agent }),
      attempts: attempt.count,
      lastAt: attempt.lastAt,
    });
    if (agent) {
      const key = `${agent.namespace}/${agent.name}`;
      const known = agents.get(key);
      if (known) {
        known.attempts += attempt.count;
        known.lastAt = Math.max(known.lastAt, attempt.lastAt);
      } else {
        agents.set(key, {
          installation: destination.installation,
          ...agent,
          attempts: attempt.count,
          lastAt: attempt.lastAt,
        });
      }
    }
  }
  const otherAttempts = [...others.values()];
  return {
    ...destination,
    name: destinationName(destination),
    allowance: allowanceOf(destination),
    agents: [...agents.values()].sort(
      (a, b) =>
        b.attempts - a.attempts || a.displayName.localeCompare(b.displayName),
    ),
    sessions: [...readable.values()].sort((a, b) => b.lastAt - a.lastAt),
    sessionCount: sessionIds.size,
    otherSessions: {
      count: otherAttempts.length,
      attempts: otherAttempts.reduce((sum, a) => sum + a.count, 0),
      namespaces: [...new Set(otherAttempts.map(a => a.atespace))].sort(),
    },
    unnamedActorAttempts,
    sessionsUnread: sessions === undefined,
    ownershipKnown: own?.complete === true,
  };
}

/**
 * The blocked outgoing connections of the installations in the Customize
 * scope that run kagent and have metrics, over `window`: the egress
 * gateway's refusals, read from Mimir as the signed-in person, per pod
 * (`egressBlocksQuery`, from the count at the window's start), grouped by destination. Everything the person's
 * metrics read reaches is counted; a Session is named only where kagent lists
 * it for the person (the Sessions list's read, shared), the rest counted as
 * other Sessions. Nothing is read while `enabled` is false.
 */
export function useEgressBlocks(options: {
  window: BlockWindow;
  enabled?: boolean;
  /** One installation in place of the Customize scope: a destination's page. */
  installation?: string;
  /** Join the person's Sessions to name them; the notice only counts. */
  withSessions?: boolean;
  /**
   * The agents the person can list (`useSessionAgentIndex`): their display
   * names, and whose other people's Sessions are named by agent and id.
   * Without it, only the person's own Sessions are named.
   */
  agentIndex?: SessionAgentIndex;
}): EgressBlocksView {
  const {
    window,
    enabled = true,
    installation: only,
    withSessions = true,
    agentIndex,
  } = options;
  const { scope } = useInstallationScope();
  const kagent = useKagentInstallations();
  const config = useInstallations();
  const kagentApi = useApi(kagentApiRef);
  const queryRange = useMimirRangeQueryFn();
  const query = useMimirQueryFn();
  const queryClient = useQueryClient();

  const inScope = useMemo(
    () =>
      only === undefined
        ? applyInstallationScope(kagent.proxied, scope)
        : kagent.proxied.filter(installation => installation === only),
    [kagent.proxied, scope, only],
  );
  // Reported unreachable: not read, so never "nothing blocked" there.
  const unreachable = useMemo(
    () =>
      only === undefined
        ? applyInstallationScope(kagent.notReachable, scope)
        : kagent.notReachable.filter(installation => installation === only),
    [kagent.notReachable, scope, only],
  );
  const metricsOff = useMemo(
    () =>
      new Set(
        config.installations
          .filter(installation => installation.mimirEnabled === false)
          .map(installation => installation.name),
      ),
    [config.installations],
  );
  const installations = config.isLoading
    ? []
    : inScope.filter(installation => !metricsOff.has(installation));
  const withoutMetrics = config.isLoading
    ? []
    : [...inScope, ...unreachable].filter(installation =>
        metricsOff.has(installation),
      );
  const notReachable = config.isLoading
    ? []
    : unreachable.filter(installation => !metricsOff.has(installation));

  const rangeKey = blockRangeKey(window, Date.now());
  const reads = useQueries({
    queries: installations.map(installation => ({
      queryKey: egressBlocksQueryKey(installation, window, rangeKey),
      queryFn: async (): Promise<EgressBlockAttempts[]> => {
        const range = blockRange(window, Date.now());
        const [read, baselineRead] = await Promise.all([
          queryRange({
            installationName: installation,
            query: egressBlocksQuery(range.step),
            start: String(range.start),
            end: String(range.end),
            step: String(range.step),
          }),
          query(installation, egressBaselineQuery(range.from)),
        ]);
        const series = read.data?.result ?? [];
        const baseline = (baselineRead.data?.result ?? []) as BaselineSample[];
        // Each series' newest rise, dated to about a minute.
        const fine = await inBatches(
          fineRanges(lastRisePoints(series, range, baseline), range.step),
          FINE_READS_AT_ONCE,
          // Only dates Last seen: a failed one leaves the coarse lower
          // bound for its series, never the installation unread.
          fineRange =>
            queryRange({
              installationName: installation,
              query: egressBlocksQuery(FINE_STEP_SECONDS),
              start: String(fineRange.start),
              end: String(fineRange.end),
              step: String(FINE_STEP_SECONDS),
            }).then(
              fineRead => fineRead.data?.result ?? [],
              () => [],
            ),
        );
        return readEgressBlocks(series, range, baseline, fine.flat());
      },
      enabled,
      staleTime: 60_000,
      retry: mimirQueryRetry,
      // The last step's read while the next one loads, never another window's.
      placeholderData: (
        previous: EgressBlockAttempts[] | undefined,
        previousQuery: { queryKey: readonly unknown[] } | undefined,
      ) =>
        previousQuery?.queryKey[EGRESS_BLOCKS_WINDOW_INDEX] === window
          ? previous
          : undefined,
    })),
  });

  // One state per installation, so it is always either read or failed:
  // failed where its read errs with no data of this window (a background
  // refetch that fails keeps the window's data, and the installation read).
  const failedAt = reads.map(
    read => Boolean(read?.error) && (!read.data || read.isPlaceholderData),
  );
  const attemptsOf = reads.map((read, index) =>
    failedAt[index] ? undefined : read.data,
  );
  // The person's Sessions, only where a refusal needs naming.
  const needsSessions = withSessions
    ? installations.filter((_, index) => (attemptsOf[index]?.length ?? 0) > 0)
    : [];
  const sessionReads = useQueries({
    queries: needsSessions.map(installation => ({
      // Its own key: whether the list is whole decides "Not yours".
      queryKey: [...sessionsQueryKey(installation), 'with-completeness'],
      queryFn: async () => {
        const complete = await kagentApi.listSessionsIfComplete(installation);
        return complete
          ? { sessions: complete, complete: true }
          : {
              sessions: await kagentApi.listSessions(installation),
              complete: false,
            };
      },
      enabled,
    })),
  });

  // Everyone's Sessions' agents, only where the page names agents. Best
  // effort: refused, unreachable or failed, those Sessions stay counted.
  const agentReads = useQueries({
    queries: (agentIndex ? needsSessions : []).map(installation => ({
      queryKey: sessionAgentsQueryKey(installation),
      queryFn: () => kagentApi.listSessionAgents(installation),
      enabled,
      retry: false,
      staleTime: 60_000,
    })),
  });
  const namesOf: BlockedAgentNames = agent =>
    agentIndex?.get(
      `${agent.installation}|${toAgentIdentifier(agent.namespace, agent.name)}`,
    )?.name;

  const dataKey = reads
    .map((read, index) => `${read.dataUpdatedAt}:${failedAt[index]}`)
    .join(',');
  const agentsKey = agentReads
    .map(read => `${read.dataUpdatedAt}:${read.status}`)
    .join(',');
  const sessionsKey = sessionReads
    .map(read => `${read.dataUpdatedAt}:${read.status}`)
    .join(',');
  const destinations = useMemo(
    () =>
      installations.flatMap((installation, index) => {
        const attempts = attemptsOf[index];
        if (!attempts) {
          return [];
        }
        const sessionIndex = needsSessions.indexOf(installation);
        const sessions =
          sessionIndex < 0
            ? undefined
            : ownSessionsOf(sessionReads[sessionIndex]?.data);
        const answer =
          sessionIndex < 0 ? undefined : agentReads[sessionIndex]?.data;
        const sessionAgents = answer?.available
          ? new Map(
              answer.sessions.map(entry => [
                entry.id.toLowerCase(),
                entry.agent,
              ]),
            )
          : undefined;
        return destinationsOf(installation, attempts).map(destination =>
          join(destination, sessions, sessionAgents, namesOf),
        );
      }),
    // `reads`, `sessionReads` and `agentReads` are new arrays on every
    // render; the keys change with their data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dataKey, sessionsKey, agentsKey, agentIndex, installations.join(',')],
  );

  const failures = [
    ...notReachable.map(installation => ({
      installation,
      message: COPY.notReachable,
    })),
    ...installations.flatMap((installation, index) =>
      failedAt[index]
        ? [{ installation, message: (reads[index].error as Error).message }]
        : [],
    ),
  ];
  // The installations whose refusals are known: read, and not failed.
  const readInstallations = installations.filter(
    (_, index) => attemptsOf[index] !== undefined,
  );
  const isLoading =
    kagent.isLoading ||
    config.isLoading ||
    reads.some(read =>
      isAwaitingData({
        isPending: read.isPending,
        fetchStatus: read.fetchStatus,
      }),
    );
  const isReadingSessions = sessionReads.some(read =>
    isAwaitingData({
      isPending: read.isPending,
      fetchStatus: read.fetchStatus,
    }),
  );

  return {
    destinations,
    installations,
    withoutMetrics,
    failures,
    isLoading,
    isReadingSessions,
    read: readInstallations,
    environmentsUnread: kagent.isError,
    recheck: () => {
      void queryClient.invalidateQueries({
        queryKey: kagentInstallationsQueryKey(),
      });
      reads.forEach(one => {
        void one.refetch();
      });
    },
  };
}
