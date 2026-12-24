import { renderHook } from '@testing-library/react';
import { useMimirHttpRouteHostnames } from './useMimirHttpRouteHostnames';

type Answer = { data?: unknown; isLoading: boolean; error: Error | null };

let mockAnswers: Record<string, Answer>;
const mockQueries: { query: string; enabled?: boolean }[] = [];

jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useMimirQuery: (options: { query: string; enabled?: boolean }) => {
    mockQueries.push(options);
    const metric = options.query.slice(0, options.query.indexOf('{'));
    return mockAnswers[metric] ?? { isLoading: false, error: null };
  },
}));

function vector(...metrics: Record<string, string>[]) {
  return {
    status: 'success',
    data: {
      resultType: 'vector',
      result: metrics.map(metric => ({ metric, value: [0, '1'] })),
    },
  };
}

const answered = (data: unknown): Answer => ({
  data,
  isLoading: false,
  error: null,
});

function render(routes?: Set<string>) {
  return renderHook(() =>
    useMimirHttpRouteHostnames({
      installationName: 'meadow',
      clusterName: 'thyme-juniper',
      namespace: 'shop',
      refetchInterval: 30_000,
      routes,
    }),
  ).result.current;
}

describe('useMimirHttpRouteHostnames', () => {
  beforeEach(() => {
    mockQueries.length = 0;
    mockAnswers = {
      gatewayapi_httproute_hostname_info: answered(
        vector(
          { hostname: 'shop.example.com', namespace: 'shop', name: 'shop' },
          { hostname: 'shop.example.com', namespace: 'shop', name: 'redir' },
        ),
      ),
      gatewayapi_httproute_parent_info: answered(
        vector({
          namespace: 'shop',
          name: 'shop',
          parent_name: 'gw',
          parent_namespace: 'edge',
          parent_section_name: 'https',
        }),
      ),
      gatewayapi_gateway_listener_info: answered(
        vector({
          namespace: 'edge',
          name: 'gw',
          listener_name: 'https',
          hostname: '*.example.com',
        }),
      ),
      certmanager_certificate_expiration_timestamp_seconds: answered(
        vector({ name: 'gateway-gw-https', exported_namespace: 'edge' }),
      ),
      certmanager_certificate_ready_status: answered(vector()),
    };
  });

  // The classic deployment page's card reads these: they must not change.
  it('sends the classic queries, unchanged', () => {
    render();
    expect(mockQueries.map(q => q.query)).toEqual([
      'gatewayapi_httproute_hostname_info{cluster_id="thyme-juniper",namespace="shop"}',
      'gatewayapi_httproute_parent_info{cluster_id="thyme-juniper",namespace="shop"}',
      'gatewayapi_gateway_listener_info{cluster_id="thyme-juniper"}',
      'certmanager_certificate_expiration_timestamp_seconds{cluster_id="thyme-juniper"}',
      'certmanager_certificate_ready_status{cluster_id="thyme-juniper"}',
    ]);
  });

  it('merges the series of a hostname and resolves its certificate', () => {
    const { hostnames, isLoading, error } = render();
    expect(isLoading).toBe(false);
    expect(error).toBeNull();
    expect(hostnames).toEqual([
      {
        hostname: 'shop.example.com',
        labels: {
          hostname: 'shop.example.com',
          namespace: 'shop',
          name: 'redir, shop',
        },
        cert: expect.objectContaining({
          certName: 'gateway-gw-https',
          namespace: 'edge',
          hostnamePattern: '*.example.com',
          expirationSeconds: 1,
        }),
      },
    ]);
  });

  describe('two routes that share a hostname on Gateways with different certificates', () => {
    beforeEach(() => {
      mockAnswers.gatewayapi_httproute_hostname_info = answered(
        vector(
          {
            hostname: 'shop.example.com',
            namespace: 'shop',
            name: 'storefront',
          },
          {
            hostname: 'shop.example.com',
            namespace: 'shop',
            name: 'checkout-web',
          },
        ),
      );
      // storefront's parent comes first: it would lend its certificate.
      mockAnswers.gatewayapi_httproute_parent_info = answered(
        vector(
          {
            namespace: 'shop',
            name: 'storefront',
            parent_name: 'main',
            parent_namespace: 'edge',
            parent_section_name: 'https',
          },
          {
            namespace: 'shop',
            name: 'checkout-web',
            parent_name: 'internal',
            parent_namespace: 'edge',
            parent_section_name: 'internal-https',
          },
        ),
      );
      mockAnswers.gatewayapi_gateway_listener_info = answered(
        vector(
          {
            namespace: 'edge',
            name: 'main',
            listener_name: 'https',
            hostname: '*.example.com',
          },
          {
            namespace: 'edge',
            name: 'internal',
            listener_name: 'internal-https',
            hostname: '*.example.com',
          },
        ),
      );
      mockAnswers.certmanager_certificate_expiration_timestamp_seconds =
        answered(
          vector(
            { name: 'gateway-main-https', exported_namespace: 'edge' },
            {
              name: 'gateway-internal-internal-https',
              exported_namespace: 'edge',
            },
          ),
        );
    });

    it('gives the hostname the certificate of the routes asked for alone', () => {
      const [entry] = render(new Set(['shop/checkout-web'])).hostnames;
      expect(entry.labels.name).toBe('checkout-web');
      expect(entry.cert?.certName).toBe('gateway-internal-internal-https');
    });

    it('lists every route of the namespace where no routes are asked for', () => {
      const [entry] = render().hostnames;
      expect(entry.labels.name).toBe('checkout-web, storefront');
      expect(entry.cert?.certName).toBe('gateway-main-https');
    });
  });

  it('keeps a failed certificate read out of the hostnames read, and says it apart', () => {
    const failure = new Error('timed out');
    mockAnswers.gatewayapi_httproute_parent_info = {
      isLoading: false,
      error: failure,
    };
    const result = render();
    expect(result.error).toBeNull();
    expect(result.isLoading).toBe(false);
    expect(result.hostnames.map(h => h.hostname)).toEqual(['shop.example.com']);
    expect(result.hostnames[0].cert).toBeUndefined();
    expect(result.certificatesError).toBe(failure);
    expect(result.certificatesRead).toBe(false);
    expect(result.hasRead).toBe(true);
  });

  it('says a failed re-read apart from a first read, by the answer it keeps', () => {
    const failure = new Error('timed out');
    const kept = mockAnswers.gatewayapi_httproute_hostname_info.data;
    mockAnswers.gatewayapi_httproute_hostname_info = {
      data: kept,
      isLoading: false,
      error: failure,
    };
    mockAnswers.gatewayapi_httproute_parent_info = {
      ...mockAnswers.gatewayapi_httproute_parent_info,
      error: failure,
    };
    const result = render();
    expect(result.error).toBe(failure);
    expect(result.hasRead).toBe(true);
    expect(result.hostnames[0].cert?.certName).toBe('gateway-gw-https');
    expect(result.certificatesError).toBe(failure);
    expect(result.certificatesRead).toBe(true);
  });

  it('says the hostnames read failed, and the certificates still loading', () => {
    const failure = new Error('timed out');
    mockAnswers.gatewayapi_httproute_hostname_info = {
      isLoading: false,
      error: failure,
    };
    mockAnswers.certmanager_certificate_ready_status = {
      isLoading: true,
      error: null,
    };
    const result = render();
    expect(result.error).toBe(failure);
    expect(result.hasRead).toBe(false);
    expect(result.hostnames).toEqual([]);
    expect(result.certificatesLoading).toBe(true);
    expect(result.certificatesError).toBeNull();
  });
});
