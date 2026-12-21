import type { MimirMetricSample } from '@giantswarm/backstage-plugin-gs-react';
import type { HttpRouteHostname } from '../hooks/useMimirHttpRouteHostnames';
import type { MimirWorkload } from '../hooks/useMimirWorkloads';
import { attributeWorkloads, type ReleaseRef } from './workloadAttribution';

/** The metric exports `backend0_*` to `backend2_*` per rule. */
const BACKENDS_PER_RULE = 3;

/**
 * The Services each HTTPRoute sends traffic to, by `<namespace>/<name>` of
 * the route, from `gatewayapi_httproute_rule_backend_info` (a series per
 * rule, with its first three backendRefs). A backendRef of another kind is
 * left out; one without a namespace is in the route's.
 */
export function routeServicesOf(
  samples: readonly MimirMetricSample[],
): Map<string, { namespace: string; name: string }[]> {
  const byRoute = new Map<string, { namespace: string; name: string }[]>();
  for (const { metric } of samples) {
    const routeNamespace = metric.namespace ?? '';
    const key = `${routeNamespace}/${metric.name ?? ''}`;
    const services = byRoute.get(key) ?? [];
    for (let i = 0; i < BACKENDS_PER_RULE; i++) {
      const name = metric[`backend${i}_name`];
      const kind = metric[`backend${i}_kind`] || 'Service';
      if (!name || kind !== 'Service') continue;
      services.push({
        namespace: metric[`backend${i}_namespace`] || routeNamespace,
        name,
      });
    }
    byRoute.set(key, services);
  }
  return byRoute;
}

/** {@link ReleaseRef.key} of a workload no App or HelmRelease installs. */
export function workloadClaimantKey(workload: {
  installationName: string;
  clusterName: string;
  namespace: string;
  kind: string;
  name: string;
}): string {
  return `${workload.installationName}/${workload.clusterName}/${workload.namespace}/${workload.kind}/${workload.name}`;
}

/** A workload alone as a claimant of Services: named after itself. */
function claimantOfWorkload(workload: MimirWorkload): ReleaseRef {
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
 * The Services in a namespace that belong to an app, by the Software
 * section's name rule ({@link attributeWorkloads}): a Service is told
 * apart as a workload is, by its name, among the Apps and HelmReleases
 * that install into the namespace and the workloads there that none of
 * them installs. The longest name claims it, so a workload `checkout` does
 * not take the Service `checkout-worker` of a workload of that name.
 */
export function servicesOfApp({
  self,
  releases,
  workloads,
  services,
  byPrefix,
}: {
  /** The app: its release, or the claimant of its workload alone. */
  self: ReleaseRef;
  /** The installation's Apps and HelmReleases. */
  releases: readonly ReleaseRef[];
  /** The workloads Mimir reports on the app's cluster. */
  workloads: readonly MimirWorkload[];
  /** The Services the routes send traffic to, in the app's namespace. */
  services: readonly string[];
  /** False where not every App or HelmRelease could be read. */
  byPrefix: boolean;
}): Set<string> {
  const others = releases.filter(release => release.key !== self.key);
  // The workloads alone are those no App or HelmRelease installs: a
  // workload's own claimant joins only once they are known.
  const isRelease = ['app', 'helmrelease'].includes(self.kind.toLowerCase());
  const firstClaimants = isRelease ? [self, ...others] : others;
  const { byRelease: claimed, unclaimed } = attributeWorkloads(
    firstClaimants,
    workloads,
    { byPrefix },
  );
  const alone = unclaimed
    .map(claimantOfWorkload)
    .filter(claimant => claimant.key !== self.key);
  // A release also claims the Services named after the workloads it
  // installs (by owner or instance label, as Overview counts them): a chart
  // may name them otherwise than the release (`fullnameOverride`). Each is
  // a claimant of its own name under the release's key, so the longest
  // name still wins across apps.
  const byKey = new Map(firstClaimants.map(release => [release.key, release]));
  const installed: ReleaseRef[] = [];
  for (const [key, claimedWorkloads] of claimed) {
    const release = byKey.get(key);
    if (!release) continue;
    for (const workload of claimedWorkloads) {
      installed.push({
        ...release,
        releaseName: workload.name,
        chartName: undefined,
      });
    }
  }
  const asWorkloads: MimirWorkload[] = services.map(name => ({
    installationName: self.installationName,
    // A Service is told apart by its name only: its kind plays no part.
    kind: 'deployment',
    name,
    namespace: self.workloadNamespace,
    clusterName: self.clusterName ?? '',
    desiredReplicas: 0,
    readyReplicas: 0,
    createdTimestamp: undefined,
    kubeLabels: {},
    rawMetrics: [],
  }));
  const { byRelease } = attributeWorkloads(
    [self, ...others, ...installed, ...alone],
    asWorkloads,
    { byPrefix },
  );
  return new Set((byRelease.get(self.key) ?? []).map(service => service.name));
}

/**
 * The routes in `namespace` that send traffic to one of `services` (in
 * that namespace), by `<namespace>/<name>`.
 */
export function routesToServices(
  routeServices: ReadonlyMap<string, { namespace: string; name: string }[]>,
  namespace: string,
  services: ReadonlySet<string>,
): Set<string> {
  const routes = new Set<string>();
  for (const [route, backends] of routeServices) {
    if (!route.startsWith(`${namespace}/`)) continue;
    if (
      backends.some(
        backend =>
          backend.namespace === namespace && services.has(backend.name),
      )
    ) {
      routes.add(route);
    }
  }
  return routes;
}

/**
 * The hostnames of the routes kept, each naming only those of its routes;
 * a hostname none of them has is left out.
 */
export function hostnamesOfRoutes(
  hostnames: readonly HttpRouteHostname[],
  namespace: string,
  routes: ReadonlySet<string>,
): HttpRouteHostname[] {
  return hostnames.flatMap(entry => {
    const names = (entry.labels.name ?? '')
      .split(', ')
      .filter(name => routes.has(`${namespace}/${name}`));
    if (names.length === 0) return [];
    return [{ ...entry, labels: { ...entry.labels, name: names.join(', ') } }];
  });
}
