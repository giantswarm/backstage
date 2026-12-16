import { useMemo } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { useQueries } from '@tanstack/react-query';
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
  type EgressBlockAttempts,
  type EgressDestination,
  readEgressBlocks,
  sessionIdOfActor,
} from '../lib/egressBlocks';
import {
  EGRESS_BLOCKS_WINDOW_INDEX,
  egressBlocksQueryKey,
  sessionsQueryKey,
} from '../lib/queryKeys';
import { useKagentInstallations } from './useKagentInstallations';

/** An agent, as a Session the person can read names it. */
export type BlockedAgent = {
  installation: string;
  namespace: string;
  name: string;
  attempts: number;
  /** Unix ms. */
  lastAt: number;
};

/** A Session the person can read, and its refusals of the destination. */
export type BlockedSession = {
  session: KagentSession;
  attempts: number;
  /** Unix ms. */
  lastAt: number;
};

export type BlockedDestination = EgressDestination & {
  /** `https://host`, `tcp://host:5432`; undefined for a folded host. */
  name?: string;
  allowance: BlockAllowance;
  /** The agents of the Sessions the person can read, most attempts first. */
  agents: BlockedAgent[];
  sessions: BlockedSession[];
  /** Every Session that met it, readable or not. */
  sessionCount: number;
  /**
   * Sessions kagent does not list for the person (other people's), counted
   * and never named; with their namespaces.
   */
  otherSessions: { count: number; attempts: number; namespaces: string[] };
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
  failures: { installation: string; message: string }[];
  isLoading: boolean;
  /** The person's Sessions, to name them, are still being read. */
  isReadingSessions: boolean;
  recheck: () => void;
};

/** The Sessions of the person on an installation, by their actor's id. */
function sessionsById(
  sessions: readonly KagentSession[] | undefined,
): Map<string, KagentSession> | undefined {
  return sessions
    ? new Map(
        sessions.map(session => [session.sessionId.toLowerCase(), session]),
      )
    : undefined;
}

function join(
  destination: EgressDestination,
  sessions: Map<string, KagentSession> | undefined,
): BlockedDestination {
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
    if (!session) {
      others.set(`${attempt.atespace}/${id}`, attempt);
      continue;
    }
    readable.set(session.sessionId, {
      session,
      attempts: attempt.count,
      lastAt: attempt.lastAt,
    });
    // A Session runs in its agent's namespace, the actor's atespace.
    const agent = session.agent ?? {
      namespace: attempt.atespace,
      name: undefined,
    };
    if (agent.name) {
      const key = `${agent.namespace}/${agent.name}`;
      const known = agents.get(key);
      if (known) {
        known.attempts += attempt.count;
        known.lastAt = Math.max(known.lastAt, attempt.lastAt);
      } else {
        agents.set(key, {
          installation: destination.installation,
          namespace: agent.namespace,
          name: agent.name,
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
      (a, b) => b.attempts - a.attempts || a.name.localeCompare(b.name),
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
}): EgressBlocksView {
  const {
    window,
    enabled = true,
    installation: only,
    withSessions = true,
  } = options;
  const { scope } = useInstallationScope();
  const kagent = useKagentInstallations();
  const config = useInstallations();
  const kagentApi = useApi(kagentApiRef);
  const queryRange = useMimirRangeQueryFn();
  const query = useMimirQueryFn();

  const inScope = useMemo(
    () =>
      only === undefined
        ? applyInstallationScope(kagent.proxied, scope)
        : kagent.proxied.filter(installation => installation === only),
    [kagent.proxied, scope, only],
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
    : inScope.filter(installation => metricsOff.has(installation));

  const rangeKey = blockRangeKey(window, Date.now());
  const reads = useQueries({
    queries: installations.map(installation => ({
      queryKey: egressBlocksQueryKey(installation, window, rangeKey),
      queryFn: async (): Promise<EgressBlockAttempts[]> => {
        const range = blockRange(window, Date.now());
        const [series, baseline] = await Promise.all([
          queryRange({
            installationName: installation,
            query: egressBlocksQuery(range.step),
            start: String(range.start),
            end: String(range.end),
            step: String(range.step),
          }),
          query(installation, egressBaselineQuery(range.from)),
        ]);
        return readEgressBlocks(
          series.data?.result ?? [],
          range,
          (baseline.data?.result ?? []) as BaselineSample[],
        );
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

  const attemptsOf = reads.map(read => read.data);
  // The person's Sessions, only where a refusal needs naming.
  const needsSessions = withSessions
    ? installations.filter((_, index) => (attemptsOf[index]?.length ?? 0) > 0)
    : [];
  const sessionReads = useQueries({
    queries: needsSessions.map(installation => ({
      queryKey: sessionsQueryKey(installation),
      queryFn: () => kagentApi.listSessions(installation),
      enabled,
    })),
  });

  const dataKey = reads.map(read => read.dataUpdatedAt).join(',');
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
            : sessionsById(sessionReads[sessionIndex]?.data);
        return destinationsOf(installation, attempts).map(destination =>
          join(destination, sessions),
        );
      }),
    // `reads` and `sessionReads` are new arrays on every render; the keys
    // change with their data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dataKey, sessionsKey, installations.join(',')],
  );

  const failures = installations.flatMap((installation, index) => {
    const read = reads[index];
    return read?.error && (!read.data || read.isPlaceholderData)
      ? [{ installation, message: (read.error as Error).message }]
      : [];
  });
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
    recheck: () => {
      reads.forEach(read => {
        void read.refetch();
      });
    },
  };
}
