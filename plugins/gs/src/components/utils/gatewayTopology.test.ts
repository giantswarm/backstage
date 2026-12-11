import { MimirMetricSample } from '@giantswarm/backstage-plugin-gs-react';
import {
  GatewayTopologyInputs,
  buildGatewayTopology,
  conditionsRank,
  isRouteBroken,
} from './gatewayTopology';

function sample(
  labels: Record<string, string>,
  value: string = '1',
): MimirMetricSample {
  return { metric: labels, value: [1234567890, value] };
}

function inputs(
  overrides: Partial<GatewayTopologyInputs> = {},
): GatewayTopologyInputs {
  return {
    gatewayInfo: [],
    gatewayStatus: [],
    listenerInfo: [],
    listenerAttachedRoutes: [],
    routeParentInfo: [],
    routeHostnameInfo: [],
    routeStatusParentInfo: [],
    routeAccepted: [],
    routeResolvedRefs: [],
    routeRuleBackendInfo: [],
    ...overrides,
  };
}

const gw = { namespace: 'envoy-gateway-system', name: 'giantswarm-default' };
const route = { namespace: 'team-a', name: 'shop' };
const publicParent = {
  parent_namespace: 'envoy-gateway-system',
  parent_name: 'giantswarm-default',
  parent_section_name: 'https',
};

