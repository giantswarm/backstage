import { useEffect, useMemo } from 'react';
import { SessionState, useApi } from '@backstage/core-plugin-api';
import { useQuery } from '@tanstack/react-query';
import {
  ClusterAccess,
  FleetAccessResponse,
} from '@giantswarm/backstage-plugin-gs-common';
import { NON_PERSISTED_QUERY_META } from '@giantswarm/backstage-plugin-kubernetes-react';
import { gsAuthProvidersApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { clusterAccessStatusApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { managementClustersApiRef } from '../../apis/managementClusters';

/** How often the answer is asked again while an installation is connecting. */
export const CONNECTING_REFETCH_MS = 2000;

/** How often a settled answer is asked again. */
export const SETTLED_REFETCH_MS = 5 * 60 * 1000;

export type ServerAccess =
  | { kind: 'off' | 'failed' | 'pending' | 'signed-out' }
  | { kind: 'answered'; response: FleetAccessResponse };

function isConnecting(response: FleetAccessResponse | undefined) {
  return Object.values(response?.installations ?? {}).some(
    access => access.state === 'connecting',
  );
}

/**
 * The backend's fleet access answer for the signed-in person, asked again
 * every few seconds while an installation is still connecting and every few
 * minutes after. Without a main session it asks once per interval, silently,
 * and at once when the person signs in again. Kept in memory only: it is the
 * person's own.
 */
export function useServerAccess(enabled: boolean): ServerAccess {
  const managementClustersApi = useApi(managementClustersApiRef);
  const authProvidersApi = useApi(gsAuthProvidersApiRef);

  const query = useQuery({
    queryKey: ['installations', 'access'],
    queryFn: () => managementClustersApi.getAccess(),
    enabled,
    // A failed answer hands the installations to the browser probe at once;
    // the next interval asks the backend again.
    retry: false,
    refetchInterval: ({ state }) =>
      isConnecting(state.data) ? CONNECTING_REFETCH_MS : SETTLED_REFETCH_MS,
    meta: { ...NON_PERSISTED_QUERY_META },
  });

  const { refetch } = query;
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const subscription = authProvidersApi
      .getMainAuthApi()
      .sessionState$()
      .subscribe(sessionState => {
        if (sessionState === SessionState.SignedIn) {
          void refetch();
        }
      });
    return () => subscription.unsubscribe();
  }, [authProvidersApi, enabled, refetch]);

  const { data, error } = query;
  return useMemo((): ServerAccess => {
    if (!enabled) {
      return { kind: 'off' };
    }
    if (error) {
      return error.name === 'PortalSessionExpiredError'
        ? { kind: 'signed-out' }
        : { kind: 'failed' };
    }
    return data ? { kind: 'answered', response: data } : { kind: 'pending' };
  }, [enabled, data, error]);
}

/**
 * Writes the backend's answer for `installations` to the cluster access
 * status. A `connecting` answer never replaces one already recorded, so a
 * re-check in the background does not grey out a settled installation.
 */
export function useApplyServerAccess(
  installations: readonly string[],
  response: FleetAccessResponse | undefined,
) {
  const statusApi = useApi(clusterAccessStatusApiRef);
  // The list's contents, not its identity, decide whether to write again.
  const installationsKey = installations.join('\n');
  useEffect(() => {
    if (!response || installationsKey === '') {
      return;
    }
    const tracked = new Set(
      statusApi.getSnapshot().map(entry => entry.installation),
    );
    for (const installation of installationsKey.split('\n')) {
      const access: ClusterAccess | undefined =
        response.installations[installation];
      switch (access?.state) {
        case 'healthy':
          statusApi.recordHealthy(installation);
          break;
        case 'degraded':
          statusApi.recordDegraded(installation, access.reason);
          break;
        case 'session-expired':
          statusApi.recordSessionExpired(installation, access.reason);
          break;
        case 'connecting':
          if (!tracked.has(installation)) {
            statusApi.recordConnecting(installation);
          }
          break;
        default:
          break;
      }
    }
  }, [statusApi, installationsKey, response]);
}
