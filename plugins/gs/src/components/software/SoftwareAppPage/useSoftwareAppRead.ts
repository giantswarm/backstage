import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  App,
  HelmRelease,
  useResource,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { useMimirAvailable } from '@giantswarm/backstage-plugin-gs-react';
import {
  type MimirWorkload,
  useMimirWorkloads,
} from '../../hooks/useMimirWorkloads';
import { isClusterReadQuery } from '../../clusters/ClusterDetailsPage/useClusterFromUrl';
import {
  isWorkloadAppAddress,
  type ResourceAppAddress,
  type SoftwareAppAddress,
  type WorkloadAppAddress,
} from '../softwareAppAddress';

/** How often the page reads its app again, as the classic page does. */
export const APP_REFRESH_MS = 30_000;

/**
 * What the page read of its app:
 * - `loading`: no answer yet;
 * - `not-found`: no such App or HelmRelease, or no workload of that name in
 *   the cluster's metrics;
 * - `no-metrics`: a workload's address in an environment without Mimir,
 *   where no workload alone can be read;
 * - `failed`: the read failed, with why;
 * - `read`: the App or HelmRelease, or the workload as Mimir reports it,
 *   with the error of a re-read that failed since.
 */
export type SoftwareAppRead =
  | { state: 'loading' }
  | { state: 'not-found' }
  | { state: 'no-metrics' }
  | { state: 'failed'; error: Error }
  | {
      state: 'read';
      resource: App | HelmRelease;
      workload?: undefined;
      refreshError: Error | null;
    }
  | {
      state: 'read';
      resource?: undefined;
      workload: MimirWorkload;
      refreshError: Error | null;
    };

const isNotFound = (error: Error | null | undefined) =>
  error?.name === 'NotFoundError';

function useResourceRead(
  address: ResourceAppAddress | undefined,
): SoftwareAppRead {
  const installationName = address?.installationName ?? '';
  const target = { name: address?.name ?? '', namespace: address?.namespace };
  const app = useResource(installationName, App, target, {
    enabled: address?.kind === 'app',
    refetchInterval: APP_REFRESH_MS,
  });
  const release = useResource(installationName, HelmRelease, target, {
    enabled: address?.kind === 'helmrelease',
    refetchInterval: APP_REFRESH_MS,
  });
  const read = address?.kind === 'app' ? app : release;
  const resource = read.resource as App | HelmRelease | undefined;
  const error = read.error as Error | null;

  return useMemo<SoftwareAppRead>(() => {
    // Gone since it was read: not found, as a link to it would be.
    if (isNotFound(error)) {
      return { state: 'not-found' };
    }
    if (resource) {
      return { state: 'read', resource, refreshError: error };
    }
    if (error) {
      return { state: 'failed', error };
    }
    if (read.isLoading) {
      return { state: 'loading' };
    }
    return { state: 'not-found' };
  }, [resource, error, read.isLoading]);
}

function useWorkloadRead(
  address: WorkloadAppAddress | undefined,
): SoftwareAppRead {
  const installationName = address?.installationName ?? '';
  const mimirAvailable = useMimirAvailable(installationName);
  const clustersByInstallation = useMemo(
    () =>
      address && mimirAvailable
        ? { [address.installationName]: [address.cluster] }
        : undefined,
    [address, mimirAvailable],
  );
  const { workloads, isLoading, errors } = useMimirWorkloads({
    clustersByInstallation,
  });
  const workload = useMemo(
    () =>
      address
        ? workloads.find(
            candidate =>
              candidate.kind === address.kind &&
              candidate.clusterName === address.cluster &&
              candidate.namespace === address.namespace &&
              candidate.name === address.name,
          )
        : undefined,
    [address, workloads],
  );
  const error = errors[0] ?? null;

  return useMemo<SoftwareAppRead>(() => {
    if (mimirAvailable === false) {
      return { state: 'no-metrics' };
    }
    if (workload) {
      return { state: 'read', workload, refreshError: error };
    }
    if (error) {
      return { state: 'failed', error };
    }
    if (mimirAvailable === undefined || isLoading) {
      return { state: 'loading' };
    }
    return { state: 'not-found' };
  }, [mimirAvailable, workload, error, isLoading]);
}

/**
 * Reads the app an address names: an App or a HelmRelease from its
 * installation, re-read every {@link APP_REFRESH_MS}; a workload alone from
 * the metrics of its cluster.
 */
export function useSoftwareAppRead(
  address: SoftwareAppAddress,
): SoftwareAppRead {
  const isWorkload = isWorkloadAppAddress(address);
  const resourceRead = useResourceRead(
    isWorkload ? undefined : (address as ResourceAppAddress),
  );
  const workloadRead = useWorkloadRead(
    isWorkload ? (address as WorkloadAppAddress) : undefined,
  );
  return isWorkload ? workloadRead : resourceRead;
}

/** Reads the app again: every read of its installation, metrics included. */
export function useRereadSoftwareApp(installationName: string): () => void {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({
      predicate: isClusterReadQuery(installationName),
    });
    void queryClient.invalidateQueries({
      queryKey: ['mimir-workloads', installationName],
    });
  };
}
