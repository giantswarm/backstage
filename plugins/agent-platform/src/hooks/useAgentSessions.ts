import { useCallback, useMemo } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isAwaitingData } from '@giantswarm/backstage-plugin-ui-react';
import { isListableSession } from '@giantswarm/backstage-plugin-agent-platform-common';
import { kagentApiRef } from '../apis';
import { AgentRow } from '../components/AgentsDataProvider';
import { sessionsQueryKey } from '../lib/queryKeys';
import {
  describeReadFailure,
  isKagentNotDeployed,
  type ReadFailure,
} from '../lib/readFailure';
import { readSessionsOnce } from '../lib/readSessionsOnce';
import {
  buildAgentIndex,
  SessionRow,
  sortSessionRows,
  toAgentIdentifier,
  toSessionRow,
} from '../components/SessionsDataProvider/helpers';
import { PortalSessionEndedError } from '@giantswarm/backstage-plugin-muster-react';
import { useKagentCapabilities } from './useKagentCapabilities';

export type AgentSessionsView = {
  /** This agent's sessions, most recent activity first. */
  rows: SessionRow[];
  /** The installation the rows were read from, for a reader that needs to ask it something else. */
  installation: string;
  isLoading: boolean;
  /**
   * True when the installation's kagent runs in `unsecure` mode and so returns
   * *everyone's* sessions. The UI must then stop calling these "yours".
   *
   * Strictly `false` from the probe means user-scoped; `undefined` (probe not
   * resolved, or kagent reported no subject) is not an answer either way, so it
   * does not set this.
   */
  isNotUserScoped: boolean;
  /**
   * kagent could not be read on this installation **and** nothing was read
   * earlier. Distinguishes "no sessions" from "we don't know", without spelling
   * out which failure it was — the sessions list already reports those in detail.
   */
  isUnavailable: boolean;
  /**
   * Why the read failed, when {@link isUnavailable} and kagent answered and
   * failed: the failure is worth reporting and a retry may fix it. Absent
   * when kagent is not deployed or not reachable here (the backend's 404),
   * which no retry changes.
   */
  failure?: ReadFailure;
  /**
   * The portal refused the person's session token on the read
   * (`PortalSessionEndedError`), also a refetch over rows read before: a
   * sign-in to the portal is the way on, not a retry.
   */
  sessionEnded: boolean;
  /** Read the sessions again, once, after a {@link failure}. */
  retry: () => void;
  /** A {@link retry} is under way. */
  isRetrying: boolean;
};

/**
 * The signed-in user's kagent sessions with one agent.
 *
 * Deliberately *not* built on `SessionsDataProvider`: that fans out across every
 * reachable installation, and a details page only ever needs one. It reuses the
 * provider's exact query key, so the two share a cache — arriving from the
 * Sessions tab renders instantly, and this page's fetch warms that tab in turn.
 *
 * Note kagent only lists sessions belonging to the caller, so this can never be
 * "all traffic through this agent" — see {@link AgentSessionsView.isNotUserScoped}
 * for the one exception, which is a misconfiguration rather than a feature.
 */
export function useAgentSessions(
  installation: string,
  namespace: string,
  name: string,
  agentRow?: AgentRow,
): AgentSessionsView {
  const kagentApi = useApi(kagentApiRef);
  const queryClient = useQueryClient();
  const capabilities = useKagentCapabilities(installation);

  const {
    data: sessions,
    error,
    isError,
    isPending,
    fetchStatus,
  } = useQuery({
    // Same key as SessionsDataProvider, deliberately — see the note above.
    queryKey: sessionsQueryKey(installation),
    queryFn: () => kagentApi.listSessions(installation),
    enabled: Boolean(installation),
  });
  const isLoading = isAwaitingData({ isPending, fetchStatus });

  // kagent identifies an agent by an encoded `namespace/name`. Match on the
  // encode side rather than decoding kagent's id, because encoding is lossless
  // and decoding is not.
  const agentId = toAgentIdentifier(namespace, name);

  // The join the sessions list uses, so the agent renders identically in both
  // places. A single-entry index is enough here: we already know which agent this
  // is, and reusing `toSessionRow` keeps the row shape (and the avatar seed) in
  // one place.
  const agentIndex = useMemo(
    () => buildAgentIndex(agentRow ? [agentRow] : []),
    [agentRow],
  );

  const rows = useMemo(() => {
    if (!sessions) {
      return [];
    }

    return sortSessionRows(
      sessions
        .filter(isListableSession)
        .filter(session => session.agentId === agentId)
        .map(session => toSessionRow(session, agentIndex)),
    );
  }, [sessions, agentId, agentIndex]);

  // Only unavailable when there is genuinely nothing to show. react-query keeps
  // `data` and sets `error` on a failed *refetch*, and this query is shared with
  // the Sessions tab — so arriving from that tab after its entry went stale
  // triggers a background refetch whose failure would otherwise hide sessions
  // that were already read and are still correct.
  const isUnavailable = isError && !sessions;
  const sessionEnded = error instanceof PortalSessionEndedError;
  const isRetryable =
    isUnavailable && !isKagentNotDeployed(error) && !sessionEnded;
  const retry = useCallback(() => {
    void readSessionsOnce(queryClient, kagentApi, installation);
  }, [queryClient, kagentApi, installation]);

  return {
    rows,
    installation,
    isLoading,
    isNotUserScoped: capabilities.isUserScoped === false,
    isUnavailable,
    failure: isRetryable ? describeReadFailure(error) : undefined,
    sessionEnded,
    retry,
    isRetrying: isRetryable && fetchStatus === 'fetching',
  };
}
