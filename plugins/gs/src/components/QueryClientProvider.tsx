import { ReactNode, useMemo } from 'react';
import {
  type Query,
  QueryClient,
  QueryClientConfig,
} from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { fixtureScenarioCacheBuster } from '@giantswarm/backstage-plugin-gs-common';
import {
  shouldPersistQuery,
  usePluginQueryPersister,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { isPermanentReadError } from '@giantswarm/backstage-plugin-ui-react';

const gcTime = 1000 * 60 * 60;
const maxAge = gcTime;

/**
 * This plugin's own localStorage key. The gs, flux and agent-platform providers
 * used to share the library default and so merged their caches into one blob
 * (see `LEGACY_SHARED_PERSISTER_KEY` in kubernetes-react); each now has its own,
 * with a size guard. A change to what a query stores still calls for a new
 * *query* key, not a new persister key: the blob under this one outlives releases.
 */
export const GS_PERSISTER_KEY = 'gs-react-query-cache';

/**
 * What this client writes to the browser's storage: what `shouldPersistQuery`
 * keeps, less every read through the muster gateway (keys starting `muster`,
 * muster-react's prefix). Those are one person's view -- the servers their
 * session lists, the installations muster-backend offers them -- and the
 * agent-platform client keeps them out of storage for the same reason; under
 * this client they are read by the Platform section's clusters and
 * environments.
 */
export function shouldPersistGsQuery(query: Query): boolean {
  return shouldPersistQuery(query) && query.queryKey[0] !== 'muster';
}

export const QueryClientProvider = ({ children }: { children: ReactNode }) => {
  const queryOptions: QueryClientConfig = useMemo(
    () => ({
      defaultOptions: {
        queries: {
          refetchOnWindowFocus: false,
          refetchOnReconnect: false,
          retry: (failureCount, error) => {
            const name = (error as Error).name;

            // A permanent read error (a 401, a 403: the one a poll stops on,
            // `isPermanentReadError`), and what this client adds to it.
            if (
              isPermanentReadError(error) ||
              name === 'RejectedError' ||
              name === 'PortalSessionExpiredError' ||
              name === 'NotFoundError'
            ) {
              return false;
            }

            if (failureCount > 2) {
              return false;
            }

            return true;
          },
          // Capped exponential backoff so a persistently failing cluster (e.g.
          // an unreachable MC) is retried with increasing spacing instead of
          // hammered, and never waits longer than 30s between attempts.
          retryDelay: attempt => Math.min(1000 * 2 ** attempt, 30000),
          gcTime,
        },
      },
    }),
    [],
  );

  const queryClient = useMemo(
    () => new QueryClient(queryOptions),
    [queryOptions],
  );

  const persister = usePluginQueryPersister({ key: GS_PERSISTER_KEY });

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge,
        // A cache of another fixture scenario is never restored.
        buster: fixtureScenarioCacheBuster(),
        // Keeps the library default (successful queries only) and additionally
        // drops anything tagged NON_PERSISTED_QUERY_META, e.g. permission probes
        // whose answer is tied to the signed-in identity, and muster's reads.
        dehydrateOptions: { shouldDehydrateQuery: shouldPersistGsQuery },
      }}
    >
      {children}
    </PersistQueryClientProvider>
  );
};
