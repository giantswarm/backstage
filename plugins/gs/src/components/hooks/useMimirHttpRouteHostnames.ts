import { useMemo } from 'react';
import {
  useMimirQuery,
  MimirMetricSample,
} from '@giantswarm/backstage-plugin-gs-react';
import {
  CertmanagerCertificateExpirationTimestampSeconds,
  CertmanagerCertificateReadyStatus,
  GatewayApiGatewayListenerInfo,
  GatewayApiHttprouteHostnameInfo,
  GatewayApiHttprouteParentInfo,
} from '@giantswarm/backstage-plugin-gs-common';
import { HostnameCertInfo, resolveHostnameCert } from './resolveHostnameCert';
import { samplesOf } from './mimirSamples';

export interface HttpRouteHostname {
  /** The hostname exposed by the HTTPRoute (the `hostname` label). */
  hostname: string;
  /** All labels of the series, exposed verbatim for debugging/filtering. */
  labels: Record<string, string>;
  /** The serving TLS certificate, resolved via the Gateway listener. */
  cert?: HostnameCertInfo;
}

/**
 * Groups the raw series by `hostname` and merges their labels. The same
 * hostname can be exposed by several HTTPRoutes (e.g. a route and its
 * companion HTTP→HTTPS redirect route), producing one series each. For each
 * label, values that agree collapse to a single value; values that differ
 * across the merged series are joined (e.g. `name` becomes a comma-separated
 * list of route names), so no debugging detail is lost.
 */
function extractHostnames(samples: MimirMetricSample[]): HttpRouteHostname[] {
  const byHostname = new Map<string, Record<string, Set<string>>>();
  for (const sample of samples) {
    const hostname = sample.metric.hostname ?? '';
    let labelSets = byHostname.get(hostname);
    if (!labelSets) {
      labelSets = {};
      byHostname.set(hostname, labelSets);
    }
    for (const [key, value] of Object.entries(sample.metric)) {
      (labelSets[key] ??= new Set()).add(value);
    }
  }

  return Array.from(byHostname.entries())
    .map(([hostname, labelSets]) => {
      const labels: Record<string, string> = {};
      for (const [key, values] of Object.entries(labelSets)) {
        labels[key] = Array.from(values).sort().join(', ');
      }
      return { hostname, labels };
    })
    .sort((a, b) => a.hostname.localeCompare(b.hostname));
}

/** The queries behind {@link useMimirHttpRouteHostnames}, for one namespace. */
export function httpRouteHostnameQueries(
  clusterName: string | undefined,
  namespace: string | undefined,
) {
  const nsSelector = `cluster_id="${clusterName}",namespace="${namespace}"`;
  const clusterSelector = `cluster_id="${clusterName}"`;
  return {
    hostnamesQuery: `${GatewayApiHttprouteHostnameInfo.name}{${nsSelector}}`,
    parentsQuery: `${GatewayApiHttprouteParentInfo.name}{${nsSelector}}`,
    listenersQuery: `${GatewayApiGatewayListenerInfo.name}{${clusterSelector}}`,
    expirationQuery: `${CertmanagerCertificateExpirationTimestampSeconds.name}{${clusterSelector}}`,
    readyQuery: `${CertmanagerCertificateReadyStatus.name}{${clusterSelector}}`,
  };
}

/**
 * Fetches the hostnames exposed by Gateway API HTTPRoutes in the workload's
 * target namespace, and enriches each with its serving TLS certificate.
 *
 * The metric carries no backendRef, so hostnames are narrowed to the workload
 * via `cluster_id` + `namespace`. Certificates are resolved by walking
 * HTTPRoute → Gateway listener → cert-manager Certificate (see
 * `resolveHostnameCert`). The full label set is surfaced per series so the
 * filtering can be verified. The certificate reads only enrich the
 * hostnames: `isLoading` and `error` are the hostnames' read alone;
 * `certificatesLoading` and `certificatesError` (the first of them that
 * failed) say how the certificate reads went, for a page that shows it;
 * `hasRead` and `certificatesRead` whether they answered once, so a failed
 * re-read can keep the last answer on screen.
 */
