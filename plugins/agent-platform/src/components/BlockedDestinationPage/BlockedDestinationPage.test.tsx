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
jest.mock('../../hooks/useSessionAgentIndex', () => ({
  useSessionAgentIndex: () => new Map(),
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
    // By its display name.
    expect(
      within(agents).getByRole('link', { name: 'Code Helper' }),
    ).toHaveAttribute('href', '/customize/agents/lab/team-a/coder');
    expect(
      within(agents).getByText(
        /add https:\/\/registry\.npmjs\.org to Code Helper/,
      ),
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
        '1 other session in team-a was refused it 4 times. It isn’t yours, so it isn’t named.',
      ),
    ).toBeInTheDocument();
  });

  it.each([
    [
      1,
      2,
      '1 session in team-a was refused it 2 times. It isn’t yours, so it isn’t named.',
    ],
    [
      3,
      7,
      '3 sessions in team-a were refused it 7 times. They aren’t yours, so they aren’t named.',
    ],
  ])(
    'says in one sentence, without "other", that %i session(s) none of which is named are not named',
    async (count, attempts, sentence) => {
      mockBlocks.mockReturnValue(
        view({
          destinations: [
            {
              ...NPM,
              agents: [],
              sessions: [],
              sessionCount: count,
              otherSessions: { count, attempts, namespaces: ['team-a'] },
            },
          ],
        }),
      );
      await renderPage();

      expect(screen.getByText(sentence)).toBeInTheDocument();
      expect(screen.queryByText(/can be named here\./)).not.toBeInTheDocument();
    },
  );

  it('claims no session is not yours where your list was not read whole', async () => {
    const theirs = '0f9e8d7c-6b5a-4f3e-9d2c-1b0a9f8e7d6c';
    mockBlocks.mockReturnValue(
      view({
        destinations: [
          {
            ...NPM,
            sessions: [
              {
                id: theirs,
                notYours: false,
                agent: {
                  namespace: 'team-a',
                  name: 'coder',
                  displayName: 'Code Helper',
                },
                attempts: 4,
                lastAt: NPM.lastAt,
              },
            ],
            otherSessions: { count: 2, attempts: 5, namespaces: ['team-a'] },
            ownershipKnown: false,
          },
        ],
      }),
    );
    await renderPage();

    expect(screen.getByText(theirs)).toBeInTheDocument();
    expect(screen.queryByText('Not yours')).not.toBeInTheDocument();
    expect(screen.queryByText(/yours/)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        '2 other sessions in team-a were refused it 5 times and aren’t named.',
      ),
    ).toBeInTheDocument();
  });

  it('says "other" below the sessions it names, in the plural too', async () => {
    mockBlocks.mockReturnValue(
      view({
        destinations: [
          {
            ...NPM,
            otherSessions: { count: 3, attempts: 7, namespaces: ['team-a'] },
          },
        ],
      }),
    );
    await renderPage();

    expect(
      screen.getByText(
        '3 other sessions in team-a were refused it 7 times. They aren’t yours, so they aren’t named.',
      ),
    ).toBeInTheDocument();
  });

  it("names someone else's session of an agent you can see by its id and agent, without a link", async () => {
    const theirs = '0f9e8d7c-6b5a-4f3e-9d2c-1b0a9f8e7d6c';
    mockBlocks.mockReturnValue(
      view({
        destinations: [
          {
            ...NPM,
            sessions: [
              ...NPM.sessions,
              {
                id: theirs,
                notYours: true,
                agent: {
                  namespace: 'team-a',
                  name: 'coder',
                  displayName: 'Code Helper',
                },
                attempts: 4,
                lastAt: NPM.lastAt,
              },
            ],
            otherSessions: { count: 0, attempts: 0, namespaces: [] },
          },
        ],
      }),
    );
    await renderPage();

    const sessions = screen.getAllByRole('grid')[1];
    const row = within(sessions).getByText(theirs).closest('[role="row"]')!;
    expect(within(row as HTMLElement).queryByRole('link')).toBeNull();
    expect(
      within(row as HTMLElement).getByText('Not yours'),
    ).toBeInTheDocument();
    expect(
      within(row as HTMLElement).getByText('Code Helper'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/other session/)).not.toBeInTheDocument();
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
