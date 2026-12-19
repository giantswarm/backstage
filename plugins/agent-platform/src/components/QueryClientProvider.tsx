import { ReactNode, createContext, useContext } from 'react';
import type { Query, QueryKey } from '@tanstack/react-query';
import {
  QueryClient,
  QueryClientConfig,
  QueryClientProvider as TanstackQueryClientProvider,
} from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { fixtureScenarioCacheBuster } from '@giantswarm/backstage-plugin-gs-common';
import {
  isMusterQueryKey,
  shouldPersistQuery,
  usePluginQueryPersister,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { shouldRetryMusterQuery } from '@giantswarm/backstage-plugin-muster-react';
import { PortalSessionEndedError } from '@giantswarm/backstage-plugin-muster-react';

// Keep entries in cache for an hour and persist them to localStorage, mirroring
// the gs fleet-list client (Clusters/Deployments). Together with a non-zero
// staleTime this gives the Agents/ModelConfig lists real caching: navigating
// between tabs (or reloading) shows the last-known agents immediately instead of
// blanking and re-querying the whole fleet — and a previously-loaded
// installation's rows don't vanish just because a background refetch was
// triggered and one cluster transiently failed.
const gcTime = 1000 * 60 * 60;
const maxAge = gcTime;

/**
 * How often the cache may be written to localStorage, raised from the library
 * default of 1s.
 *
 * Every write dehydrates the *whole* agent-platform cache and `JSON.stringify`s
 * it synchronously on the main thread. That was near-free while these queries
 * only ran on page visits, but the agents list now polls — as often as every 5s
 * for an installation with a converging agent — so at the default throttle a
 * large fleet's cache would be re-serialised and rewritten for as long as a tab
 * stays open. Persistence here exists to make a *reload* cheap, not to be
 * durable to the second, so coalescing writes costs nothing that matters.
 */
const PERSIST_THROTTLE_MS = 1000 * 30;

/**
 * Prefix for this plugin's persisted cache. `usePluginQueryPersister`
 * appends the user entity reference, and sign-out removes stored entries.
 * Query data shape changes require a new query key because persisted
 * entries outlive releases.
 */
export const AGENT_PLATFORM_PERSISTER_KEY = 'agent-platform-react-query-cache';

/**
 * The persisted cache's schema version: the kagent API the readers expect.
 *
 * `PersistQueryClientProvider` compares it with the `buster` stored in the
 * blob on restore and discards the whole blob when they differ, so a release
 * that changes the CR schema the readers understand — `kagent.dev/v1alpha3
 * AgentTemplate` to `api.kagent.dev/v1alpha3 Agent` — starts from an empty
 * cache instead of rehydrating rows written by the previous portal. The query
 * keys carry group, version and plural too, which keeps an old entry from ever
 * being *read* as the new shape; the buster is what stops it being kept and
 * rewritten for the rest of its `maxAge`. Bump it with the next schema change.
 */
export const AGENT_PLATFORM_CACHE_BUSTER = 'api.kagent.dev/v1alpha3';

/**
 * Queries excluded from disk even inside a user-scoped cache: session
 * titles, identity claims, conversations and usage remain in memory only.
 * Conversations can also exceed the persisted cache's size budget.
 */
const USER_SCOPED_RESOURCES = new Set([
  'sessions',
  // Which agent everyone's sessions run: who ran what, as the person may see it.
  'session-agents',
  'me',
  'session',
  'session-tasks',
  'session-states',
  // A per-user breakdown of what someone ran, which agents they spent on and
  // which tools they reached for. The same rule as the rows above, with the
  // sharpest reason to hold it: it is a behavioural profile, and small enough
  // that nothing but the rule keeps it off the disk.
  'session-usage',
  // One person's model spend, in total and per agent: the backend answers it
  // `no-store`, and a shared workstation must not rehydrate it for the next
  // person.
  'model-cost',
  // The namespaces of the Agents one person may list: their tenants.
  'agent-namespaces',
  // The destinations the sessions of an installation were refused, by
  // session: what people's agents tried to reach.
  'egress-blocks',
]);

function isUserScopedQueryKey(queryKey: QueryKey): boolean {
  const [scope, subsystem, resource] = queryKey as unknown[];
  // Everything read through the muster gateway is one person's view: a
  // toolset resolution is toolset ∩ that person's session catalogue, the
  // catalogue itself lists only the servers they have signed in to, and the
  // muster plugin's own `auth://status` and pending-sign-in entries (its hooks
  // run under this client when rendered inline on the Tools step and the
  // agent page) describe their session. No persisted client writes any of it
  // (`shouldPersistQuery` holds the rule); it is repeated here so the restore
  // filter below drops it as well -- see `lib/queryKeys.ts`.
  if (isMusterQueryKey(queryKey)) {
    return true;
  }
  // The connector credentials' key before they moved under `muster`
  // (`CONNECTOR_CREDENTIALS_QUERY_KEY`): no query uses it any more, and the
  // restore filter drops what a browser still holds under it.
  if (scope === 'connector-credentials') {
    return true;
  }
  return (
    scope === 'agent-platform' &&
    subsystem === 'kagent' &&
    typeof resource === 'string' &&
    USER_SCOPED_RESOURCES.has(resource)
  );
}

/**
 * This plugin's own rule for what stays off the disk, by key; applied on write
 * and on restore, where it drops what an earlier release wrote.
 */
export function shouldDehydrateAgentPlatformQuery(queryKey: QueryKey): boolean {
  return !isUserScopedQueryKey(queryKey);
}

/**
 * What this client writes to the browser's storage. Two independent reasons
 * to keep a query out, both applied: `shouldPersistQuery` carries the shared
 * rules — the library's "only persist successful queries" default, the
 * `meta`-based opt-out that permission probes use and every read through
 * muster; `shouldDehydrateAgentPlatformQuery` adds this plugin's user-scoped
 * keys (see isUserScopedQueryKey).
 */
export function shouldPersistAgentPlatformQuery(query: Query): boolean {
  return (
    shouldPersistQuery(query) &&
    shouldDehydrateAgentPlatformQuery(query.queryKey)
  );
}

/**
 * Whether a failed read is tried again: the muster plugin's rule
 * (`shouldRetryMusterQuery`, which never retries a muster auth failure, a
 * missing object, a refusal or an unavailable dependency, and reads through
 * the `cause` the plugin's own errors keep), never a write kagent rejected
 * (`RejectedError`), and never a read the portal refused the session token
 * for (`PortalSessionEndedError`): only a sign-in fixes that.
 */
export function shouldRetryQuery(failureCount: number, error: unknown) {
  return (
    (error as Error | null)?.name !== 'RejectedError' &&
    !(error instanceof PortalSessionEndedError) &&
    shouldRetryMusterQuery(failureCount, error)
  );
}

const queryClientConfig: QueryClientConfig = {
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      // Cached list data is treated as fresh for a minute, so switching tabs
      // or remounting reuses it without an immediate background refetch (the
      // refetch is what could error on a single cluster and drop its rows).
      staleTime: 60_000,
      retry: shouldRetryQuery,
      // Capped exponential backoff so a persistently failing cluster (e.g. an
      // unreachable MC) is retried with increasing spacing instead of
      // hammered, and never waits longer than 30s between attempts.
      retryDelay: attempt => Math.min(1000 * 2 ** attempt, 30000),
      gcTime,
    },
  },
};

