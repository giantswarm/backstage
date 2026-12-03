import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { isAwaitingData } from '@giantswarm/backstage-plugin-ui-react';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- Sessions use the shared installation inventory and scope.
import {
  applyInstallationScope,
  useInstallationInventory,
  useInstallations,
  useInstallationScope,
  type InstallationScope,
} from '@giantswarm/backstage-plugin-gs';
import { isListableSession } from '@giantswarm/backstage-plugin-agent-platform-common';
import { kagentApiRef } from '../../apis';
import { sessionsQueryKey } from '../../lib/queryKeys';
import { useKagentCapabilitiesMap } from '../../hooks/useKagentCapabilities';
import { useKagentInstallations } from '../../hooks/useKagentInstallations';
import { useAgentIndex } from '../../hooks/useAgentIndex';
import { useNotificationRecordPruning } from '../../hooks/useSessionNotificationRecord';
import {
  describeReadFailure,
  isKagentNotDeployed,
  type ReadFailure,
} from '../../lib/readFailure';
import { readSessionsOnce } from '../../lib/readSessionsOnce';
import { PortalSessionEndedError } from '../../lib/portalSession';
import {
  SessionRow,
  sortSessionRows,
  toSessionRow,
  type SessionAgentIndex,
} from './helpers';

export type SessionsContextValue = {
  /**
   * Sessions flattened into plain rows: the home installation's first, then
   * the others'; most recent activity first within that.
   */
  rows: SessionRow[];
  /** The section's installation scope the rows are narrowed to. */
  scope: InstallationScope;
  /**
   * The installations in scope that run kagent and that the backend knows a
   * kagent endpoint for, home first. Includes the ones the backend reports as
   * not reachable, which are counted but never queried.
   */
  installations: string[];
  /**
   * Initial load: no rows yet and the fleet is still being queried. Only true
   * until the first installation responds — one slow installation must not keep
   * the whole table in a skeleton.
   */
  isLoading: boolean;
  /** Rows are shown, but more installations are still resolving. */
  isLoadingMore: boolean;
  /** Whether any installation is configured at all. */
  hasInstallations: boolean;
  /**
   * Installations we queried but couldn't read. Surfaced instead of silently
   * dropped, so an empty list is distinguishable from a partial one.
   *
   * Excludes installations where kagent simply isn't deployed — that is the
   * common case across the fleet and not something a user can act on.
   */
  unreachableInstallations: string[];
  /**
   * Why each of `unreachableInstallations` could not be read, and the request
   * id the backend sent its call with, so the page can name the cause.
   */
  readFailures: Record<string, ReadFailure>;
  /**
   * No installation answered: at least one read failed and none returned a
   * list, not even an empty one. The failure is then the list's whole answer,
   * where with an installation that answered empty it is a partial one.
   */
  nothingRead: boolean;
  /**
   * The portal refused the person's session token on a read
   * (`PortalSessionEndedError`), also a refetch over rows read before: no
   * installation can be read until a sign-in, so the page says that instead
   * of naming each installation's failure, above the rows it keeps.
   */
  sessionEnded: boolean;
  /**
   * Read the sessions of `unreachableInstallations` again, once each: the
   * page's "Try again" after a failed read, as when kagent was down for a
   * moment.
   */
  retry: () => void;
  /** A {@link retry} is under way: a failed read is being read again. */
  isRetrying: boolean;
  /**
   * Installations that reported a session list which is **not** scoped to the
   * signed-in user, because their kagent runs in `unsecure` mode. Rows are still
   * shown; the UI must stop describing them as the user's own.
   */
  notUserScopedInstallations: string[];
  /**
   * Installations that run kagent but whose kagent endpoint the backend
   * reports as not reachable from this portal (its unauthenticated probe
   * failed: DNS, connection, TLS or timeout). Never queried, so nothing was
   * tried on the user's behalf and nothing can be retried -- listed in a quiet
   * note rather than counted in `unreachableInstallations`.
   */
  notReachableInstallations: string[];
};

/**
 * How often, at most, pruning the notification record reads an installation's
 * sessions again. Its own read, made only when the record names a session the
 * list does not; a list whose read stays incomplete would ask on every change.
 */
const PRUNE_READ_INTERVAL_MS = 10 * 60 * 1000;

/**
 * A session read that failed and is reported: an error with no list to show,
 * that is not kagent being absent ({@link isKagentNotDeployed}).
 */
function isFailedRead(
  query: { status: string; data?: unknown; error: unknown } | undefined,
): boolean {
  return (
    query !== undefined &&
    query.status === 'error' &&
    query.data === undefined &&
    !isKagentNotDeployed(query.error)
  );
}

const SessionsContext = createContext<SessionsContextValue | undefined>(
  undefined,
);

