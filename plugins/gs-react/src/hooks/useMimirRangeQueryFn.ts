import { useCallback } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import {
  kubernetesApiRef,
  kubernetesAuthProvidersApiRef,
} from '@backstage/plugin-kubernetes-react';
import { mimirApiRef } from '../apis/mimir/types';
import { MimirRangeQueryResponse } from '../apis/mimir/types';

/**
 * A react-query `queryFn` body for a range Mimir query on one installation,
 * authenticated with the user's token for that installation: for a page that
 * reads several installations with `useQueries`, where
 * {@link useMimirRangeQuery} reads one. `start`, `end` and `step` as there.
 */
export function useMimirRangeQueryFn(): (options: {
  installationName: string;
  query: string;
  start: string;
  end: string;
  step: string;
}) => Promise<MimirRangeQueryResponse> {
  const mimirApi = useApi(mimirApiRef);
  const kubernetesApi = useApi(kubernetesApiRef);
  const kubernetesAuthProvidersApi = useApi(kubernetesAuthProvidersApiRef);

  return useCallback(
    async options => {
      const cluster = await kubernetesApi.getCluster(options.installationName);
      if (!cluster) {
        throw new Error(`Cluster ${options.installationName} not found`);
      }

      const authProvider =
        cluster.authProvider === 'oidc'
          ? `${cluster.authProvider}.${cluster.oidcTokenProvider}`
          : cluster.authProvider;

      const credentials =
        await kubernetesAuthProvidersApi.getCredentials(authProvider);

      return mimirApi.queryRange({ ...options, oidcToken: credentials.token });
    },
    [mimirApi, kubernetesApi, kubernetesAuthProvidersApi],
  );
}
