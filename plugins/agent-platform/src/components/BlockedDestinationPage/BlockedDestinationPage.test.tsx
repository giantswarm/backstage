import { screen, within } from '@testing-library/react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import {
  mockContainerWidth,
  type MockedContainerWidth,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';

import type { EgressBlocksView } from '../../hooks/useEgressBlocks';
import {
  agentsRouteRef,
  networkPoliciesRouteRef,
  sessionsRouteRef,
} from '../../routes';
import {
  FOLDED,
  NPM,
  TCP,
  view,
} from '../BlockedConnectionsPage/testDestinations';
import {
  BlockedDestinationPage,
  type BlockedDestinationParams,
} from './BlockedDestinationPage';

const mockBlocks = jest.fn<EgressBlocksView, [{ installation?: string }]>();
jest.mock('../../hooks/useEgressBlocks', () => ({
  useEgressBlocks: (options: { installation?: string }) => mockBlocks(options),
}));
const mockRemedy = jest.fn();
jest.mock('../../hooks/useEgressRemedy', () => ({
  useEgressRemedy: (options: { enabled: boolean }) => mockRemedy(options),
}));

let container: MockedContainerWidth;
beforeEach(() => {
  container = mockContainerWidth(1200);
  mockBlocks.mockReset();
  mockRemedy.mockReset();
  mockRemedy.mockReturnValue((scheme: string) =>
    scheme === 'tcp'
      ? { kind: 'tcp' }
      : { kind: 'edit', editHref: '/customize/agents/lab/team-a/coder/edit' },
  );
});
afterEach(() => container.restore());

const PARAMS: BlockedDestinationParams = {
  installation: 'lab',
  scheme: 'https',
  host: 'registry.npmjs.org',
  port: '443',
};

function renderPage(params: BlockedDestinationParams = PARAMS) {
  return renderInTestApp(<BlockedDestinationPage {...params} />, {
    mountedRoutes: {
      '/customize/netpolicies': networkPoliciesRouteRef,
      '/customize/agents': agentsRouteRef,
      '/sessions': sessionsRouteRef,
    },
  });
}

describe('BlockedDestinationPage', () => {
  it('reads only its installation, and shows each agent with what allows it', async () => {
    mockBlocks.mockReturnValue(view({ destinations: [NPM, TCP] }));
    await renderPage();

    expect(mockBlocks).toHaveBeenLastCalledWith(
      expect.objectContaining({ installation: 'lab' }),
    );
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'https://registry.npmjs.org',
      }),
    ).toBeInTheDocument();
    expect(mockRemedy).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true }),
    );
    const agents = screen.getAllByRole('grid')[0];
    expect(within(agents).getByRole('link', { name: 'coder' })).toHaveAttribute(
      'href',
      '/customize/agents/lab/team-a/coder',
    );
    expect(
      within(agents).getByText(/add https:\/\/registry\.npmjs\.org to coder/),
    ).toBeInTheDocument();
  });

  it('names your sessions and counts the others', async () => {
    mockBlocks.mockReturnValue(view({ destinations: [NPM] }));
    await renderPage();

    expect(screen.getByRole('link', { name: 'Fix the build' })).toHaveAttribute(
      'href',
      '/sessions/lab/s-1',
    );
    expect(screen.getByRole('link', { name: 'Bump deps' })).toBeInTheDocument();
    expect(
      screen.getByText(
        '1 other session in team-a was refused it 4 times. It is not yours, so it is not named.',
      ),
    ).toBeInTheDocument();
  });

  it('says that no egress setting allows raw TCP, without reading the agent', async () => {
    mockBlocks.mockReturnValue(view({ destinations: [TCP] }));
    await renderPage({
      ...PARAMS,
      scheme: 'tcp',
      host: 'db.example.internal',
      port: '5432',
    });

    expect(mockRemedy).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false }),
    );
    expect(
      screen.getByText(/Raw TCP connections are not available to agents/),
    ).toBeInTheDocument();
  });

  it('names a folded host and actor as not known', async () => {
    mockBlocks.mockReturnValue(view({ destinations: [FOLDED] }));
    await renderPage({ ...PARAMS, host: '-', port: '-' });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Unnamed host' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        '3 attempts came from sessions the gateway did not name.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
  });

  it('says nothing was blocked there in the window, with the way back', async () => {
    mockBlocks.mockReturnValue(view({ destinations: [] }));
    await renderPage();

    expect(screen.getByText('Nothing blocked here')).toBeInTheDocument();
    // The breadcrumb, and the way back in the empty state.
    for (const link of screen.getAllByRole('link', {
      name: 'Blocked outgoing connections',
    })) {
      expect(link).toHaveAttribute('href', '/customize/netpolicies/blocked');
    }
  });

  it('says an installation without metrics could not be read, not that nothing was blocked', async () => {
    mockBlocks.mockReturnValue(
      view({ installations: [], withoutMetrics: ['lab'] }),
    );
    await renderPage();
    expect(
      screen.getByText('Could not read the blocked connections on lab'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'lab has no metrics, so its blocked connections cannot be read.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Nothing blocked here')).not.toBeInTheDocument();
  });

  it('says an installation that runs no reachable agents could not be read', async () => {
    mockBlocks.mockReturnValue(view({ installations: [] }));
    await renderPage();
    expect(
      screen.getByText(
        'lab runs no agents the portal can reach, so its blocked connections cannot be read.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Nothing blocked here')).not.toBeInTheDocument();
  });

  it('says an unreachable installation could not be read', async () => {
    mockBlocks.mockReturnValue(
      view({
        installations: [],
        failures: [
          {
            installation: 'lab',
            message: 'Its agents are not reachable from this portal.',
          },
        ],
      }),
    );
    await renderPage();
    expect(
      screen.getByText('Could not read the blocked connections on lab'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Its agents are not reachable from this portal.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Nothing blocked here')).not.toBeInTheDocument();
  });
});
