import { screen } from '@testing-library/react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import type { PlatformEnvironment } from '../hooks/usePlatformEnvironments';
import { type PlatformLinks, PlatformLinksProvider } from '../PlatformLinks';
import { PlatformEnvironmentPage } from './PlatformEnvironmentPage';

let mockEnvironments: PlatformEnvironment[];
jest.mock('../hooks/usePlatformEnvironments', () => ({
  usePlatformEnvironments: () => ({
    environments: mockEnvironments,
    isLoading: false,
  }),
}));

const LINKS: PlatformLinks = {
  platform: '/platform',
  clusters: '/platform/clusters',
  cluster: ({ installationName, namespace, name }) =>
    `/platform/clusters/${installationName}/${namespace}/${name}`,
  environments: '/platform/environments',
  environment: name => `/platform/environments/${name}`,
};

function render(name: string) {
  return renderInTestApp(
    <PlatformLinksProvider links={LINKS}>
      <PlatformEnvironmentPage name={name} />
    </PlatformLinksProvider>,
  );
}

/** The value next to a label in the page's definition list. */
function valueOf(label: string): HTMLElement {
  const term = screen.getByText(label, { selector: 'dt *' }).closest('dt')!;
  return term.nextElementSibling as HTMLElement;
}

describe('PlatformEnvironmentPage', () => {
  beforeEach(() => {
    mockEnvironments = [
      {
        name: 'meadow',
        providers: ['AWS'],
        region: 'eu-central-1',
        baseDomain: 'example.com',
        grafanaUrl: 'https://grafana.meadow.example.com',
        kubernetes: { state: 'known', version: 'v1.33.0' },
        agentPlatform: { state: 'available' },
      },
      {
        name: 'fennel',
        providers: [],
        kubernetes: {
          state: 'failed',
          reason: 'Access forbidden',
          detail: 'forbidden: User cannot get path /version',
        },
        agentPlatform: { state: 'notAvailable' },
      },
    ];
  });

  it('shows what the portal knows of the environment and its live reads', async () => {
    await render('meadow');
    expect(
      screen.getByRole('heading', { level: 1, name: 'meadow' }),
    ).toBeInTheDocument();
    expect(valueOf('Provider')).toHaveTextContent('AWS');
    expect(valueOf('Region')).toHaveTextContent('eu-central-1');
    expect(valueOf('Base domain')).toHaveTextContent('example.com');
    expect(valueOf('Kubernetes version')).toHaveTextContent('1.33.0');
    expect(valueOf('Agent Platform')).toHaveTextContent('Available');
  });

  it('links to its Grafana and to its clusters', async () => {
    await render('meadow');
    expect(
      screen.getByRole('link', { name: /grafana\.meadow\.example\.com/ }),
    ).toHaveAttribute('href', 'https://grafana.meadow.example.com');
    expect(
      screen.getByRole('link', { name: 'Clusters in meadow' }),
    ).toHaveAttribute('href', '/platform/clusters?environment=meadow');
  });

  it('says why a read failed, and what is not configured', async () => {
    await render('fennel');
    expect(valueOf('Kubernetes version')).toHaveTextContent('Access forbidden');
    expect(valueOf('Agent Platform')).toHaveTextContent('Not available');
    expect(valueOf('Region')).toHaveTextContent('—');
    expect(
      screen.queryByRole('link', { name: /grafana/ }),
    ).not.toBeInTheDocument();
  });

  it('leaves out the release and every staff-only field', async () => {
    await render('meadow');
    for (const label of ['Release', 'Pipeline', 'Customer']) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
  });

  it('says when the portal knows no such environment, with a way back', async () => {
    await render('basil');
    expect(screen.getByText('Environment not found')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Back to environments' }),
    ).toHaveAttribute('href', '/platform/environments');
  });
});
