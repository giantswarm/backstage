import { useMemo } from 'react';
import { useMimirQuery } from '@giantswarm/backstage-plugin-gs-react';
import { GatewayApiHttprouteRuleBackendInfo } from '@giantswarm/backstage-plugin-gs-common';
import {
  type HttpRouteHostname,
  useMimirHttpRouteHostnames,
} from '../hooks/useMimirHttpRouteHostnames';
import { useMimirWorkloads } from '../hooks/useMimirWorkloads';
import { samplesOf } from '../hooks/mimirSamples';
import { APP_REFRESH_MS } from './SoftwareAppPage/useSoftwareAppRead';
import { releaseRefOf } from './releaseRefs';
import {
  hostnamesOfRoutes,
  routeServicesOf,
  routesToServices,
  servicesOfApp,
  workloadClaimantKey,
} from './routeOwnership';
import type { SoftwareAppView } from './softwareAppView';
import { useInstallationReleases } from './useInstallationReleases';
import type { ReleaseRef } from './workloadAttribution';

/**
 * How the routes were matched to the app: by the Services they send
 * traffic to; or, where that cannot be told (the cluster's metrics name no
 * backends, or the backends, the workloads or the other apps could not be
 * read), as the classic card does, every route of the namespace; or not
 * yet, while what the match needs is read.
 */
export type RouteMatching = 'pending' | 'backends' | 'namespace';

export type SoftwareAppRoutes = {
  /** The app's hostnames, each with its certificate. */
  hostnames: HttpRouteHostname[];
  matching: RouteMatching;
  /** The routes' backends could not be read: the namespace rule applies. */
  backendsError: Error | null;
  /** The workloads of the cluster could not be read: the namespace rule applies. */
  workloadsErrors: Error[];
  /**
   * The installation's Apps or HelmReleases could not be listed (a 403 for
   * one who may not list them): the namespace rule applies.
   */
  releasesErrors: Error[];
  isLoading: boolean;
  error: Error | null;
  hasRead: boolean;
  certificatesLoading: boolean;
  certificatesError: Error | null;
  certificatesRead: boolean;
};

const NO_ERRORS: Error[] = [];

/** The app as a claimant of Services: its release, or its workload alone. */
function selfOf(view: SoftwareAppView): ReleaseRef | undefined {
  if (view.resource) {
    return releaseRefOf(view.resource, view.data);
  }
  const { workload } = view;
  if (!workload) return undefined;
  return {
    key: workloadClaimantKey(workload),
    installationName: workload.installationName,
    kind: workload.kind,
    name: workload.name,
    namespace: workload.namespace,
    clusterName: workload.clusterName,
    workloadNamespace: workload.namespace,
    releaseName: workload.name,
  };
}

/**
 * The hostnames of an app's routes, read again every 30 seconds: the
 * HTTPRoutes of the namespace it runs in on its cluster
 * (`useMimirHttpRouteHostnames`, the classic card's reads), kept where one
 * of their backends is a Service of the app (`servicesOfApp`, the Software
 * section's name rule). Where the cluster exports no route backends
 * (`gatewayapi_httproute_rule_backend_info`), or they, the cluster's
 * workloads or the installation's Apps and HelmReleases could not be read,
 * every route of the namespace, as the classic card lists them.
 */
export function useSoftwareAppRoutes(
  view: SoftwareAppView,
  { enabled = true }: { enabled?: boolean } = {},
): SoftwareAppRoutes {
  const { installationName, clusterName } = view.data;
  const namespace = view.workloadNamespace;
  const hostnamesRead = useMimirHttpRouteHostnames({
    installationName,
    clusterName: enabled ? clusterName : undefined,
    namespace,
    refetchInterval: APP_REFRESH_MS,
  });
  const backends = useMimirQuery({
    installationName,
    query: `${GatewayApiHttprouteRuleBackendInfo.name}{cluster_id="${clusterName}"}`,
    enabled: enabled && Boolean(clusterName),
    refetchInterval: APP_REFRESH_MS,
  });
  const clustersByInstallation = useMemo(
    () =>
      enabled && clusterName
        ? { [installationName]: [clusterName] }
        : undefined,
    [enabled, installationName, clusterName],
  );
  const workloads = useMimirWorkloads({
    clustersByInstallation,
    refetchInterval: APP_REFRESH_MS,
  });
  const installation = useInstallationReleases(installationName, enabled);

  const backendSamples = backends.data ? samplesOf(backends.data) : undefined;
  const matchingLoading =
    enabled &&
    Boolean(clusterName) &&
    (backends.isLoading ||
      (backendSamples !== undefined &&
        backendSamples.length > 0 &&
        (workloads.isLoading || installation.isLoading)));

  const hasBackends = backendSamples !== undefined && backendSamples.length > 0;
  // What the match needs could not all be read: rather than claim by
  // half the names, every route of the namespace, saying why.
  const workloadsErrors = hasBackends ? workloads.errors : NO_ERRORS;
  const releasesErrors = hasBackends ? installation.errors : NO_ERRORS;
  const incomplete = workloadsErrors.length > 0 || releasesErrors.length > 0;

  const matched = useMemo(() => {
    const self = selfOf(view);
    // No series at all: the cluster's metrics name no route backends.
    if (!self || !hasBackends || incomplete || matchingLoading) {
      return undefined;
    }
    const routeServices = routeServicesOf(backendSamples!);
    const named = new Set<string>();
    for (const services of routeServices.values()) {
      for (const service of services) {
        if (service.namespace === namespace) named.add(service.name);
      }
    }
    const services = servicesOfApp({
      self,
      releases: installation.releases,
      workloads: workloads.workloads,
      services: [...named],
      byPrefix: true,
    });
    return routesToServices(routeServices, namespace, services);
  }, [
    view,
    hasBackends,
    incomplete,
    matchingLoading,
    backendSamples,
    namespace,
    installation.releases,
    workloads.workloads,
  ]);

  const hostnames = useMemo(
    () =>
      matched
        ? hostnamesOfRoutes(hostnamesRead.hostnames, namespace, matched)
        : hostnamesRead.hostnames,
    [matched, hostnamesRead.hostnames, namespace],
  );

  let matching: RouteMatching = 'namespace';
  if (matched) matching = 'backends';
  else if (matchingLoading) matching = 'pending';

  return {
    hostnames,
    matching,
    workloadsErrors,
    releasesErrors,
    // A failed re-read keeps the backends last read, and their matching.
    backendsError: backendSamples ? null : (backends.error as Error | null),
    isLoading: hostnamesRead.isLoading || matchingLoading,
    error: hostnamesRead.error as Error | null,
    hasRead: hostnamesRead.hasRead,
    certificatesLoading: hostnamesRead.certificatesLoading,
    certificatesError: hostnamesRead.certificatesError as Error | null,
    certificatesRead: hostnamesRead.certificatesRead,
  };
}
