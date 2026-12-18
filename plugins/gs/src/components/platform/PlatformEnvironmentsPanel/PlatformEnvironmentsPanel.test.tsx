import { screen, within } from '@testing-library/react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import type { PlatformEnvironment } from '../hooks/usePlatformEnvironments';
import { type PlatformLinks, PlatformLinksProvider } from '../PlatformLinks';
import { PlatformEnvironmentsPanel } from './PlatformEnvironmentsPanel';

let mockEnvironments: PlatformEnvironment[];
let mockLoading: boolean;
jest.mock('../hooks/usePlatformEnvironments', () => ({
  usePlatformEnvironments: () => ({
    environments: mockEnvironments,
    isLoading: mockLoading,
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

const MEADOW: PlatformEnvironment = {
  name: 'meadow',
  providers: ['AWS'],
  region: 'eu-central-1',
  baseDomain: 'example.com',
  grafanaUrl: 'https://grafana.meadow.example.com',
  kubernetes: { state: 'known', version: 'v1.33.0' },
  agentPlatform: { state: 'available' },
};

const TARRAGON: PlatformEnvironment = {
  name: 'tarragon',
  providers: ['vSphere'],
  kubernetes: {
    state: 'failed',
    reason: 'Timed out',
    detail: 'The API server of tarragon did not answer within 10 seconds.',
  },
  agentPlatform: {
    state: 'unknown',
    reason: 'Not reachable from this portal',
    detail: 'tarragon did not answer',
  },
};

function render() {
  return renderInTestApp(
    <PlatformLinksProvider links={LINKS}>
      <PlatformEnvironmentsPanel />
    </PlatformLinksProvider>,
  );
}

describe('PlatformEnvironmentsPanel', () => {
  beforeEach(() => {
    mockEnvironments = [MEADOW, TARRAGON];
    mockLoading = false;
  });

  it('lists each environment as a link to its page, with what is known of it', async () => {
    await render();
    const items = within(
      screen.getByRole('list', { name: 'Environments' }),
    ).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(screen.getByRole('link', { name: /meadow/ })).toHaveAttribute(
      'href',
      '/platform/environments/meadow',
    );
    expect(items[0]).toHaveTextContent(
      'AWS · eu-central-1 · Kubernetes 1.33.0 · Agent Platform available',
    );
  });

  it('lists an environment it cannot reach, saying why, the error on hover', async () => {
    await render();
    const item = screen.getAllByRole('listitem')[1];
    expect(item).toHaveTextContent(
      "vSphere · Kubernetes version: Timed out · Agent Platform: couldn't check (Not reachable from this portal)",
    );
    expect(
      within(item).getByText('Kubernetes version: Timed out'),
    ).toHaveAttribute(
      'title',
      'The API server of tarragon did not answer within 10 seconds.',
    );
  });

  it('says so when the portal knows no environment', async () => {
    mockEnvironments = [];
    await render();
    expect(screen.getByText('No environments')).toBeInTheDocument();
  });

  it('shows placeholders while the configuration is read', async () => {
    mockLoading = true;
    await render();
    expect(screen.getByLabelText('Loading')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});
