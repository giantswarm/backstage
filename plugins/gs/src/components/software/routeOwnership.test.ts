import type { MimirWorkload } from '../hooks/useMimirWorkloads';
import {
  hostnamesOfRoutes,
  routeServicesOf,
  routesToServices,
  servicesOfApp,
  workloadClaimantKey,
} from './routeOwnership';
import type { ReleaseRef } from './workloadAttribution';

function workload(name: string, namespace = 'shop'): MimirWorkload {
  return {
    installationName: 'meadow',
    kind: 'deployment',
    name,
    namespace,
    clusterName: 'thyme-juniper',
    desiredReplicas: 1,
    readyReplicas: 1,
    createdTimestamp: undefined,
    kubeLabels: {},
    rawMetrics: [],
  };
}

function alone(name: string): ReleaseRef {
  const w = workload(name);
  return {
    key: workloadClaimantKey(w),
    installationName: 'meadow',
    kind: 'deployment',
    name,
    namespace: 'shop',
    clusterName: 'thyme-juniper',
    workloadNamespace: 'shop',
    releaseName: name,
  };
}

function release(name: string, releaseName = name): ReleaseRef {
  return {
    key: `meadow/helmrelease/org-x/${name}`,
    installationName: 'meadow',
    kind: 'HelmRelease',
    name,
    namespace: 'org-x',
    clusterName: 'thyme-juniper',
    workloadNamespace: 'shop',
    releaseName,
  };
}

describe('routeServicesOf', () => {
  it('reads each route’s Services from its rules, in the route’s namespace by default', () => {
    const byRoute = routeServicesOf([
      {
        metric: {
          namespace: 'shop',
          name: 'web',
          backend0_kind: 'Service',
          backend0_name: 'checkout',
          backend1_name: 'payments',
          backend1_namespace: 'payments',
          backend2_kind: 'Backend',
          backend2_name: 'external',
        },
        value: [0, '1'],
      },
      { metric: { namespace: 'shop', name: 'redirect' }, value: [0, '1'] },
    ]);
    expect(byRoute.get('shop/web')).toEqual([
      { namespace: 'shop', name: 'checkout' },
      { namespace: 'payments', name: 'payments' },
    ]);
    expect(byRoute.get('shop/redirect')).toEqual([]);
  });
});

describe('servicesOfApp', () => {
  const workloads = [workload('checkout'), workload('checkout-worker')];
  const services = ['checkout', 'checkout-worker', 'storefront'];

  it('gives checkout and checkout-worker each their own Service', () => {
    expect(
      servicesOfApp({
        self: alone('checkout'),
        releases: [],
        workloads,
        services,
        byPrefix: true,
      }),
    ).toEqual(new Set(['checkout']));
    expect(
      servicesOfApp({
        self: alone('checkout-worker'),
        releases: [],
        workloads,
        services,
        byPrefix: true,
      }),
    ).toEqual(new Set(['checkout-worker']));
  });

  it('gives a release the Services named after it, the longest name winning', () => {
    const shop = release('shop');
    expect(
      servicesOfApp({
        self: shop,
        releases: [shop, release('shop-admin')],
        workloads: [],
        services: ['shop', 'shop-web', 'shop-admin', 'shop-admin-api'],
        byPrefix: true,
      }),
    ).toEqual(new Set(['shop', 'shop-web']));
  });

  it('gives a release the Services named after the workloads it installs, as a fullnameOverride chart names them', () => {
    const storefront = {
      ...workload('storefront'),
      kubeLabels: { 'app.kubernetes.io/instance': 'shop-frontend' },
    };
    const shopFrontend = release('shop-frontend');
    const named = [
      'storefront',
      'storefront-legacy',
      'storefront-legacy-admin',
      'checkout',
    ];
    const ofRelease = servicesOfApp({
      self: shopFrontend,
      releases: [shopFrontend],
      workloads: [
        storefront,
        workload('checkout'),
        workload('storefront-legacy-admin'),
      ],
      services: named,
      byPrefix: true,
    });
    // storefront-legacy-admin is a workload alone, whose longer name wins.
    expect(ofRelease).toEqual(new Set(['storefront', 'storefront-legacy']));
    const ofAdmin = servicesOfApp({
      self: alone('storefront-legacy-admin'),
      releases: [shopFrontend],
      workloads: [
        storefront,
        workload('checkout'),
        workload('storefront-legacy-admin'),
      ],
      services: named,
      byPrefix: true,
    });
    expect(ofAdmin).toEqual(new Set(['storefront-legacy-admin']));
  });

  it('claims only an exact name where not every release could be read', () => {
    const shop = release('shop');
    expect(
      servicesOfApp({
        self: shop,
        releases: [shop],
        workloads: [],
        services: ['shop', 'shop-web'],
        byPrefix: false,
      }),
    ).toEqual(new Set(['shop']));
  });
});

describe('routesToServices and hostnamesOfRoutes', () => {
  const routeServices = new Map([
    ['shop/web', [{ namespace: 'shop', name: 'checkout' }]],
    ['shop/hooks', [{ namespace: 'shop', name: 'checkout-worker' }]],
    ['shop/pay', [{ namespace: 'payments', name: 'checkout' }]],
    ['api/web', [{ namespace: 'api', name: 'checkout' }]],
  ]);

  it('keeps the routes of the namespace to the app’s Services there', () => {
    expect(
      routesToServices(routeServices, 'shop', new Set(['checkout'])),
    ).toEqual(new Set(['shop/web']));
  });

  it('keeps the hostnames of those routes, naming only those routes', () => {
    expect(
      hostnamesOfRoutes(
        [
          { hostname: 'a.example.com', labels: { name: 'hooks, web' } },
          { hostname: 'b.example.com', labels: { name: 'hooks' } },
        ],
        'shop',
        new Set(['shop/web']),
      ),
    ).toEqual([{ hostname: 'a.example.com', labels: { name: 'web' } }]);
  });
});
