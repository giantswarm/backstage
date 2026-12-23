import { renderInTestApp } from '@backstage/frontend-test-utils';
import { screen } from '@testing-library/react';
import type { MimirWorkload } from '../../hooks/useMimirWorkloads';
import { type SoftwareLinks, SoftwareLinksProvider } from '../SoftwareLinks';
import { viewOfWorkload } from '../softwareAppView';
import { CurrentSoftwareAppProvider } from '../useCurrentSoftwareApp';
import type { SoftwareAppRoutes } from '../useSoftwareAppRoutes';
import { expiryPhrase, useRoutesSummaryFact } from './useRoutesSummaryFact';
import { certificateStateOf } from '../routeCertificates';

let mockRoutes: SoftwareAppRoutes;
const mockEnabled = jest.fn();
jest.mock('../useSoftwareAppRoutes', () => ({
  useSoftwareAppRoutes: (_view: unknown, options: { enabled: boolean }) => {
    mockEnabled(options.enabled);
    return mockRoutes;
  },
}));

const DAY = 86_400_000;
const soon = (Date.now() + 5.2 * DAY) / 1000;
const later = (Date.now() + 62.2 * DAY) / 1000;

const payments: MimirWorkload = {
  installationName: 'meadow',
  kind: 'deployment',
  name: 'payments-api',
  namespace: 'payments',
  clusterName: 'thyme-juniper',
  desiredReplicas: 1,
  readyReplicas: 1,
  createdTimestamp: undefined,
  kubeLabels: {},
  rawMetrics: [],
};

const LINKS: SoftwareLinks = {
  software: '/software',
  apps: '/software/apps',
  app: address =>
    'cluster' in address
      ? `/software/apps/${address.installationName}/${address.kind}/${address.cluster}/${address.namespace}/${address.name}`
      : `/software/apps/${address.installationName}/${address.kind}/${address.namespace}/${address.name}`,
  cluster: ({ installationName, namespace, name }) =>
    `/platform/clusters/${installationName}/${namespace}/${name}`,
};

const read: SoftwareAppRoutes = {
  hostnames: [],
  matching: 'backends',
  backendsError: null,
  workloadsErrors: [],
  workloadsRead: true,
  releasesErrors: [],
  releasesRead: true,
  isLoading: false,
  error: null,
  hasRead: true,
  certificatesLoading: false,
  certificatesError: null,
  certificatesRead: true,
};

function cert(expirationSeconds: number, name = 'gateway-internal-https') {
  return {
    certName: name,
    namespace: 'payments',
    ready: 'True' as const,
    expirationSeconds,
  };
}

function Probe({ enabled }: { enabled: boolean }) {
  const fact = useRoutesSummaryFact(enabled);
  return fact ? (
    <dl>
      <dt>{fact.label}</dt>
      <dd>{fact.value}</dd>
    </dl>
  ) : (
    <p>No routes line</p>
  );
}

function render(enabled = true) {
  return renderInTestApp(
    <SoftwareLinksProvider links={LINKS}>
      <CurrentSoftwareAppProvider
        value={{
          address: {
            installationName: 'meadow',
            kind: 'deployment',
            cluster: 'thyme-juniper',
            namespace: 'payments',
            name: 'payments-api',
          },
          view: viewOfWorkload(payments),
        }}
      >
        <Probe enabled={enabled} />
      </CurrentSoftwareAppProvider>
    </SoftwareLinksProvider>,
  );
}

describe('useRoutesSummaryFact', () => {
  beforeEach(() => {
    mockRoutes = read;
    jest.clearAllMocks();
  });

  it('counts the hostnames, a link to the Routes tab, and names a certificate that expires soon', async () => {
    mockRoutes = {
      ...read,
      hostnames: [
        { hostname: 'a.example.com', labels: {}, cert: cert(soon) },
        { hostname: 'b.example.com', labels: {}, cert: cert(soon) },
        {
          hostname: 'c.example.com',
          labels: {},
          cert: cert(later, 'gateway-main-https'),
        },
      ],
    };
    await render();
    expect(screen.getByRole('link', { name: '3 hostnames' })).toHaveAttribute(
      'href',
      '/software/apps/meadow/deployment/thyme-juniper/payments/payments-api/routes',
    );
    expect(
      screen.getByText('1 certificate expires in 5 days'),
    ).toBeInTheDocument();
  });

  it('says the hostnames are the namespace’s where the routes could not be matched to the app', async () => {
    mockRoutes = {
      ...read,
      matching: 'namespace',
      hostnames: [
        { hostname: 'a.example.com', labels: {}, cert: cert(soon) },
        { hostname: 'b.example.com', labels: {}, cert: cert(later, 'x') },
      ],
    };
    await render();
    expect(screen.getByRole('definition')).toHaveTextContent(
      'In namespace payments:2 hostnames1 certificate expires in 5 days',
    );
    expect(screen.getByRole('link', { name: '2 hostnames' })).toHaveAttribute(
      'href',
      '/software/apps/meadow/deployment/thyme-juniper/payments/payments-api/routes',
    );
  });

  it('claims no namespace with backend matching', async () => {
    mockRoutes = {
      ...read,
      hostnames: [{ hostname: 'a.example.com', labels: {}, cert: cert(later) }],
    };
    await render();
    expect(screen.queryByText(/In namespace/)).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: '1 hostname' }),
    ).toBeInTheDocument();
  });

  it('shows nothing where the app has no routes', async () => {
    await render();
    expect(screen.getByText('No routes line')).toBeInTheDocument();
  });

  it('shows nothing while the routes are read', async () => {
    mockRoutes = {
      ...read,
      isLoading: true,
      hasRead: false,
      hostnames: [{ hostname: 'a.example.com', labels: {} }],
    };
    await render();
    expect(screen.getByText('No routes line')).toBeInTheDocument();
  });

  it('reads nothing where the tab is not', async () => {
    await render(false);
    expect(mockEnabled).toHaveBeenCalledWith(false);
    expect(screen.getByText('No routes line')).toBeInTheDocument();
  });

  it('says muted that the routes could not be read, with the link to the tab', async () => {
    mockRoutes = { ...read, hasRead: false, error: new Error('timed out') };
    await render();
    expect(screen.getByText(/Routes could not be read/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See Routes' })).toHaveAttribute(
      'href',
      '/software/apps/meadow/deployment/thyme-juniper/payments/payments-api/routes',
    );
    expect(screen.queryByText('timed out')).not.toBeInTheDocument();
  });
});

describe('expiryPhrase', () => {
  const now = Date.now();
  const entry = (days: number, key: string) => {
    const c = cert((now + days * DAY) / 1000, key);
    return {
      key,
      certName: key,
      namespace: 'x',
      state: certificateStateOf(c, now),
      hostnames: [],
    };
  };

  it('names expired and expiring certificates', () => {
    expect(expiryPhrase([])).toBeUndefined();
    expect(expiryPhrase([entry(-1, 'a')])).toBe('1 certificate expired');
    // Being issued (an expiry of 0) is not expired.
    const issuing = {
      ...entry(1, 'i'),
      state: certificateStateOf({ ...cert(0, 'i'), expirationSeconds: 0 }, now),
    };
    expect(expiryPhrase([issuing])).toBeUndefined();
    expect(expiryPhrase([entry(3, 'a'), entry(5, 'b')])).toBe(
      '2 certificates expire within 14 days',
    );
    expect(expiryPhrase([entry(-2, 'a'), entry(-1, 'b'), entry(3, 'c')])).toBe(
      '2 certificates expired · 1 certificate expires in 3 days',
    );
  });
});
