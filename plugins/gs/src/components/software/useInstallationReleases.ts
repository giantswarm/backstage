import { useMemo } from 'react';
import {
  App,
  type ErrorInfoUnion,
  HelmRelease,
  isNotFoundError,
  OCIRepository,
  useResources,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { releaseRefOfResource } from './releaseRefs';
import type { ReleaseRef } from './workloadAttribution';

export type InstallationReleases = {
  /** The installation's Apps and HelmReleases, as the Apps list reads them. */
  releases: ReleaseRef[];
  isLoading: boolean;
  /**
   * Why its Apps or HelmReleases could not be listed, as a 403 for a
   * person who may read one release but not list them: then `releases` may
   * not be all of them. Empty where they were, or where the environment
   * does not serve the API (it has none).
   */
  errors: Error[];
  /**
   * Whether the Apps and HelmReleases were listed once: an error with this
   * true is a failed re-read's.
   */
  hasRead: boolean;
};

/** A failure to list a kind, as a person reads it; none for an API not served. */
function listErrorsOf(kind: string, errors: ErrorInfoUnion[]): Error[] {
  return errors
    .filter(info => info.type === 'incompatibility' || !isNotFoundError(info))
    .map(info =>
      info.type === 'incompatibility'
        ? new Error(
            `${kind}: the environment serves ${info.incompatibility.serverVersions.join(', ')}, which the portal does not read`,
          )
        : new Error(`${kind}: ${info.error.message}`),
    );
}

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
  const errors = useMemo(
    () => [
      ...listErrorsOf('Apps', apps.errors),
      ...listErrorsOf('HelmReleases', helmReleases.errors),
    ],
    [apps.errors, helmReleases.errors],
  );
  const answered = (queries: { query: { data?: unknown } }[] = []) =>
    queries.length > 0 &&
    queries.every(({ query }) => query.data !== undefined);
  return {
    releases,
    hasRead: answered(apps.queries) && answered(helmReleases.queries),
    isLoading:
      enabled &&
      (apps.isLoading || helmReleases.isLoading || ociRepositories.isLoading),
    errors,
  };
}
