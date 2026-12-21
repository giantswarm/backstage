import { createFixtureDataSet } from '@giantswarm/backstage-plugin-gs-common/fixtures';
import {
  FIXTURE_INSTALLATIONS,
  GatewayApiGatewayInfo,
  GatewayApiGatewayListenerInfo,
  GatewayApiGatewayStatus,
  GatewayApiGatewayStatusListenerAttachedRoutes,
  GatewayApiHttprouteHostnameInfo,
  GatewayApiHttprouteParentInfo,
  GatewayApiHttprouteRuleBackendInfo,
  GatewayApiHttprouteStatusParentAccepted,
  GatewayApiHttprouteStatusParentInfo,
  GatewayApiHttprouteStatusParentResolvedRefs,
} from '@giantswarm/backstage-plugin-gs-common';
import { clusterMetricsSelector } from '@giantswarm/backstage-plugin-gs-react';
import { buildGatewayTopology } from '../../../components/utils/gatewayTopology';
import {
  buildGatewayPolicies,
  policyMetrics,
} from '../../../components/utils/gatewayPolicies';
import { resolveHostnameCert } from '../../../components/hooks/resolveHostnameCert';
import { samplesOf } from '../../../components/hooks/mimirSamples';
import { httpRouteHostnameQueries } from '../../../components/hooks/useMimirHttpRouteHostnames';
import { MimirFixtureApi } from './MimirFixtureApi';

const NOW = Date.UTC(2026, 10, 16, 12);
const data = createFixtureDataSet({ now: NOW });
const mimir = new MimirFixtureApi(
  () => data,
  () => NOW,
);
const installation = FIXTURE_INSTALLATIONS[0];
const workload = data.clusters.filter(
  c =>
    c.installation === installation &&
    c.kind === 'workload' &&
    c.state === 'ready',
);

/** The samples of one metric on a cluster, queried as the Gateways tab does. */
async function samples(names: string[], cluster: string) {
  const answer = await mimir.query({
    installationName: installation,
    query: clusterMetricsSelector(names, cluster),
  });
  return answer.data.result;
}

/** The topology the Gateways tab builds for a cluster. */
async function topologyOf(cluster: string) {
  const one = (metric: { name: string }) => samples([metric.name], cluster);
  return buildGatewayTopology({
    gatewayInfo: await one(GatewayApiGatewayInfo),
    gatewayStatus: await one(GatewayApiGatewayStatus),
    listenerInfo: await one(GatewayApiGatewayListenerInfo),
    listenerAttachedRoutes: await one(
      GatewayApiGatewayStatusListenerAttachedRoutes,
    ),
    routeParentInfo: await one(GatewayApiHttprouteParentInfo),
    routeHostnameInfo: await one(GatewayApiHttprouteHostnameInfo),
    routeStatusParentInfo: await one(GatewayApiHttprouteStatusParentInfo),
    routeAccepted: await one(GatewayApiHttprouteStatusParentAccepted),
    routeResolvedRefs: await one(GatewayApiHttprouteStatusParentResolvedRefs),
    routeRuleBackendInfo: await one(GatewayApiHttprouteRuleBackendInfo),
  });
}

async function policiesOf(cluster: string) {
  return buildGatewayPolicies({
    created: await samples(
      policyMetrics.map(m => m.created),
      cluster,
    ),
    info: await samples(
      policyMetrics.map(m => m.info),
      cluster,
    ),
    targetInfo: await samples(
      policyMetrics.map(m => m.targetInfo),
      cluster,
    ),
    ancestorAccepted: await samples(
      policyMetrics.map(m => m.ancestorAccepted),
      cluster,
    ),
  });
}