/**
 * Lists the signed-in user's kagent sessions across every installation in the
 * section's scope that runs kagent and that the backend proxies, and exposes
 * them as plain rows.
 *
 * Agent names are resolved against `agentIndex`; without one, against the
 * `Agent` CRs loaded by {@link AgentsDataProvider}, which must then be mounted
 * above.
 *
 * Unlike {@link AgentsDataProvider} this keeps **no sticky per-installation
 * cache**. That machinery exists there because `useResources` returns fresh
 * arrays every render and a transient error blanks them; react-query already
 * retains the last successful `data` per installation across failed refetches,
 * and an installation genuinely dropping out of the queried set *should* prune
 * its rows. Please don't "restore parity" — it would add state with nothing to
 * fix.
 *
 * `enabled` false reads nothing — no sessions, no identity probes, so no
 * installation's Dex token is minted — and lists no sessions, for a page that
 * shows them only some of the time.
 */
export function SessionsDataProvider({
  children,
  enabled = true,
  agentIndex,
}: {
  children: ReactNode;
  enabled?: boolean;
  /** The agents sessions are named after; {@link AgentsDataProvider}'s when absent. */
  agentIndex?: SessionAgentIndex;
}) {
  if (agentIndex) {
    return (
      <SessionsData enabled={enabled} agentIndex={agentIndex}>
        {children}
      </SessionsData>
    );
  }
  return (
    <SessionsDataNamedAfterLoadedAgents enabled={enabled}>
      {children}
    </SessionsDataNamedAfterLoadedAgents>
  );
}

function SessionsDataNamedAfterLoadedAgents({
  children,
  enabled,
}: {
  children: ReactNode;
  enabled: boolean;
}) {
  const agentIndex = useAgentIndex();
  return (
    <SessionsData enabled={enabled} agentIndex={agentIndex}>
      {children}
    </SessionsData>
  );
}