export function useMimirHttpRouteHostnames(options: {
  installationName: string;
  clusterName: string | undefined;
  namespace: string | undefined;
  refetchInterval?: number | false;
  /**
   * Only these routes (`<namespace>/<name>`), their hostnames and their
   * certificates, so that another route with the same hostname lends it no
   * certificate. All of the namespace's when left out (the classic card).
   */
  routes?: ReadonlySet<string>;
}) {
  const { installationName, clusterName, namespace, refetchInterval, routes } =
    options;

  const isEnabled = Boolean(clusterName && namespace);
  const {
    hostnamesQuery,
    parentsQuery,
    listenersQuery,
    expirationQuery,
    readyQuery,
  } = httpRouteHostnameQueries(clusterName, namespace);

  const {
    data: hostnamesData,
    isLoading,
    error,
  } = useMimirQuery({
    installationName,
    query: hostnamesQuery,
    enabled: isEnabled,
    refetchInterval,
  });

  // Certificate-resolution queries. These only enrich the result — failures or
  // slowness here must not block rendering the hostnames themselves.
  const {
    data: parentsData,
    isLoading: parentsLoading,
    error: parentsError,
  } = useMimirQuery({
    installationName,
    query: parentsQuery,
    enabled: isEnabled,
    refetchInterval,
  });
  const {
    data: listenersData,
    isLoading: listenersLoading,
    error: listenersError,
  } = useMimirQuery({
    installationName,
    query: listenersQuery,
    enabled: isEnabled,
    refetchInterval,
  });
  const {
    data: expirationData,
    isLoading: expirationLoading,
    error: expirationError,
  } = useMimirQuery({
    installationName,
    query: expirationQuery,
    enabled: isEnabled,
    refetchInterval,
  });
  const {
    data: readyData,
    isLoading: readyLoading,
    error: readyError,
  } = useMimirQuery({
    installationName,
    query: readyQuery,
    enabled: isEnabled,
    refetchInterval,
  });

  return useMemo(() => {
    const hostnameSamples = routes
      ? samplesOf(hostnamesData).filter(sample =>
          routes.has(`${sample.metric.namespace}/${sample.metric.name}`),
        )
      : samplesOf(hostnamesData);
    const inputs = {
      hostnameSamples,
      parentSamples: samplesOf(parentsData),
      listenerSamples: samplesOf(listenersData),
      expirationSamples: samplesOf(expirationData),
      readySamples: samplesOf(readyData),
    };

    const hostnames = extractHostnames(hostnameSamples).map(entry => ({
      ...entry,
      cert: resolveHostnameCert(entry.hostname, inputs),
    }));

    // For pages that say so (the Software app's Routes tab): the classic
    // card reads only `hostnames`, `isLoading` and `error`.
    const certificatesError =
      parentsError ?? listenersError ?? expirationError ?? readyError ?? null;
    const certificatesLoading =
      parentsLoading || listenersLoading || expirationLoading || readyLoading;

    // Whether a read answered once: react-query keeps the last answer when
    // a re-read fails, so a failure with an answer is a re-read's.
    const hasRead = hostnamesData !== undefined;
    const certificatesRead =
      parentsData !== undefined &&
      listenersData !== undefined &&
      expirationData !== undefined &&
      readyData !== undefined;

    return {
      hostnames,
      isLoading,
      error,
      hasRead,
      certificatesLoading,
      certificatesError,
      certificatesRead,
    };
  }, [
    hostnamesData,
    routes,
    parentsData,
    listenersData,
    expirationData,
    readyData,
    isLoading,
    error,
    parentsLoading,
    listenersLoading,
    expirationLoading,
    readyLoading,
    parentsError,
    listenersError,
    expirationError,
    readyError,
  ]);
}