describe('the fixture Gateway API series, as the Gateways tab reads them', () => {
  it('shows every state of the tab on a cluster with the current bundles', async () => {
    const { gateways, routes } = await topologyOf(workload[0].name);
    const gatewayByName = new Map(gateways.map(g => [g.name, g]));
    expect([...gatewayByName.keys()].sort()).toEqual([
      'giantswarm-default',
      'legacy-edge',
      'payments-internal',
    ]);
    const main = gatewayByName.get('giantswarm-default')!;
    expect(main).toMatchObject({
      accepted: { status: 'true' },
      programmed: { status: 'true' },
    });
    expect(main.listeners.map(l => l.name)).toEqual(['http', 'https']);
    expect(gatewayByName.get('legacy-edge')?.programmed).toEqual({
      status: 'false',
      reason: 'AddressNotAssigned',
    });

    const byName = new Map(routes.map(route => [route.name, route]));
    expect(byName.get('storefront')?.backends).toMatchObject({
      status: 'available',
      backends: [
        { name: 'storefront', weight: '90' },
        { name: 'storefront-next', namespace: 'shop-preview', weight: '10' },
      ],
    });
    expect(byName.get('checkout')?.parents[0].resolvedRefs).toEqual({
      status: 'false',
      reason: 'RefNotPermitted',
    });
    expect(byName.get('public-api')?.backends).toMatchObject({
      status: 'available',
      backends: [
        { name: 'api', weight: undefined },
        { name: 'api-canary', weight: undefined },
      ],
    });
    expect(byName.get('catalog')?.backends).toMatchObject({
      mayHaveMore: true,
    });
    // On two Gateways, the internal one rejecting its hostname.
    expect(
      byName
        .get('public-api')
        ?.parents.map(p => [p.name, p.accepted.status])
        .sort(),
    ).toEqual([
      ['giantswarm-default', 'true'],
      ['payments-internal', 'false'],
    ]);
    expect(byName.get('admin-console')?.parents[0].accepted).toEqual({
      status: 'not-reported',
    });
    expect(byName.get('event-webhooks')?.parents[0]).toMatchObject({
      kind: 'ListenerSet',
      accepted: { status: 'false', reason: 'NotAllowedByListeners' },
    });
    expect(byName.get('old-shop-redirect')?.backends).toEqual({
      status: 'available',
      backends: [],
      mayHaveMore: false,
    });
  });

  it('shows what older bundles do not export on every third cluster', async () => {
    const { routes } = await topologyOf(workload[2].name);
    expect(routes.length).toBeGreaterThan(0);
    for (const route of routes) {
      expect(route.backends).toEqual({
        status: 'not-available',
        cause: 'not-exported',
      });
    }
    const storefront = routes.find(route => route.name === 'storefront');
    expect(storefront?.parents[0].accepted).toEqual({
      status: 'not-available',
      cause: 'not-exported',
    });
  });

  it('serves policies that are accepted, rejected and unattached', async () => {
    const policies = await policiesOf(workload[0].name);
    const byName = new Map(policies.map(policy => [policy.name, policy]));
    expect(byName.get('storefront-timeouts')?.ancestors[0].accepted).toEqual({
      status: 'true',
      reason: 'Accepted',
    });
    expect(byName.get('checkout-basic-auth')?.ancestors[0].accepted).toEqual({
      status: 'false',
      reason: 'Invalid',
    });
    expect(byName.get('storefront-retired-oidc')?.ancestors).toEqual([]);
  });

  it('has no Gateway on the management cluster', async () => {
    const management = data.clusters.find(
      c => c.installation === installation && c.kind === 'management',
    );
    expect(management).toBeDefined();
    const { gateways, routes } = await topologyOf(management!.name);
    expect(gateways).toEqual([]);
    expect(routes).toEqual([]);
  });
});

describe('the fixture HTTPRoute series, as a Software app’s Routes tab reads them', () => {
  const appCluster = data.apps.find(
    app => app.installation === installation && app.name === 'checkout',
  )!.cluster;

  /** The tab's reads for one namespace: its hostnames with certificates. */
  async function routesIn(namespace: string) {
    const queries = httpRouteHostnameQueries(appCluster, namespace);
    const read = async (query: string) =>
      samplesOf(await mimir.query({ installationName: installation, query }));
    const inputs = {
      hostnameSamples: await read(queries.hostnamesQuery),
      parentSamples: await read(queries.parentsQuery),
      listenerSamples: await read(queries.listenersQuery),
      expirationSamples: await read(queries.expirationQuery),
      readySamples: await read(queries.readyQuery),
    };
    return [...new Set(inputs.hostnameSamples.map(s => s.metric.hostname))]
      .sort()
      .map(hostname => ({
        hostname,
        cert: resolveHostnameCert(hostname, inputs),
      }));
  }

  it('gives the shop several hostnames and routes, with the main certificate', async () => {
    const routes = await routesIn('shop');
    expect(routes.map(r => r.hostname)).toEqual([
      `checkout.${appCluster}.example.com`,
      `legacy.${appCluster}.example.com`,
      `old-shop.${appCluster}.example.com`,
      `shop.${appCluster}.example.com`,
    ]);
    const checkout = routes[0].cert!;
    expect(checkout).toMatchObject({
      certName: 'gateway-giantswarm-default-https',
      namespace: 'envoy-gateway-system',
      ready: 'True',
      issuerName: 'letsencrypt-giantswarm',
    });
    expect(checkout.expirationSeconds! * 1000 - NOW).toBe(62 * 86_400_000);
    // On the Gateway's plain HTTP listener: no certificate.
    expect(routes[1].cert).toBeUndefined();
  });

  it('gives the payments routes a certificate that expires in five days', async () => {
    const routes = await routesIn('payments');
    expect(routes.map(r => r.cert?.certName)).toEqual([
      'gateway-payments-internal-internal-https',
      'gateway-payments-internal-internal-https',
    ]);
    expect(routes[0].cert!.expirationSeconds! * 1000 - NOW).toBe(
      5 * 86_400_000,
    );
  });

  it('has no routes in the orders namespace', async () => {
    expect(await routesIn('orders')).toEqual([]);
  });

  it('fails the routes read in cache, and the parents read in shipping', async () => {
    const cache = httpRouteHostnameQueries(appCluster, 'cache');
    await expect(
      mimir.query({
        installationName: installation,
        query: cache.hostnamesQuery,
      }),
    ).rejects.toThrow(/query timed out/);
    await expect(
      mimir.query({
        installationName: installation,
        query: cache.parentsQuery,
      }),
    ).resolves.toBeDefined();

    const shipping = httpRouteHostnameQueries(appCluster, 'shipping');
    const hostnames = samplesOf(
      await mimir.query({
        installationName: installation,
        query: shipping.hostnamesQuery,
      }),
    ).map(s => s.metric.hostname);
    expect(hostnames.sort()).toEqual([
      `labels-eu.${appCluster}.example.com`,
      `labels.${appCluster}.example.com`,
    ]);
    await expect(
      mimir.query({
        installationName: installation,
        query: shipping.parentsQuery,
      }),
    ).rejects.toThrow(/query timed out/);
  });
});