describe('buildGatewayTopology', () => {
  it('builds gateways with class, conditions and listeners', () => {
    const { gateways } = buildGatewayTopology(
      inputs({
        gatewayInfo: [
          sample({ ...gw, gatewayclass_name: 'giantswarm-default' }),
        ],
        gatewayStatus: [
          sample({ ...gw, type: 'Accepted' }, '1'),
          sample({ ...gw, type: 'Programmed' }, '0'),
        ],
        listenerInfo: [
          sample({
            ...gw,
            listener_name: 'https',
            protocol: 'HTTPS',
            port: '443',
            hostname: '*.example.com',
            tls_mode: 'Terminate',
          }),
          sample({
            ...gw,
            listener_name: 'http',
            protocol: 'HTTP',
            port: '80',
          }),
        ],
        listenerAttachedRoutes: [
          sample({ ...gw, listener_name: 'https' }, '3'),
        ],
      }),
    );

    expect(gateways).toHaveLength(1);
    expect(gateways[0]).toMatchObject({
      id: 'envoy-gateway-system/giantswarm-default',
      className: 'giantswarm-default',
      accepted: { status: 'true' },
      programmed: { status: 'false' },
    });
    expect(gateways[0].listeners.map(l => l.name)).toEqual(['http', 'https']);
    expect(gateways[0].listeners[1]).toMatchObject({
      protocol: 'HTTPS',
      port: '443',
      hostname: '*.example.com',
      tlsMode: 'Terminate',
      attachedRoutes: 3,
    });
    expect(gateways[0].listeners[0].attachedRoutes).toBeUndefined();
  });

  it('reports a missing gateway condition as not reported, not as healthy', () => {
    const { gateways } = buildGatewayTopology(
      inputs({ gatewayInfo: [sample(gw)] }),
    );
    expect(gateways[0].accepted).toEqual({ status: 'not-reported' });
    expect(gateways[0].programmed).toEqual({ status: 'not-reported' });
  });

  it('knows a gateway from its listeners when the info series is missing', () => {
    const { gateways } = buildGatewayTopology(
      inputs({ listenerInfo: [sample({ ...gw, listener_name: 'http' })] }),
    );
    expect(gateways.map(g => g.id)).toEqual([
      'envoy-gateway-system/giantswarm-default',
    ]);
  });

  it('joins route conditions with reasons to their parents', () => {
    const { routes } = buildGatewayTopology(
      inputs({
        routeParentInfo: [sample({ ...route, ...publicParent })],
        routeHostnameInfo: [
          sample({ ...route, hostname: 'shop.example.com' }),
          sample({ ...route, hostname: 'api.example.com' }),
        ],
        routeAccepted: [
          sample({ ...route, ...publicParent, reason: 'Accepted' }, '1'),
        ],
        routeResolvedRefs: [
          sample({ ...route, ...publicParent, reason: 'RefNotPermitted' }, '0'),
        ],
      }),
    );

    expect(routes).toHaveLength(1);
    expect(routes[0].hostnames).toEqual([
      'api.example.com',
      'shop.example.com',
    ]);
    expect(routes[0].parents).toEqual([
      {
        kind: 'Gateway',
        namespace: 'envoy-gateway-system',
        name: 'giantswarm-default',
        sectionName: 'https',
        accepted: { status: 'true', reason: 'Accepted' },
        resolvedRefs: { status: 'false', reason: 'RefNotPermitted' },
      },
    ]);
    expect(isRouteBroken(routes[0])).toBe(true);
  });

  it('defaults a parentRef without namespace to the route namespace on both sides', () => {
    const local = { parent_name: 'local-gw', parent_section_name: '' };
    const { routes } = buildGatewayTopology(
      inputs({
        routeParentInfo: [sample({ ...route, ...local })],
        routeAccepted: [
          sample({
            ...route,
            parent_namespace: 'team-a',
            parent_name: 'local-gw',
            reason: 'Accepted',
          }),
        ],
      }),
    );
    expect(routes[0].parents[0]).toMatchObject({
      namespace: 'team-a',
      sectionName: '',
      accepted: { status: 'true', reason: 'Accepted' },
    });
  });

  it('marks route conditions not available when status is written but no conditions are exported', () => {
    const { routes } = buildGatewayTopology(
      inputs({
        routeParentInfo: [sample({ ...route, ...publicParent })],
        routeStatusParentInfo: [sample({ ...route, ...publicParent })],
        routeAccepted: [],
        routeResolvedRefs: undefined,
      }),
    );
    expect(routes[0].parents[0].accepted).toEqual({
      status: 'not-available',
      cause: 'not-exported',
    });
    expect(routes[0].parents[0].resolvedRefs).toEqual({
      status: 'not-available',
      cause: 'load-failed',
    });
    expect(isRouteBroken(routes[0])).toBe(false);
  });

  it('marks route conditions not reported when the controller wrote no status', () => {
    const { routes } = buildGatewayTopology(
      inputs({
        routeParentInfo: [sample({ ...route, ...publicParent })],
        routeStatusParentInfo: [],
        routeAccepted: [],
        routeResolvedRefs: [],
      }),
    );
    expect(routes[0].parents[0].accepted).toEqual({ status: 'not-reported' });
    expect(routes[0].parents[0].resolvedRefs).toEqual({
      status: 'not-reported',
    });
  });

  it('keeps the worst condition when several series share a parent', () => {
    const { routes } = buildGatewayTopology(
      inputs({
        routeParentInfo: [sample({ ...route, ...publicParent })],
        routeAccepted: [
          sample(
            {
              ...route,
              ...publicParent,
              controller_name: 'a',
              reason: 'Accepted',
            },
            '1',
          ),
          sample(
            {
              ...route,
              ...publicParent,
              controller_name: 'b',
              reason: 'NotAllowedByListeners',
            },
            '0',
          ),
          sample(
            {
              ...route,
              ...publicParent,
              controller_name: 'c',
              reason: 'Accepted',
            },
            '1',
          ),
        ],
      }),
    );
    expect(routes[0].parents[0].accepted).toEqual({
      status: 'false',
      reason: 'NotAllowedByListeners',
    });
  });

  it('reports what failed secondary queries would show as not available', () => {
    const { gateways, routes } = buildGatewayTopology(
      inputs({
        gatewayInfo: [sample(gw)],
        gatewayStatus: undefined,
        listenerInfo: [sample({ ...gw, listener_name: 'https' })],
        listenerAttachedRoutes: undefined,
        routeParentInfo: [sample({ ...route, ...publicParent })],
        routeHostnameInfo: undefined,
      }),
    );
    expect(gateways[0].accepted).toEqual({
      status: 'not-available',
      cause: 'load-failed',
    });
    expect(gateways[0].listeners[0].attachedRoutes).toBeUndefined();
    expect(routes[0].hostnames).toBeUndefined();
  });

  it('marks a route condition not reported when other routes have one', () => {
    const other = { namespace: 'team-b', name: 'other' };
    const { routes } = buildGatewayTopology(
      inputs({
        routeParentInfo: [
          sample({ ...route, ...publicParent }),
          sample({ ...other, ...publicParent }),
        ],
        routeAccepted: [
          sample({ ...other, ...publicParent, reason: 'Accepted' }),
        ],
      }),
    );
    const shop = routes.find(r => r.name === 'shop');
    expect(shop?.parents[0].accepted).toEqual({ status: 'not-reported' });
  });

  it('joins conditions to a ListenerSet parent, apart from a Gateway of the same name', () => {
    // As on cicdprod: the route's only parentRef is a ListenerSet in its own
    // namespace, and the controller also reports the Gateway behind it.
    const listenerSet = {
      parent_kind: 'ListenerSet',
      parent_name: 'shop',
      parent_section_name: 'shop-https',
    };
    const sameNameGateway = {
      parent_kind: 'Gateway',
      parent_namespace: 'team-a',
      parent_name: 'shop',
      parent_section_name: 'shop-https',
    };
    const { routes } = buildGatewayTopology(
      inputs({
        routeParentInfo: [sample({ ...route, ...listenerSet })],
        routeStatusParentInfo: [
          sample({ ...route, ...listenerSet }),
          sample({ ...route, ...sameNameGateway }),
        ],
        routeAccepted: [
          sample(
            { ...route, ...listenerSet, reason: 'NotAllowedByListeners' },
            '0',
          ),
          sample({ ...route, ...sameNameGateway, reason: 'Accepted' }),
        ],
        routeResolvedRefs: [
          sample({ ...route, ...listenerSet, reason: 'ResolvedRefs' }),
        ],
      }),
    );
    expect(routes[0].parents).toEqual([
      {
        kind: 'ListenerSet',
        namespace: 'team-a',
        name: 'shop',
        sectionName: 'shop-https',
        accepted: { status: 'false', reason: 'NotAllowedByListeners' },
        resolvedRefs: { status: 'true', reason: 'ResolvedRefs' },
      },
    ]);
    expect(isRouteBroken(routes[0])).toBe(true);
  });

  it('keeps parentRefs that differ only by port apart', () => {
    const port = (p: string) => ({
      ...route,
      ...publicParent,
      parent_section_name: '',
      parent_port: p,
    });
    const { routes } = buildGatewayTopology(
      inputs({
        routeParentInfo: [sample(port('80')), sample(port('443'))],
        routeAccepted: [
          sample({ ...port('80'), reason: 'Accepted' }),
          sample({ ...port('443'), reason: 'NotAllowedByListeners' }, '0'),
        ],
      }),
    );
    expect(routes[0].parents.map(p => [p.port, p.accepted.status])).toEqual([
      ['443', 'false'],
      ['80', 'true'],
    ]);
  });

  it('does not list a route attached only to other kinds, even with hostnames', () => {
    const { routes } = buildGatewayTopology(
      inputs({
        routeParentInfo: [
          sample({ ...route, parent_name: 'mesh', parent_kind: 'Service' }),
        ],
        routeHostnameInfo: [sample({ ...route, hostname: 'shop.example.com' })],
      }),
    );
    expect(routes).toEqual([]);
  });

  it('ranks failing, then unreported, then healthy conditions', () => {
    expect(conditionsRank([{ status: 'true' }, { status: 'false' }])).toBe(0);
    expect(
      conditionsRank([{ status: 'true' }, { status: 'not-reported' }]),
    ).toBe(1);
    expect(
      conditionsRank([{ status: 'true' }, { status: 'not-available' }]),
    ).toBe(2);
  });

  it('ignores parents that are not Gateways or ListenerSets and values that are not finite', () => {
    const { routes } = buildGatewayTopology(
      inputs({
        routeParentInfo: [
          sample({ ...route, ...publicParent, parent_kind: 'Gateway' }),
          sample({ ...route, parent_name: 'mesh', parent_kind: 'Service' }),
        ],
        routeAccepted: [sample({ ...route, ...publicParent }, 'NaN')],
      }),
    );
    expect(routes[0].parents).toHaveLength(1);
    // The only Accepted series was NaN, so nothing usable was exported, and
    // without a status entry the condition counts as not reported.
    expect(routes[0].parents[0].accepted).toEqual({ status: 'not-reported' });
  });

  describe('backends', () => {
    const parentInfo = [sample({ ...route, ...publicParent })];

    // As exported on a test cluster: a 90/10 split, the second backend in
    // another namespace, and a redirect rule without backends.
    const splitRule = sample({
      ...route,
      match_path_type: 'PathPrefix',
      match_path: '/',
      backend0_kind: 'Service',
      backend0_name: 'app-v1',
      backend0_port: '80',
      backend0_weight: '90',
      backend1_kind: 'Service',
      backend1_name: 'app-v2',
      backend1_namespace: 'other',
      backend1_port: '80',
      backend1_weight: '10',
    });
    const redirectRule = sample({
      ...route,
      match_path_type: 'PathPrefix',
      match_path: '/old',
    });

    it('lists the backends of all rules with the weights of a split', () => {
      const { routes } = buildGatewayTopology(
        inputs({
          routeParentInfo: parentInfo,
          routeRuleBackendInfo: [splitRule, redirectRule],
        }),
      );
      expect(routes[0].backends).toEqual({
        status: 'available',
        backends: [
          {
            kind: 'Service',
            namespace: 'team-a',
            name: 'app-v1',
            port: '80',
            weight: '90',
          },
          {
            kind: 'Service',
            namespace: 'other',
            name: 'app-v2',
            port: '80',
            weight: '10',
          },
        ],
        mayHaveMore: false,
      });
    });

    it('drops a weight that is ambiguous across rules, in any series order', () => {
      const split = (path: string, weight: string) =>
        sample({
          ...route,
          match_path: path,
          backend0_name: 'app',
          backend0_port: '80',
          backend0_weight: weight,
          backend1_name: 'canary',
          backend1_port: '80',
          backend1_weight: '10',
        });
      const alone = sample({
        ...route,
        match_path: '/c',
        backend0_name: 'app',
        backend0_port: '80',
        backend0_weight: '1',
      });
      for (const series of [
        [split('/a', '90'), alone],
        [alone, split('/a', '90')],
        [split('/a', '90'), split('/b', '50')],
      ]) {
        const { routes } = buildGatewayTopology(
          inputs({ routeParentInfo: parentInfo, routeRuleBackendInfo: series }),
        );
        const backends =
          routes[0].backends.status === 'available'
            ? routes[0].backends.backends
            : [];
        expect(backends.find(b => b.name === 'app')?.weight).toBeUndefined();
      }
    });

    it('drops the weight of a single backend and lists a backend shared by rules once', () => {
      const single = (path: string) =>
        sample({
          ...route,
          match_path: path,
          backend0_name: 'app',
          backend0_port: '8080',
          backend0_weight: '1',
        });
      const { routes } = buildGatewayTopology(
        inputs({
          routeParentInfo: parentInfo,
          routeRuleBackendInfo: [single('/a'), single('/b')],
        }),
      );
      expect(routes[0].backends).toEqual({
        status: 'available',
        backends: [
          {
            kind: 'Service',
            namespace: 'team-a',
            name: 'app',
            port: '8080',
            weight: undefined,
          },
        ],
        mayHaveMore: false,
      });
    });

    it('counts a rule once when several pods export it', () => {
      const fromPod = (pod: string) =>
        sample({
          ...route,
          pod,
          match_path: '/',
          backend0_name: 'app-v1',
          backend0_weight: '90',
          backend1_name: 'app-v2',
          backend1_weight: '10',
        });
      const { routes } = buildGatewayTopology(
        inputs({
          routeParentInfo: parentInfo,
          routeRuleBackendInfo: [fromPod('ksm-a'), fromPod('ksm-b')],
        }),
      );
      const backends =
        routes[0].backends.status === 'available'
          ? routes[0].backends.backends
          : [];
      expect(backends.map(b => [b.name, b.weight])).toEqual([
        ['app-v1', '90'],
        ['app-v2', '10'],
      ]);
    });

    it('drops all weights of a rule when one of its backends is in another rule', () => {
      const { routes } = buildGatewayTopology(
        inputs({
          routeParentInfo: parentInfo,
          routeRuleBackendInfo: [
            sample({
              ...route,
              match_path: '/a',
              backend0_name: 'x',
              backend0_weight: '90',
              backend1_name: 'y',
              backend1_weight: '10',
            }),
            sample({ ...route, match_path: '/b', backend0_name: 'y' }),
          ],
        }),
      );
      const backends =
        routes[0].backends.status === 'available'
          ? routes[0].backends.backends
          : [];
      expect(backends.map(b => [b.name, b.weight])).toEqual([
        ['x', undefined],
        ['y', undefined],
      ]);
    });

    const weightsOf = (series: ReturnType<typeof sample>[]) => {
      const { routes } = buildGatewayTopology(
        inputs({ routeParentInfo: parentInfo, routeRuleBackendInfo: series }),
      );
      return routes[0].backends.status === 'available'
        ? routes[0].backends.backends.map(b => [b.name, b.weight])
        : [];
    };

    it('treats a missing weight as the default 1', () => {
      expect(
        weightsOf([
          sample({
            ...route,
            backend0_name: 'a',
            backend0_weight: '1',
            backend1_name: 'b',
          }),
        ]),
      ).toEqual([
        ['a', undefined],
        ['b', undefined],
      ]);
      expect(
        weightsOf([
          sample({
            ...route,
            backend0_name: 'a',
            backend1_name: 'b',
            backend1_weight: '3',
          }),
        ]),
      ).toEqual([
        ['a', '1'],
        ['b', '3'],
      ]);
    });

    it('shows no split when more than one rule of the route splits', () => {
      const split = (path: string, names: string[], weights: string[]) =>
        sample({
          ...route,
          match_path: path,
          backend0_name: names[0],
          backend0_weight: weights[0],
          backend1_name: names[1],
          backend1_weight: weights[1],
        });
      expect(
        weightsOf([
          split('/a', ['app', 'canary'], ['90', '10']),
          split('/b', ['api', 'api-canary'], ['1', '3']),
        ]),
      ).toEqual([
        ['api', undefined],
        ['api-canary', undefined],
        ['app', undefined],
        ['canary', undefined],
      ]);
    });

    it('keeps a weight of 0, which means no traffic', () => {
      expect(
        weightsOf([
          sample({ ...route, backend0_name: 'off', backend0_weight: '0' }),
          sample({
            ...route,
            match_path: '/b',
            backend0_name: 'a',
            backend0_weight: '1',
            backend1_name: 'b',
            backend1_weight: '3',
          }),
          sample({
            ...route,
            match_path: '/c',
            backend0_name: 'c',
            backend0_weight: '2',
            backend1_name: 'd',
            backend1_weight: '1',
          }),
        ]),
      ).toEqual([
        ['a', undefined],
        ['b', undefined],
        ['c', undefined],
        ['d', undefined],
        ['off', '0'],
      ]);
    });

    it('keeps a weight of 0 only where no reference gives the backend traffic', () => {
      // Within the one split.
      expect(
        weightsOf([
          sample({
            ...route,
            backend0_name: 'a',
            backend0_weight: '0',
            backend1_name: 'b',
            backend1_weight: '1',
          }),
        ]),
      ).toEqual([
        ['a', '0'],
        ['b', '1'],
      ]);
      // Listed twice in one rule, once with traffic, in either order.
      for (const weights of [
        ['0', '1'],
        ['1', '0'],
      ]) {
        expect(
          weightsOf([
            sample({
              ...route,
              backend0_name: 'a',
              backend0_weight: weights[0],
              backend1_name: 'a',
              backend1_weight: weights[1],
            }),
          ]),
        ).toEqual([['a', undefined]]);
      }
      // 0 in two rules.
      expect(
        weightsOf([
          sample({ ...route, backend0_name: 'off', backend0_weight: '0' }),
          sample({
            ...route,
            match_path: '/b',
            backend0_name: 'off',
            backend0_weight: '0',
          }),
        ]),
      ).toEqual([['off', '0']]);
    });

    it('shows no weights for a rule that lists a backend twice or may have more backends', () => {
      expect(
        weightsOf([
          sample({
            ...route,
            backend0_name: 'x',
            backend0_weight: '90',
            backend1_name: 'x',
            backend1_weight: '10',
          }),
        ]),
      ).toEqual([['x', undefined]]);
      expect(
        weightsOf([
          sample({
            ...route,
            backend0_name: 'b0',
            backend0_weight: '5',
            backend1_name: 'b1',
            backend1_weight: '1',
            backend2_name: 'b2',
            backend2_weight: '1',
          }),
        ]),
      ).toEqual([
        ['b0', undefined],
        ['b1', undefined],
        ['b2', undefined],
      ]);
    });

    it('drops equal weights, which the API server defaults to 1', () => {
      const { routes } = buildGatewayTopology(
        inputs({
          routeParentInfo: parentInfo,
          routeRuleBackendInfo: [
            sample({
              ...route,
              backend0_name: 'b0',
              backend0_weight: '1',
              backend1_name: 'b1',
              backend1_weight: '1',
            }),
          ],
        }),
      );
      const backends =
        routes[0].backends.status === 'available'
          ? routes[0].backends.backends
          : [];
      expect(backends.map(b => [b.name, b.weight])).toEqual([
        ['b0', undefined],
        ['b1', undefined],
      ]);
    });

    it('sorts a name before its longer variants', () => {
      const { routes } = buildGatewayTopology(
        inputs({
          routeParentInfo: parentInfo,
          routeRuleBackendInfo: [
            sample({
              ...route,
              backend0_name: 'api-canary',
              backend1_name: 'api',
            }),
          ],
        }),
      );
      const backends =
        routes[0].backends.status === 'available'
          ? routes[0].backends.backends
          : [];
      expect(backends.map(b => b.name)).toEqual(['api', 'api-canary']);
    });

    it('says a rule with three backends may have more', () => {
      const { routes } = buildGatewayTopology(
        inputs({
          routeParentInfo: parentInfo,
          routeRuleBackendInfo: [
            sample({
              ...route,
              backend0_name: 'b0',
              backend1_name: 'b1',
              backend2_name: 'b2',
            }),
          ],
        }),
      );
      expect(routes[0].backends).toMatchObject({
        status: 'available',
        mayHaveMore: true,
      });
    });

    it('reports a route with only a redirect rule as having no backends', () => {
      const { routes } = buildGatewayTopology(
        inputs({
          routeParentInfo: parentInfo,
          routeRuleBackendInfo: [redirectRule],
        }),
      );
      expect(routes[0].backends).toEqual({
        status: 'available',
        backends: [],
        mayHaveMore: false,
      });
    });

    it('tells a cluster without the metric apart from a failed load and a missing route', () => {
      const otherRoute = sample({ namespace: 'team-b', name: 'other' });
      const of = (routeRuleBackendInfo: MimirMetricSample[] | undefined) =>
        buildGatewayTopology(
          inputs({ routeParentInfo: parentInfo, routeRuleBackendInfo }),
        ).routes[0].backends;

      expect(of([])).toEqual({
        status: 'not-available',
        cause: 'not-exported',
      });
      expect(of(undefined)).toEqual({
        status: 'not-available',
        cause: 'load-failed',
      });
      expect(of([otherRoute])).toEqual({ status: 'not-reported' });
    });
  });
});