function SessionsData({
  children,
  enabled,
  agentIndex,
}: {
  children: ReactNode;
  enabled: boolean;
  agentIndex: SessionAgentIndex;
}) {
  const kagentApi = useApi(kagentApiRef);
  const queryClient = useQueryClient();
  const { installations } = useInstallations();
  const allInstallations = installations.map(installation => installation.name);

  // Which installations run kagent: those whose inventory has the `api.kagent.dev`
  // API group and whose access is healthy, home first (gs
  // `useInstallationInventory`, one `GET /apis` per installation shared by every
  // tab), narrowed to the section's scope. Same reason as the other providers,
  // and then some: a sessions request to an installation without kagent is
  // doomed, and each one mints that installation's Dex token before it can
  // fail.
  const inventory = useInstallationInventory();
  const { scope, home } = useInstallationScope();
  const kagentInstallations = applyInstallationScope(
    inventory.installationsWith('kagent'),
    scope,
  );
  const isProbing = inventory.isLoading || inventory.isProbing;

  // Which installations the backend proxies kagent for: a kagent URL derived
  // per installation, or the configured `agentPlatform.kagent.installations`
  // (URL override and hard allowlist) -- each with whether that URL is
  // reachable from this portal, from the backend's unauthenticated probe. The
  // intersection with the inventory is what gets queried — the backend knows
  // the URLs and whether they answer, the inventory knows who runs kagent;
  // none alone is enough.
  //
  // We deliberately *wait* for this before querying anything. It is one cheap
  // backend call, cached for an hour and persisted, so paying a single round-trip
  // up front is far cheaper than a wasted request to an installation the backend
  // has no route for.
  const {
    installations: proxiedInstallations,
    proxied,
    notReachable,
    isLoading: isLoadingAllowlist,
    isError: allowlistFailed,
  } = useKagentInstallations();

  // Key memos on contents, not identity: the arrays are derived fresh each
  // render. Extracted to variables so the deps can be statically checked.
  const kagentKey = kagentInstallations.join(',');
  const proxiedKey = proxied.join(',');
  const notReachableKey = notReachable.join(',');

  const { targets, notReachableInstallations } = useMemo(() => {
    if (!enabled) {
      return { targets: [], notReachableInstallations: [] };
    }
    // If the backend's list itself is unavailable, fall back to the inventory's
    // kagent installations rather than showing an empty page: a backend hiccup
    // shouldn't look like "you have no sessions".
    if (allowlistFailed) {
      return { targets: kagentInstallations, notReachableInstallations: [] };
    }
    if (!proxiedInstallations) {
      return { targets: [], notReachableInstallations: [] };
    }
    // An installation the backend reports as not reachable from this portal
    // (`reachable === false`) is skipped: its request would mint a token and
    // wait out the proxy's 10 s timeout into a 500, once per page view, for an
    // answer the backend already has. `'unknown'` (no probe settled yet) is
    // queried as before -- only an explicit `false` is acted on.
    const allowed = new Set(proxied);
    const unreachable = new Set(notReachable);
    return {
      targets: kagentInstallations.filter(installation =>
        allowed.has(installation),
      ),
      // Only installations that actually run kagent: a derived-but-unreachable
      // kagent URL on an installation without kagent is nothing to report.
      notReachableInstallations: kagentInstallations.filter(installation =>
        unreachable.has(installation),
      ),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kagentKey, proxiedKey, notReachableKey, allowlistFailed, enabled]);

  // Home first, literally: the home installation's sessions are requested
  // alone, and the other installations' only once that request has answered
  // (or failed), so the person's own sessions are on screen before any other
  // installation is asked -- and before any other installation's token is
  // minted. Read from the cache rather than from `sessionQueries` below, which
  // this decides the `enabled` flags of; the home query is one of them, so its
  // answer re-renders this provider and the flags follow.
  const homeTargeted = home !== undefined && targets.includes(home);
  const homeState = homeTargeted
    ? queryClient.getQueryState(sessionsQueryKey(home))
    : undefined;
  const homeSettled =
    !homeTargeted ||
    homeState?.status === 'success' ||
    homeState?.status === 'error';
  const queriedTargets = homeSettled
    ? targets
    : targets.filter(installation => installation === home);

  const sessionQueries = useQueries({
    queries: targets.map(installation => ({
      queryKey: sessionsQueryKey(installation),
      queryFn: () => kagentApi.listSessions(installation),
      enabled: homeSettled || installation === home,
      // No `retry` override: the QueryClientProvider predicate already declines
      // to retry NotFoundError/ServiceUnavailableError, which is the normal
      // outcome for the installations without kagent.
    })),
  });

  // The identity probes follow the same order: no request leaves for another
  // installation before the home has answered.
  const capabilitiesFor = useKagentCapabilitiesMap(queriedTargets);

  // useQueries returns fresh arrays every render, so key the memo on a stable
  // signature of the per-installation outcomes.
  const readSignature = targets
    .map((installation, index) => {
      const query = sessionQueries[index];
      // `errorUpdatedAt` too: a later failure with another reason or request
      // id keeps the error's name.
      // A failed read's fetch status says whether a retry is under way; a
      // healthy installation's is left out, so its background refetches do
      // not rebuild the rows.
      const fetching = query?.status === 'error' ? `:${query.fetchStatus}` : '';
      return `${installation}:${query?.status}${fetching}:${
        query?.dataUpdatedAt
      }:${query?.errorUpdatedAt}:${(query?.error as Error | null)?.name ?? ''}`;
    })
    .join('|');

  // The installations whose read failed and is reported (see `isFailedRead`):
  // what Try again reads again, once each. The ones that answered keep their
  // rows; the ones without kagent are not asked again.
  const failedKey = targets
    .filter((_, index) => isFailedRead(sessionQueries[index]))
    .join(',');
  const retry = useCallback(() => {
    for (const installation of failedKey ? failedKey.split(',') : []) {
      void readSessionsOnce(queryClient, kagentApi, installation);
    }
  }, [queryClient, kagentApi, failedKey]);

  const value = useMemo<SessionsContextValue>(() => {
    const rows: SessionRow[] = [];
    let isRetrying = false;
    const unreachable: string[] = [];
    const readFailures: Record<string, ReadFailure> = {};
    let sessionEnded = false;

    targets.forEach((installation, index) => {
      const query = sessionQueries[index];
      if (!query) {
        return;
      }

      // Also over rows read before: a refetch the portal refused keeps the
      // last `data`, and no read gets further until a sign-in.
      sessionEnded ||= query.error instanceof PortalSessionEndedError;

      if (query.data) {
        rows.push(
          ...query.data
            .filter(isListableSession)
            .map(session => toSessionRow(session, agentIndex)),
        );
        return;
      }

      if (query.status !== 'error') {
        // No answer yet -- in flight, or not asked until the home has answered.
        // `isLoading`/`isLoadingMore` below is what reports that.
        return;
      }

      // "kagent isn't deployed here" is the common case across the fleet and
      // isn't actionable, so it contributes nothing and stays silent. The backend
      // funnels every such outcome into a 404 → NotFoundError: kagent's own 404,
      // an unknown-installation 400, and connection-level failures (DNS, TLS,
      // refused). It deliberately does not use a 5xx for these, because anything
      // >= 500 is logged at `error` and forwarded to Sentry — once per
      // kagent-less installation per page view.
      //
      // ServiceUnavailableError is still treated as silent for safety, though the
      // backend now only raises it when *no* installation is configured at all, in
      // which case no session query runs.
      //
      // Anything else — including UpstreamError for a 5xx, a timeout or an
      // unreadable body — means kagent answered and failed, which is worth saying.
      if (isFailedRead(query)) {
        unreachable.push(installation);
        readFailures[installation] = describeReadFailure(query.error);
        // A failed query read again keeps its error until it answers.
        isRetrying ||= query.fetchStatus === 'fetching';
      }
    });

    // Only flag installations we are actually showing rows from: warning that a
    // list "isn't yours" is meaningless when the list is empty.
    const installationsWithRows = new Set(rows.map(row => row.installation));
    const notUserScopedInstallations = targets.filter(
      installation =>
        installationsWithRows.has(installation) &&
        // Strictly `false`. `undefined` means the probe hasn't resolved or kagent
        // reported no subject at all, and claiming either answer there would show
        // a healthy installation a warning it hasn't earned.
        capabilitiesFor(installation).isUserScoped === false,
    );

    const hasInstallations = allInstallations.length > 0;
    // Includes the backend's list and the inventory: without them there is a
    // window where nothing is loading yet and the table would flash "No sessions
    // found." before the first installation is even queried.
    const isBusy =
      enabled &&
      hasInstallations &&
      (isProbing ||
        isLoadingAllowlist ||
        !homeSettled ||
        sessionQueries.some(isAwaitingData));

    const sortedRows = sortSessionRows(rows, home);

    // Every kagent installation in scope that the backend knows an endpoint for
    // -- queried, or listed as not reachable. One the backend does not proxy at
    // all (outside its allowlist) is not counted, as it was not a row before.
    const scopedInstallations = kagentInstallations.filter(
      installation =>
        targets.includes(installation) ||
        notReachableInstallations.includes(installation),
    );

    return {
      rows: sortedRows,
      scope,
      installations: scopedInstallations,
      isLoading: isBusy && rows.length === 0,
      isLoadingMore: isBusy && rows.length > 0,
      hasInstallations,
      unreachableInstallations: unreachable,
      readFailures,
      nothingRead:
        unreachable.length > 0 &&
        !sessionQueries.some(query => query?.data !== undefined),
      sessionEnded,
      retry,
      isRetrying,
      notUserScopedInstallations,
      notReachableInstallations,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    readSignature,
    enabled,
    agentIndex,
    capabilitiesFor,
    isProbing,
    isLoadingAllowlist,
    homeSettled,
    home,
    scope,
    kagentKey,
    allInstallations.length,
    notReachableInstallations,
    retry,
  ]);

  // The person's notification record keeps entries per session (its origin,
  // its Notification level, what was seen of it); an entry whose session is
  // gone is dropped (`useNotificationRecordPruning`). A successful read here
  // only says which sessions to compare with: pruning reads the installation
  // again, completely, and only when the record names a session this read
  // does not list. Looked at again only when an installation's set of
  // sessions changes, and a fresh read at most once per installation every
  // PRUNE_READ_INTERVAL_MS.
  const prune = useNotificationRecordPruning();
  const pruneRef = useRef(prune);
  pruneRef.current = prune;
  const pruneReadAt = useRef(new Map<string, number>());
  const pruning = useRef(new Set<string>());
  const compared = useRef(new Map<string, string>());
  const listedSessions = targets.flatMap((installation, index) => {
    const query = sessionQueries[index];
    return query?.status === 'success' && query.data
      ? [
          {
            installation,
            sessionIds: query.data.map(session => session.sessionId).sort(),
          },
        ]
      : [];
  });
  const listedSessionsKey = listedSessions
    .map(({ installation, sessionIds }) => `${installation}:${sessionIds}`)
    .join('|');
  useEffect(() => {
    const now = Date.now();
    listedSessions.forEach(({ installation, sessionIds }) => {
      const listed = sessionIds.join(',');
      if (compared.current.get(installation) === listed) {
        return;
      }
      const readAt = pruneReadAt.current.get(installation);
      if (
        pruning.current.has(installation) ||
        (readAt !== undefined && now - readAt < PRUNE_READ_INTERVAL_MS)
      ) {
        return;
      }
      pruning.current.add(installation);
      compared.current.set(installation, listed);
      pruneRef
        .current({
          installation,
          listedSessionIds: sessionIds,
          readComplete: () => kagentApi.listSessionsIfComplete(installation),
        })
        .then(didRead => {
          if (didRead) {
            pruneReadAt.current.set(installation, Date.now());
          }
        })
        // The record or the sessions could not be read: a later change tries
        // again.
        .catch(() => {})
        .finally(() => pruning.current.delete(installation));
    });
    // Keyed on each installation's set of sessions: `listedSessions` is
    // derived fresh every render, and a refetch that changes nothing changes
    // nothing here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listedSessionsKey]);

  return (
    <SessionsContext.Provider value={value}>
      {children}
    </SessionsContext.Provider>
  );
}

export function useSessions(): SessionsContextValue {
  const ctx = useContext(SessionsContext);
  if (!ctx) {
    throw new Error('useSessions must be used within a SessionsDataProvider');
  }
  return ctx;
}
