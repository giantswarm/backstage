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
import { useInstallationReleases } from '../useInstallationReleases';
import { attributeWorkloads } from '../workloadAttribution';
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
 * - `unsupported`: the environment serves the App or HelmRelease API only in
 *   versions the portal does not read, so it cannot say whether the app is
 *   there;
 * - `failed`: the read (or the discovery of the API's versions) failed, with
 *   why;
 * - `read`: the App or HelmRelease, or the workload as Mimir reports it,
 *   with the error of a re-read that failed since.
 */
export type SoftwareAppRead =
  | { state: 'loading' }
  | { state: 'not-found' }
  | { state: 'no-metrics' }
  | {
      state: 'unsupported';
      /** The versions the environment serves. */
      serverVersions: readonly string[];
      /** The versions the portal reads. */
      clientVersions: readonly string[];
    }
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
  const incompatibility = read.incompatibilities[0];
  // A 404 of the API group means the environment does not serve it: no such
  // app there, as for a missing resource. Any other failure of discovery
  // leaves the read undecided.
  const discoveryError = read.discoveryErrors.find(
    info => !isNotFound(info.error),
  )?.error;

  return useMemo<SoftwareAppRead>(() => {
    // Gone since it was read: not found, as a link to it would be.
    if (isNotFound(error)) {
      return { state: 'not-found' };
    }
    if (resource) {
      return { state: 'read', resource, refreshError: error };
    }
    // Without a version the portal reads, nothing is asked: the app may well
    // be there, so it is not "not found".
    if (incompatibility) {
      return {
        state: 'unsupported',
        serverVersions: incompatibility.serverVersions,
        clientVersions: incompatibility.clientVersions,
      };
    }
    if (error ?? discoveryError) {
      return { state: 'failed', error: (error ?? discoveryError)! };
    }
    if (read.isLoading) {
      return { state: 'loading' };
    }
    return { state: 'not-found' };
  }, [resource, error, incompatibility, discoveryError, read.isLoading]);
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
  // Read again as often as an App or a HelmRelease is, while the tab is
  // visible, and when it is shown again.
  const { workloads, isLoading, errors } = useMimirWorkloads({
    clustersByInstallation,
    refetchInterval: APP_REFRESH_MS,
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
  // A workload an App or a HelmRelease installs is that app's, on the
  // app's page, as the Apps list shows it: its own address names nothing.
  const installation = useInstallationReleases(
    installationName,
    Boolean(address),
  );
  const claimed = useMemo(
    () =>
      workload
        ? attributeWorkloads(installation.releases, [workload]).unclaimed
            .length === 0
        : false,
    [workload, installation.releases],
  );

  return useMemo<SoftwareAppRead>(() => {
    if (mimirAvailable === false) {
      return { state: 'no-metrics' };
    }
    if (workload && installation.isLoading) {
      return { state: 'loading' };
    }
    if (workload && claimed) {
      return { state: 'not-found' };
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
  }, [
    mimirAvailable,
    workload,
    installation.isLoading,
    claimed,
    error,
    isLoading,
  ]);
}

/**
 * Reads the app an address names: an App or a HelmRelease from its
 * installation, a workload alone from the metrics of its cluster, either
 * read again every {@link APP_REFRESH_MS} while the tab is visible.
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
