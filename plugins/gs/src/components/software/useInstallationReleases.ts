import { useMemo } from 'react';
import {
  App,
  HelmRelease,
  OCIRepository,
  useResources,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { releaseRefOfResource } from './releaseRefs';
import type { ReleaseRef } from './workloadAttribution';

export type InstallationReleases = {
  /** The installation's Apps and HelmReleases, as the Apps list reads them. */
  releases: ReleaseRef[];
  isLoading: boolean;
  /** Whether its Apps or HelmReleases could not be read. */
  failed: boolean;
};

/**
 * An installation's Apps and HelmReleases, with their OCIRepositories for
 * their charts' names: the same reads, and so the same cache, as the Apps
 * list's, for {@link attributeWorkloads} to tell their workloads apart as
 * the list does.
 */
export function useInstallationReleases(
  installationName: string,
  enabled: boolean,
): InstallationReleases {
  const installations = enabled ? [installationName] : [];
  const apps = useResources(installations, App);
  const helmReleases = useResources(installations, HelmRelease);
  const ociRepositories = useResources(installations, OCIRepository);
  const releases = useMemo(
    () =>
      [...apps.resources, ...helmReleases.resources].map(resource =>
        releaseRefOfResource(resource, ociRepositories.resources),
      ),
    [apps.resources, helmReleases.resources, ociRepositories.resources],
  );
  return {
    releases,
    isLoading:
      enabled &&
      (apps.isLoading || helmReleases.isLoading || ociRepositories.isLoading),
    failed: apps.errors.length > 0 || helmReleases.errors.length > 0,
  };
}