/**
 * One live client for every mount of this provider -- the three tab routers
 * and the section's header control (the installation scope selector, which
 * reads the installation inventory). They used to get a client each and only
 * met through the persisted copy in localStorage, written at most every 30 s:
 * a cold load probed the inventory once per client, and a tab switch dropped
 * whatever the previous tab had read in the last half minute. Sharing the
 * client (as the muster plugin does) makes the inventory one set of requests
 * per page load and a tab switch a cache read.
 */
const queryClient = new QueryClient(queryClientConfig);

/**
 * Reads the restored Kubernetes lists (Agents, ModelConfigs and the rest, all
 * keyed `['cluster', …]`) again as soon as each is used. The blob is written
 * at most every `PERSIST_THROTTLE_MS`, while `staleTime` trusts an entry for a
 * minute: a load shortly after a list changed would otherwise restore the list
 * as it was before the change and show it without a read -- "No agents yet"
 * for an agent that is Ready.
 *
 * A restored list with rows still shows at once, marked stale, and the read
 * replaces it. A restored empty list is reset to loading instead: shown, it is
 * the one claim the read most often overturns ("nothing here").
 */
export async function markRestoredListsStale(
  client: QueryClient,
): Promise<void> {
  const isList = (queryKey: QueryKey) => queryKey[0] === 'cluster';
  const isEmpty = (data: unknown) => Array.isArray(data) && data.length === 0;
  await Promise.all([
    client.resetQueries({
      predicate: query => isList(query.queryKey) && isEmpty(query.state.data),
    }),
    client.invalidateQueries({
      predicate: query => isList(query.queryKey) && !isEmpty(query.state.data),
    }),
  ]);
}

// Once per page load: every outermost mount of the provider restores, but only
// the first restore comes from a blob older than this page's own reads.
let restoredListsMarkedStale = false;
function onRestored() {
  if (restoredListsMarkedStale) {
    return;
  }
  restoredListsMarkedStale = true;
  markRestoredListsStale(queryClient);
}

/**
 * Whether a `QueryClientProvider` of this plugin is already mounted above.
 * Every mount uses the same client, so a nested one needs no
 * `PersistQueryClientProvider` of its own: that would be one more restore from
 * localStorage and one more persister subscription on the same cache. A
 * router mounts one for all its routes, and a page or a view keeps its own so
 * it still works where it is mounted alone (`CustomizeModelPage` is exported):
 * under a router, that one provides the same client again, without a persister,
 * so a react-query provider of another plugin in between never answers this
 * plugin's hooks.
 */
const ProviderMounted = createContext(false);

const RootQueryClientProvider = ({ children }: { children: ReactNode }) => {
  const persister = usePluginQueryPersister({
    key: AGENT_PLATFORM_PERSISTER_KEY,
    throttleTime: PERSIST_THROTTLE_MS,
    shouldRestoreQueryKey: shouldDehydrateAgentPlatformQuery,
  });

  return (
    <PersistQueryClientProvider
      client={queryClient}
      onSuccess={onRestored}
      persistOptions={{
        persister,
        maxAge,
        // A cache of another fixture scenario is never restored either.
        buster: fixtureScenarioCacheBuster(AGENT_PLATFORM_CACHE_BUSTER),
        dehydrateOptions: {
          shouldDehydrateQuery: shouldPersistAgentPlatformQuery,
        },
      }}
    >
      <ProviderMounted.Provider value>{children}</ProviderMounted.Provider>
    </PersistQueryClientProvider>
  );
};

export const QueryClientProvider = ({ children }: { children: ReactNode }) => {
  if (useContext(ProviderMounted)) {
    return (
      <TanstackQueryClientProvider client={queryClient}>
        {children}
      </TanstackQueryClientProvider>
    );
  }
  return <RootQueryClientProvider>{children}</RootQueryClientProvider>;
};
