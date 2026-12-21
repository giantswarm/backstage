import { renderInTestApp } from '@backstage/frontend-test-utils';
import { screen, within } from '@testing-library/react';
import {
  mockContainerWidth,
  mockPhoneLayout,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';
import type { HttpRouteHostname } from '../../hooks/useMimirHttpRouteHostnames';
import {
  SoftwareAppRoutesContent,
  type SoftwareAppRoutesContentProps,
} from './SoftwareAppRoutes';

const NOW = Date.parse('2026-12-21T12:00:00Z');
const DAY = 86_400_000;

const mainCert = {
  certName: 'gateway-giantswarm-default-https',
  namespace: 'envoy-gateway-system',
  hostnamePattern: '*.thyme-juniper.example.com',
  ready: 'True' as const,
  expirationSeconds: (NOW + 62 * DAY) / 1000,
  issuerName: 'letsencrypt-giantswarm',
};

const internalCert = {
  ...mainCert,
  certName: 'gateway-payments-internal-internal-https',
  namespace: 'payments',
  expirationSeconds: (NOW + 5 * DAY) / 1000,
};

const HOSTNAMES: HttpRouteHostname[] = [
  {
    hostname: 'checkout.thyme-juniper.example.com',
    labels: { name: 'checkout', namespace: 'shop' },
    cert: mainCert,
  },
  {
    hostname: 'ledger.internal.thyme-juniper.example.com',
    labels: { name: 'ledger-api', namespace: 'shop' },
    cert: internalCert,
  },
  {
    hostname: 'legacy.thyme-juniper.example.com',
    labels: { name: 'legacy-storefront', namespace: 'shop' },
  },
];

function props(
  overrides: Partial<SoftwareAppRoutesContentProps> = {},
): SoftwareAppRoutesContentProps {
  return {
    installationName: 'meadow',
    appName: 'checkout',
    matching: 'backends',
    backendsError: null,
    workloadsErrors: [],
    workloadsRead: true,
    releasesErrors: [],
    releasesRead: true,
    clusterName: 'thyme-juniper',
    namespace: 'shop',
    hostnames: HOSTNAMES,
    isLoading: false,
    error: null,
    hasRead: true,
    certificatesLoading: false,
    certificatesError: null,
    certificatesRead: true,
    now: NOW,
    ...overrides,
  };
}

function rowOf(hostname: string) {
  const row = screen.getByRole('rowheader', { name: new RegExp(hostname) });
  return row.closest('tr') as HTMLElement;
}

describe('SoftwareAppRoutesContent', () => {
  let container: { restore: () => void };
  beforeEach(() => {
    container = mockContainerWidth(1100);
  });
  afterEach(() => container.restore());

  it('lists the hostnames as links opening in a new tab, with their certificates and routes', async () => {
    await renderInTestApp(<SoftwareAppRoutesContent {...props()} />);
    const link = screen.getByRole('link', {
      name: /checkout\.thyme-juniper\.example\.com/,
    });
    expect(link).toHaveAttribute(
      'href',
      'https://checkout.thyme-juniper.example.com/',
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveTextContent('(opens in a new tab)');

    const checkout = rowOf('checkout.thyme-juniper.example.com');
    expect(checkout).toHaveTextContent('Ready · expires in 62 days');
    expect(checkout).toHaveTextContent(
      'envoy-gateway-system/gateway-giantswarm-default-https · issued by letsencrypt-giantswarm',
    );
    expect(checkout).toHaveTextContent('checkout');
    expect(rowOf('legacy.thyme-juniper.example.com')).toHaveTextContent(
      'Not found',
    );
    expect(
      screen.getByText(/HTTPRoutes in namespace shop on thyme-juniper/),
    ).toHaveTextContent('that send traffic to a Service of checkout');
  });

  it('says a certificate close to its expiry in its row and above the table', async () => {
    await renderInTestApp(<SoftwareAppRoutesContent {...props()} />);
    expect(
      rowOf('ledger.internal.thyme-juniper.example.com'),
    ).toHaveTextContent('Expires in 5 days');
    expect(
      screen.getByText(
        'Certificate gateway-payments-internal-internal-https: expires in 5 days',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('It serves ledger.internal.thyme-juniper.example.com.'),
    ).toBeInTheDocument();
  });

  it('does not link a wildcard hostname', async () => {
    await renderInTestApp(
      <SoftwareAppRoutesContent
        {...props({
          hostnames: [{ hostname: '*.example.com', labels: { name: 'any' } }],
        })}
      />,
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('*.example.com')).toBeInTheDocument();
  });

  it('says no route sends traffic to the app', async () => {
    await renderInTestApp(
      <SoftwareAppRoutesContent {...props({ hostnames: [] })} />,
    );
    expect(
      screen.getByText(
        'No route in namespace shop on thyme-juniper sends traffic to a Service of checkout.',
      ),
    ).toBeInTheDocument();
  });

  it('lists every route of the namespace where the cluster names no backends, and says so', async () => {
    await renderInTestApp(
      <SoftwareAppRoutesContent {...props({ matching: 'namespace' })} />,
    );
    expect(
      screen.getByText(/every Gateway API HTTPRoute in namespace shop/),
    ).toHaveTextContent(
      "thyme-juniper’s metrics name no route backends, so another app's routes in shop show here too.",
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('lists every route of the namespace where the backends could not be read, with the error', async () => {
    await renderInTestApp(
      <SoftwareAppRoutesContent
        {...props({
          matching: 'namespace',
          backendsError: new Error('timed out'),
        })}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not read the backends of the routes in namespace shop on thyme-juniper',
    );
    expect(screen.getByText(/every Gateway API HTTPRoute/)).toHaveTextContent(
      'the routes’ backends could not be read',
    );
  });

  it('lists every route of the namespace where the workloads could not be read, with the error', async () => {
    await renderInTestApp(
      <SoftwareAppRoutesContent
        {...props({
          matching: 'namespace',
          workloadsErrors: [new Error('query timed out')],
          workloadsRead: false,
        })}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not read the workloads of thyme-juniper',
    );
    expect(screen.getByRole('alert')).toHaveTextContent('query timed out');
    expect(screen.getByText(/every Gateway API HTTPRoute/)).toHaveTextContent(
      'the workloads of thyme-juniper could not be read, so another app',
    );
    expect(
      screen.queryByText(/send traffic to a Service/),
    ).not.toBeInTheDocument();
  });

  it('lists every route of the namespace where the other apps could not be listed (403), with the Overview’s warning', async () => {
    await renderInTestApp(
      <SoftwareAppRoutesContent
        {...props({
          matching: 'namespace',
          releasesErrors: [new Error('HelmReleases: 403 Forbidden')],
          releasesRead: false,
        })}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not read the other apps of meadow',
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'HelmReleases: 403 Forbidden',
    );
    expect(screen.getByText(/every Gateway API HTTPRoute/)).toHaveTextContent(
      'the other apps of meadow could not be read',
    );
  });

  it('keeps the match as last read when the workloads or the other apps fail to re-read', async () => {
    await renderInTestApp(
      <SoftwareAppRoutesContent
        {...props({
          workloadsErrors: [new Error('query timed out')],
          releasesErrors: [new Error('HelmReleases: 503')],
        })}
      />,
    );
    const alerts = screen.getAllByRole('alert');
    expect(alerts[0]).toHaveTextContent(
      'Could not re-read the workloads of thyme-juniper',
    );
    expect(alerts[0]).toHaveTextContent('as last read');
    expect(alerts[1]).toHaveTextContent(
      'Could not re-read the other apps of meadow',
    );
    expect(
      screen.getByText(/that send traffic to a Service of checkout/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/every Gateway API HTTPRoute/),
    ).not.toBeInTheDocument();
    expect(rowOf('checkout.thyme-juniper.example.com')).toBeInTheDocument();
  });

  it('claims nothing either way while the backends are read', async () => {
    await renderInTestApp(
      <SoftwareAppRoutesContent
        {...props({ matching: 'pending', hostnames: [], isLoading: true })}
      />,
    );
    expect(
      screen.queryByText(/every Gateway API HTTPRoute/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/metrics name no route backends/),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/that send traffic to checkout, from meadow/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a pending table while the routes are read', async () => {
    await renderInTestApp(
      <SoftwareAppRoutesContent
        {...props({ hostnames: [], isLoading: true })}
      />,
    );
    expect(screen.queryByText(/No routes/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says the routes could not be read, with the error to copy', async () => {
    await renderInTestApp(
      <SoftwareAppRoutesContent
        {...props({
          hostnames: [],
          error: new Error('execution: query timed out'),
          hasRead: false,
        })}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(
      'Could not read the routes in namespace shop on thyme-juniper',
    );
    expect(alert).toHaveTextContent('execution: query timed out');
    expect(
      within(alert).getByRole('button', { name: 'Copy error' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('lists the hostnames when only their certificates could not be read', async () => {
    await renderInTestApp(
      <SoftwareAppRoutesContent
        {...props({
          hostnames: HOSTNAMES.map(({ cert: _, ...rest }) => rest),
          certificatesError: new Error('execution: query timed out'),
          certificatesRead: false,
        })}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not read the certificates of the routes in namespace shop on thyme-juniper',
    );
    const row = rowOf('checkout.thyme-juniper.example.com');
    expect(row).toHaveTextContent('—');
    expect(row).not.toHaveTextContent('Not found');
  });

  it('keeps the routes as last read when a re-read fails, and says so above them', async () => {
    await renderInTestApp(
      <SoftwareAppRoutesContent
        {...props({ error: new Error('execution: query timed out') })}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(
      'Could not re-read the routes in namespace shop on thyme-juniper',
    );
    expect(alert).toHaveTextContent('execution: query timed out');
    expect(
      within(alert).getByRole('button', { name: 'Copy error' }),
    ).toBeInTheDocument();
    expect(rowOf('checkout.thyme-juniper.example.com')).toHaveTextContent(
      'Ready · expires in 62 days',
    );
  });

  it('keeps an empty result as last read when a re-read fails', async () => {
    await renderInTestApp(
      <SoftwareAppRoutesContent
        {...props({
          hostnames: [],
          error: new Error('timed out'),
          matching: 'namespace',
        })}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not re-read the routes',
    );
    expect(
      screen.getByText('No routes in namespace shop on thyme-juniper.'),
    ).toBeInTheDocument();
  });

  it('keeps the certificates as last read when their re-read fails', async () => {
    await renderInTestApp(
      <SoftwareAppRoutesContent
        {...props({ certificatesError: new Error('timed out') })}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not re-read the certificates of the routes in namespace shop on thyme-juniper',
    );
    expect(rowOf('checkout.thyme-juniper.example.com')).toHaveTextContent(
      'Ready · expires in 62 days',
    );
    // The last read found no certificate for it: not a dash.
    expect(rowOf('legacy.thyme-juniper.example.com')).toHaveTextContent(
      'Not found',
    );
  });

  it('says the cluster is not known', async () => {
    await renderInTestApp(
      <SoftwareAppRoutesContent {...props({ clusterName: undefined })} />,
    );
    expect(
      screen.getByText(/The cluster this app runs on is not known/),
    ).toBeInTheDocument();
  });
});

describe('SoftwareAppRoutesContent on a phone', () => {
  let layout: { restore: () => void };
  beforeEach(() => {
    layout = mockPhoneLayout();
  });
  afterEach(() => layout.restore());

  it('stacks the hostnames with their certificate and route', async () => {
    await renderInTestApp(<SoftwareAppRoutesContent {...props()} />);
    const list = screen.getByRole('list', { name: 'Hostnames' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[1]).toHaveTextContent('Expires in 5 days');
    expect(items[1]).toHaveTextContent('route ledger-api');
    expect(
      within(items[0]).getByRole('link', {
        name: /checkout\.thyme-juniper\.example\.com/,
      }),
    ).toHaveAttribute('target', '_blank');
  });
});
