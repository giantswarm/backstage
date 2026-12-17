import type { ReactNode } from 'react';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { StorageApi, storageApiRef } from '@backstage/core-plugin-api';
import { ConfigReader } from '@backstage/config';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { KagentSession } from '@giantswarm/backstage-plugin-agent-platform-common';
import {
  __resetSignedInConfigForTests,
  setSignedInConfig,
} from '@giantswarm/backstage-plugin-gs-react';
import { TOUCH_QUERY } from '@giantswarm/backstage-plugin-ui-react';
import { declaredStyle } from '@giantswarm/backstage-plugin-ui-react/testUtils';
import { Agent } from '@giantswarm/backstage-plugin-kubernetes-react';
import { kagentApiRef } from '../../apis';
import { KagentApi } from '../../apis/types';
import { sessionsRouteRef } from '../../routes';
import { PortalSessionEndedError } from '@giantswarm/backstage-plugin-muster-react';
import { RecentSessions } from './RecentSessions';
import { AgentPlatformShellProviders } from '../AgentPlatformProviders';
import { useNotifiableSessions } from '../../hooks/useNotifiableSessions';
import type { PublicAgentSummary } from '../../lib/publicNamespaces';
import {
  lastActiveAt,
  MAX_RAIL_PINS,
  pickRecentSessions,
  railSessionGroup,
} from './helpers';
import type { SessionRow } from '../SessionsDataProvider';

let mockSessionEnd: 'signed-in-elsewhere' | undefined;
const mockInventoryRouting = jest.fn();

jest.mock('@giantswarm/backstage-plugin-gs-react', () => {
  const actual = jest.requireActual('@giantswarm/backstage-plugin-gs-react');
  return {
    ...actual,
    useMainSessionEnd: () => mockSessionEnd,
    applyInstallationScope: (installations: string[]) => installations,
    useInstallations: () => ({
      installations: [{ name: 'gazelle' }],
      isLoading: false,
    }),
    useInstallationInventory() {
      mockInventoryRouting(actual.useHomeRouting());
      return {
        entries: [],
        isLoading: false,
        isProbing: false,
        installationsWith: (component: string) =>
          component === 'kagent' ? ['gazelle'] : [],
        refresh: () => {},
      };
    },
    useInstallationScope: () => ({
      scope: 'all',
      setScope: () => {},
      installations: [],
      isSingleInstallation: false,
      isLoading: false,
    }),
  };
});

let mockQueryClient: QueryClient;

jest.mock('../QueryClientProvider', () => ({
  QueryClientProvider: ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={mockQueryClient}>
      {children}
    </QueryClientProvider>
  ),
}));

const mockUseResources = jest.fn();
jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-kubernetes-react'),
  useResources: (...args: unknown[]) => mockUseResources(...args),
}));

jest.mock('../../hooks/useNamespacedResources', () => ({
  ...jest.requireActual('../../hooks/useNamespacedResources'),
  useNamespacedFallback: (base: unknown) => base,
}));

const mockOrganizationDirectoryRead = jest.fn();
let mockPublicAgents: PublicAgentSummary[] = [];
jest.mock('../OrganizationDirectoryProvider', () => {
  const actual = jest.requireActual('../OrganizationDirectoryProvider');
  return {
    ...actual,
    OrganizationDirectoryProvider: ({ children }: { children: ReactNode }) => {
      mockOrganizationDirectoryRead();
      return children;
    },
    useOrganizationDirectory: () => ({
      ...actual.useOrganizationDirectory(),
      publicAgentsOf: (installation: string) =>
        installation === 'gazelle' ? mockPublicAgents : [],
    }),
  };
});

jest.mock('../../hooks/useAgentAvatarUrl', () => ({
  useAgentAvatarUrl: () => (installation: string, name: string) =>
    name ? `/avatars/${installation}/${name}` : undefined,
}));

function agentsAnswer(agents: Agent[]) {
  return {
    resources: agents,
    clustersData: [{ cluster: 'gazelle', data: [] }],
    errors: [],
    isLoading: false,
  };
}

jest.mock('../../hooks/useKagentCapabilities', () => ({
  useKagentCapabilitiesMap: () => () => ({}),
}));

const mockWorkspaceNameOf = (row: { workspace?: unknown }) =>
  row.workspace
    ? { status: 'named', workspace: { name: 'ws-docs' } }
    : undefined;
jest.mock('../../hooks/useWorkspaceNames', () => ({
  ...jest.requireActual('../../hooks/useWorkspaceNames'),
  useWorkspaceNames: () => mockWorkspaceNameOf,
}));

const listSessions = jest.fn();
const listSessionStates = jest.fn();
const listInstallations = jest
  .fn()
  .mockResolvedValue([{ name: 'gazelle', reachable: true }]);

const kagentApi = {
  listSessions,
  listSessionStates,
  listInstallations,
  getIdentity: jest.fn(),
} as unknown as KagentApi;

function session(id: string, createdAt: string, title: string): KagentSession {
  return {
    id: `gazelle/${id}`,
    sessionId: id,
    installation: 'gazelle',
    title,
    agentId: 'agent_platform__NS__pr_reviewer',
    createdAt,
    updatedAt: createdAt,
  } as KagentSession;
}

function renderRecent(
  options: {
    mounted?: boolean;
    path?: string;
    shellRail?: boolean;
    limit?: number;
    storage?: StorageApi;
  } = {},
) {
  const {
    mounted = true,
    path = '/',
    shellRail,
    limit = 2,
    storage = mockApis.storage(),
  } = options;
  return renderInTestApp(
    <RecentSessions limit={limit} shellRail={shellRail} />,
    {
      apis: [
        [kagentApiRef, kagentApi],
        [storageApiRef, storage],
      ],
      initialRouteEntries: [path],
      ...(mounted && {
        mountedRoutes: { '/sessions': sessionsRouteRef },
      }),
    },
  );
}

/** A storage bucket pre-seeded with pinned sessions. */
async function storageWithPins(sessionIds: string[]) {
  const storage = mockApis.storage();
  await storage.forBucket('agent-platform').set(
    'pinnedSessions',
    sessionIds.map(sessionId => ({ installation: 'gazelle', sessionId })),
  );
  return storage;
}

beforeEach(() => {
  mockQueryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  listSessions.mockReset();
  listSessionStates.mockReset();
  listInstallations.mockClear();
  mockInventoryRouting.mockClear();
  mockOrganizationDirectoryRead.mockClear();
  mockPublicAgents = [];
  mockUseResources.mockReset();
  mockUseResources.mockReturnValue(agentsAnswer([]));
  listSessions.mockResolvedValue([
    session('old', '2026-07-20T10:00:00Z', 'Oldest'),
    session('new', '2026-07-23T10:00:00Z', 'Newest'),
    session('mid', '2026-07-22T10:00:00Z', 'Middle'),
  ]);
  listSessionStates.mockResolvedValue({
    evaluatedAt: 0,
    states: [
      { sessionId: 'mid', state: 'input-required' },
      { sessionId: 'new', state: 'working' },
    ],
    unreadable: [],
    skipped: 0,
  });
});

describe('RecentSessions', () => {
  it('inherits Home routing when the rail mounts its own session providers', async () => {
    const homeRouting = { gazelle: { kagent: true, muster: true } };
    setSignedInConfig(new ConfigReader({ homeRouting }));
    try {
      await renderInTestApp(
        <AgentPlatformShellProviders home>
          <RecentSessions shellRail />
        </AgentPlatformShellProviders>,
        {
          apis: [
            [kagentApiRef, kagentApi],
            [storageApiRef, mockApis.storage()],
          ],
          mountedRoutes: { '/sessions': sessionsRouteRef },
        },
      );
      await screen.findByText('Newest');
      expect(mockInventoryRouting).toHaveBeenCalledWith(homeRouting);
      expect(mockInventoryRouting).not.toHaveBeenCalledWith(undefined);
    } finally {
      __resetSignedInConfigForTests();
    }
  });

  it('lists the most recently started sessions, newest first, linked to their detail page', async () => {
    await renderRecent();

    const list = await screen.findByRole('list', { name: 'Recent' });
    const links = await within(list).findAllByRole('link');
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      '/sessions/gazelle/new',
      '/sessions/gazelle/mid',
    ]);
    expect(within(list).queryByText('Oldest')).not.toBeInTheDocument();
  });

  it('names the workspace a session works in beside its agent', async () => {
    listSessions.mockResolvedValue([
      {
        ...session('new', '2026-07-23T10:00:00Z', 'Newest'),
        workspace: { volumeHandle: 'fs-1::docs', fetched: [], providers: [] },
      },
      session('mid', '2026-07-22T10:00:00Z', 'Middle'),
    ]);
    await renderRecent();

    const list = await screen.findByRole('list', { name: 'Recent' });
    const [newest, middle] = await within(list).findAllByRole('link');
    expect(newest).toHaveTextContent(/ · ws-docs$/);
    expect(middle).not.toHaveTextContent('ws-docs');
  });

  it('names each session after its agent, read from the Agent list alone', async () => {
    mockPublicAgents = [
      {
        name: 'pr-reviewer',
        namespace: 'agent-platform',
        organization: 'shared',
        displayName: 'Summary name',
        ready: true,
      },
    ];
    mockUseResources.mockReturnValue(
      agentsAnswer([
        new Agent(
          {
            apiVersion: 'api.kagent.dev/v1alpha3',
            kind: 'Agent',
            metadata: {
              name: 'pr-reviewer',
              namespace: 'agent-platform',
              annotations: { 'ui.giantswarm.io/display-name': 'PR Reviewer' },
            },
          },
          'gazelle',
        ),
      ]),
    );
    listSessions.mockResolvedValue([
      {
        ...session('new', '2026-07-23T10:00:00Z', 'Newest'),
        workspace: { volumeHandle: 'fs-1::docs', fetched: [], providers: [] },
      },
    ]);
    await renderRecent();

    const list = await screen.findByRole('list', { name: 'Recent' });
    const [newest] = await within(list).findAllByRole('link');
    expect(newest).toHaveTextContent('Newest');
    expect(newest).toHaveTextContent('PR Reviewer · ws-docs');

    const readKinds = mockUseResources.mock.calls.map(
      ([, Resource]) => (Resource as { kind?: string }).kind,
    );
    expect(new Set(readKinds)).toEqual(new Set([Agent.kind]));
    expect(mockOrganizationDirectoryRead).toHaveBeenCalled();
  });

  it('keeps the display name of a public agent absent from the Agent lists', async () => {
    mockPublicAgents = [
      {
        name: 'pr-reviewer',
        namespace: 'agent-platform',
        organization: 'shared',
        displayName: 'Public PR Reviewer',
        ready: true,
      },
    ];
    listSessions.mockResolvedValue([
      session('new', '2026-07-23T10:00:00Z', 'Newest'),
    ]);
    await renderRecent();

    const list = await screen.findByRole('list', { name: 'Recent' });
    const [newest] = await within(list).findAllByRole('link');
    expect(newest).toHaveTextContent('Public PR Reviewer');
  });

  it('keeps the public agent identity used by notification avatars', async () => {
    mockPublicAgents = [
      {
        name: 'pr-reviewer',
        namespace: 'agent-platform',
        organization: 'shared',
        displayName: 'Public PR Reviewer',
        ready: true,
      },
    ];
    listSessions.mockResolvedValue([
      session('new', '2026-07-23T10:00:00Z', 'Newest'),
    ]);
    function NotificationMetadata() {
      const { sessions } = useNotifiableSessions();
      return <output>{JSON.stringify(sessions.get('gazelle/new'))}</output>;
    }
    await renderInTestApp(
      <AgentPlatformShellProviders>
        <NotificationMetadata />
      </AgentPlatformShellProviders>,
      { apis: [[kagentApiRef, kagentApi]] },
    );

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        '"avatarUrl":"/avatars/gazelle/pr-reviewer"',
      ),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      '"agentName":"Public PR Reviewer"',
    );
  });

  it('names a session whose agent the Agent list does not hold by its agent id', async () => {
    listSessions.mockResolvedValue([
      session('new', '2026-07-23T10:00:00Z', 'Newest'),
    ]);
    await renderRecent();

    const list = await screen.findByRole('list', { name: 'Recent' });
    const [newest] = await within(list).findAllByRole('link');
    expect(newest).toHaveTextContent('agent-platform/pr-reviewer');
  });

  it('labels the list without a heading of its own', async () => {
    await renderRecent();

    expect(await screen.findByRole('list', { name: 'Recent' })).toBeVisible();
    expect(
      screen.queryByRole('heading', { name: 'Recent' }),
    ).not.toBeInTheDocument();
  });

  it('marks the sessions waiting for input with a dot that says so on hover', async () => {
    await renderRecent();

    const middle = (await screen.findByText('Middle')).closest('a');
    expect(middle).not.toBeNull();
    const dot = await within(middle as HTMLElement).findByRole('img', {
      name: 'Needs your input',
    });
    // The dot carries no visible text, so the tooltip is how a pointer learns
    // what it means; the accessible name above is how a screen reader does.
    expect(dot).toHaveAttribute('title', 'Needs your input');
    // The pill it replaces is gone.
    expect(screen.queryByText('Needs you')).not.toBeInTheDocument();
    const newest = screen.getByText('Newest').closest('a') as HTMLElement;
    expect(
      within(newest).queryByRole('img', { name: 'Needs your input' }),
    ).not.toBeInTheDocument();
  });

  it('marks the session open at the current location', async () => {
    await renderRecent({ path: '/sessions/gazelle/mid' });

    const middle = (await screen.findByText('Middle')).closest('a');
    expect(middle).toHaveAttribute('aria-current', 'page');
    const newest = screen.getByText('Newest').closest('a');
    expect(newest).not.toHaveAttribute('aria-current');
  });

  it('has no All sessions link and no working dot outside the shell rail', async () => {
    await renderRecent();

    await screen.findByText('Middle');
    expect(
      screen.queryByRole('link', { name: 'All sessions' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('img', { name: 'Working' }),
    ).not.toBeInTheDocument();
  });

  describe('in the shell rail', () => {
    it('at 3 sessions lists them all, closed by a plain All sessions link (T91)', async () => {
      await renderRecent({ shellRail: true, limit: 8 });

      await screen.findByText('Oldest');
      expect(screen.getByText('Middle')).toBeInTheDocument();
      expect(screen.getByText('Newest')).toBeInTheDocument();
      // No cutoff, so no count: the link is only the way to the full list.
      expect(screen.queryByText(/ more$/)).not.toBeInTheDocument();
      const link = screen.getByRole('link', { name: 'All sessions' });
      expect(link).toHaveAttribute('href', '/sessions');
      expect(link).not.toHaveAttribute('aria-current');
      // After the last session, not on a heading.
      const sessionLinks = screen
        .getAllByRole('link')
        .filter(element =>
          element.getAttribute('href')?.startsWith('/sessions/'),
        );
      expect(
        sessionLinks.every(
          element =>
            element.compareDocumentPosition(link) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ),
      ).toBe(true);
    });

    it('at 300 sessions lists the cutoff and says how many more All sessions has (T91)', async () => {
      const base = Date.parse('2026-07-01T00:00:00Z');
      listSessions.mockResolvedValue(
        Array.from({ length: 300 }, (_, index) =>
          session(
            `s${index}`,
            new Date(base + index * 60_000).toISOString(),
            `Session ${index}`,
          ),
        ),
      );
      listSessionStates.mockResolvedValue({
        evaluatedAt: 0,
        states: [],
        unreadable: [],
        skipped: 0,
      });

      await renderRecent({ shellRail: true, limit: 8 });

      await screen.findByText('Session 299');
      // Bounded: the cutoff's rows and the link, nothing else.
      const rows = screen
        .getAllByRole('listitem')
        .map(item => within(item).getByRole('link').textContent);
      expect(rows).toHaveLength(8);
      expect(rows[0]).toContain('Session 299');
      expect(rows[7]).toContain('Session 292');
      expect(
        screen.getByRole('link', { name: 'All sessions' }),
      ).toHaveAttribute('href', '/sessions');
      expect(screen.getByText('292 more')).toBeInTheDocument();
    });

    /**
     * Renders the rail at a pinned local clock, with one session whose
     * newest turn finished `secondsAgo` before it: the rows' times and the
     * day boundaries they are grouped by come from the same clock.
     */
    async function renderContinuedSession(now: Date, secondsAgo: number) {
      jest.useFakeTimers({ now, advanceTimers: true });
      const daysAgo = (days: number) =>
        new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
      listSessions.mockResolvedValue([
        session('started', daysAgo(1), 'Started yesterday'),
        session('continued', daysAgo(5), 'Continued'),
        session('idle', daysAgo(3), 'Untouched'),
      ]);
      listSessionStates.mockResolvedValue({
        evaluatedAt: 0,
        states: [
          {
            sessionId: 'continued',
            state: 'completed',
            changedAt: now.getTime() - secondsAgo * 1000,
          },
        ],
        unreadable: [],
        skipped: 0,
      });

      await renderRecent({ shellRail: true, limit: 2 });
    }

    afterEach(() => {
      jest.useRealTimers();
    });

    it('orders by last activity: a session continued today leads, under Today (T91)', async () => {
      // Its newest turn finished a minute ago, at midday.
      await renderContinuedSession(new Date(2026, 9, 9, 12, 0), 60);

      const today = await screen.findByRole('list', { name: 'Today' });
      expect(await within(today).findByText('Continued')).toBeInTheDocument();
      const week = screen.getByRole('list', { name: 'Previous 7 days' });
      expect(within(week).getByText('Started yesterday')).toBeInTheDocument();
      // Past the cutoff of two.
      expect(screen.queryByText('Untouched')).not.toBeInTheDocument();
      expect(screen.getByText('1 more')).toBeInTheDocument();
    });

    it('just after midnight, groups a turn that finished before it under Previous 7 days', async () => {
      // At 00:00:30, a minute ago was yesterday.
      await renderContinuedSession(new Date(2026, 9, 9, 0, 0, 30), 60);

      const week = await screen.findByRole('list', { name: 'Previous 7 days' });
      expect(await within(week).findByText('Continued')).toBeInTheDocument();
      expect(within(week).getByText('Started yesterday')).toBeInTheDocument();
      expect(
        screen.queryByRole('list', { name: 'Today' }),
      ).not.toBeInTheDocument();
    });

    it('keeps a waiting session in view above the recent ones, however old (T100 H5)', async () => {
      const base = Date.parse('2026-07-01T00:00:00Z');
      listSessions.mockResolvedValue(
        Array.from({ length: 300 }, (_, index) =>
          session(
            `s${index}`,
            new Date(base + index * 60_000).toISOString(),
            `Session ${index}`,
          ),
        ),
      );
      listSessionStates.mockResolvedValue({
        evaluatedAt: 0,
        // The oldest session asked a question and has waited ever since.
        states: [{ sessionId: 's0', state: 'input-required' }],
        unreadable: [],
        skipped: 0,
      });

      await renderRecent({ shellRail: true, limit: 8 });

      const waiting = await screen.findByRole('list', {
        name: 'Waiting for you',
      });
      expect(within(waiting).getByText('Session 0')).toBeInTheDocument();
      // Above the recency groups, and inside the same bound of eight.
      const lists = screen.getAllByRole('list');
      expect(lists[0]).toBe(waiting);
      expect(screen.getAllByRole('listitem')).toHaveLength(8);
      expect(screen.getByText('Session 299')).toBeInTheDocument();
      expect(screen.queryByText('Session 292')).not.toBeInTheDocument();
      expect(screen.getByText('292 more')).toBeInTheDocument();
      // The count beside All sessions opens the list narrowed to them.
      expect(
        screen.getByRole('link', { name: '1 waiting for you' }),
      ).toHaveAttribute('href', '/sessions?state=waiting');
      expect(screen.getByText('1 waiting')).toBeInTheDocument();
    });

    it('past the cap, lists the most recent waiting sessions and counts them all (T100 H5)', async () => {
      listSessionStates.mockResolvedValue({
        evaluatedAt: 0,
        states: [
          { sessionId: 'old', state: 'input-required' },
          { sessionId: 'mid', state: 'input-required' },
          { sessionId: 'new', state: 'auth-required' },
        ],
        unreadable: [],
        skipped: 0,
      });

      await renderRecent({ shellRail: true, limit: 2 });

      const waiting = await screen.findByRole('list', {
        name: 'Waiting for you',
      });
      await waitFor(() =>
        expect(
          within(waiting)
            .getAllByRole('listitem')
            .map(item => item.textContent),
        ).toEqual([
          expect.stringContaining('Newest'),
          expect.stringContaining('Middle'),
        ]),
      );
      expect(screen.queryByText('Oldest')).not.toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: '3 waiting for you' }),
      ).toBeInTheDocument();
      expect(screen.getByText('1 more')).toBeInTheDocument();
    });

    it('shows no waiting count while nothing waits', async () => {
      listSessionStates.mockResolvedValue({
        evaluatedAt: 0,
        states: [],
        unreadable: [],
        skipped: 0,
      });

      await renderRecent({ shellRail: true, limit: 8 });

      await screen.findByText('Oldest');
      expect(
        screen.queryByRole('list', { name: 'Waiting for you' }),
      ).not.toBeInTheDocument();
      expect(screen.queryByText(/ waiting$/)).not.toBeInTheDocument();
    });

    it('marks All sessions current on the sessions list', async () => {
      await renderRecent({
        shellRail: true,
        limit: 8,
        path: '/sessions',
      });

      expect(
        await screen.findByRole('link', { name: 'All sessions' }),
      ).toHaveAttribute('aria-current', 'page');
    });

    it('highlights the current session across its whole row, pin included', async () => {
      await renderRecent({
        shellRail: true,
        limit: 8,
        path: '/sessions/gazelle/mid',
      });

      // Middle waits for input: its row settles under "Waiting for you".
      const waiting = await screen.findByRole('list', {
        name: 'Waiting for you',
      });
      const link = within(waiting).getByRole('link', { name: /Middle/ });
      const row = link.closest('li') as HTMLElement;
      // The row carries the highlight, so it spans the rail's width rather
      // than stopping short of the pin beside the link. Declared, not computed
      // values: jsdom computes a `var()` to the property's initial value.
      expect(declaredStyle(row, 'background')).toBe('var(--bui-bg-neutral-3)');
      expect(declaredStyle(link, 'background')).toBe('');
      expect(
        within(row).getByRole('button', { name: 'Pin “Middle”' }),
      ).toBeInTheDocument();
      const other = screen.getByText('Newest').closest('li') as HTMLElement;
      expect(declaredStyle(other, 'background')).toBe('');
      // The dot sits above the row's stretched hit area, so its tooltip is
      // reached by hovering it.
      const dot = within(link).getByRole('img', { name: 'Needs your input' });
      expect(window.getComputedStyle(dot.parentElement!).zIndex).toBe('1');
    });

    it('puts a dot before the sessions whose agent is working', async () => {
      await renderRecent({ shellRail: true });

      const newest = (await screen.findByText('Newest')).closest(
        'a',
      ) as HTMLElement;
      const workingDot = await within(newest).findByRole('img', {
        name: 'Working',
      });
      expect(workingDot).toHaveAttribute('title', 'Working');
      const middle = screen.getByText('Middle').closest('a') as HTMLElement;
      expect(
        within(middle).queryByRole('img', { name: 'Working' }),
      ).not.toBeInTheDocument();
      expect(
        within(middle).getByRole('img', { name: 'Needs your input' }),
      ).toBeInTheDocument();
    });

    it('groups the sessions under the prototype’s time headings', async () => {
      const now = Date.now();
      const daysAgo = (days: number) =>
        new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
      listSessions.mockResolvedValue([
        session('t', new Date(now).toISOString(), 'Fresh'),
        session('w', daysAgo(3), 'This week'),
        session('e', daysAgo(20), 'Long ago'),
      ]);

      await renderRecent({ shellRail: true, limit: 8 });

      const today = await screen.findByRole('list', { name: 'Today' });
      expect(within(today).getByText('Fresh')).toBeInTheDocument();
      const week = screen.getByRole('list', { name: 'Previous 7 days' });
      expect(within(week).getByText('This week')).toBeInTheDocument();
      const earlier = screen.getByRole('list', { name: 'Earlier' });
      expect(within(earlier).getByText('Long ago')).toBeInTheDocument();
    });

    it('leads with the pinned sessions, without repeating them below', async () => {
      await renderRecent({
        shellRail: true,
        limit: 8,
        storage: await storageWithPins(['old']),
      });

      const pinned = await screen.findByRole('list', { name: 'Pinned' });
      expect(within(pinned).getByText('Oldest')).toBeInTheDocument();
      // Only once: the pinned session does not repeat in the time groups.
      expect(screen.getAllByText('Oldest')).toHaveLength(1);
      expect(screen.getByText('Newest')).toBeInTheDocument();
    });

    it('lists the latest pins up to the cap and links the rest (T39)', async () => {
      const many = Array.from({ length: MAX_RAIL_PINS + 3 }, (_, index) =>
        session(`p${index}`, '2026-07-21T10:00:00Z', `Pinned ${index}`),
      );
      listSessions.mockResolvedValue(many);

      await renderRecent({
        shellRail: true,
        storage: await storageWithPins(many.map(row => row.sessionId)),
      });

      const pinned = await screen.findByRole('list', { name: 'Pinned' });
      expect(within(pinned).getAllByRole('listitem')).toHaveLength(
        MAX_RAIL_PINS,
      );
      // The newest pins stay; the three pinned first are a click away.
      expect(within(pinned).queryByText('Pinned 0')).not.toBeInTheDocument();
      expect(
        within(pinned).getByText(`Pinned ${MAX_RAIL_PINS + 2}`),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: '3 more pinned' }),
      ).toHaveAttribute('href', '/sessions?state=pinned');
    });

    it('has no overflow link while the pins fit', async () => {
      await renderRecent({
        shellRail: true,
        storage: await storageWithPins(['old']),
      });

      await screen.findByRole('list', { name: 'Pinned' });
      expect(
        screen.queryByRole('link', { name: /more pinned$/ }),
      ).not.toBeInTheDocument();
    });

    it('shows the pinned sessions’ status like any other row', async () => {
      listSessionStates.mockResolvedValue({
        evaluatedAt: 0,
        states: [{ sessionId: 'old', state: 'input-required' }],
        unreadable: [],
        skipped: 0,
      });

      await renderRecent({
        shellRail: true,
        storage: await storageWithPins(['old']),
      });

      const pinned = await screen.findByRole('list', { name: 'Pinned' });
      const row = (await within(pinned).findByText('Oldest')).closest(
        'a',
      ) as HTMLElement;
      expect(
        await within(row).findByRole('img', { name: 'Needs your input' }),
      ).toBeInTheDocument();
    });

    it('pins and unpins a session from its row', async () => {
      const user = userEvent.setup();
      const storage = mockApis.storage();
      await renderRecent({ shellRail: true, storage });

      await screen.findByText('Newest');
      await user.click(screen.getByRole('button', { name: 'Pin “Newest”' }));

      await waitFor(() =>
        expect(
          storage.forBucket('agent-platform').snapshot('pinnedSessions').value,
        ).toEqual([{ installation: 'gazelle', sessionId: 'new' }]),
      );
      const pinned = await screen.findByRole('list', { name: 'Pinned' });
      expect(within(pinned).getByText('Newest')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Unpin “Newest”' }));
      await waitFor(() =>
        expect(
          screen.queryByRole('list', { name: 'Pinned' }),
        ).not.toBeInTheDocument(),
      );
    });

    // T22 P10: the pin shows on hover, and a touch screen has none — a
    // tablet's rail must still be able to pin. jsdom applies no media rule to
    // computed styles, so this reads the rule the row's pin slot carries.
    it('keeps every row’s pin visible on a touch screen', async () => {
      await renderRecent({ shellRail: true });

      await screen.findByText('Newest');
      const slot = screen.getByRole('button', { name: 'Pin “Newest”' })
        .parentElement as HTMLElement;
      expect(window.getComputedStyle(slot).opacity).toBe('0');

      const touchRules = Array.from(document.styleSheets)
        .flatMap(sheet => Array.from(sheet.cssRules))
        .filter(
          (rule): rule is CSSMediaRule =>
            rule instanceof CSSMediaRule && rule.conditionText === TOUCH_QUERY,
        )
        .flatMap(rule => Array.from(rule.cssRules) as CSSStyleRule[]);
      const slotClasses = Array.from(slot.classList).map(name => `.${name}`);
      expect(
        touchRules.some(
          rule =>
            slotClasses.includes(rule.selectorText) &&
            rule.style.opacity === '1',
        ),
      ).toBe(true);
    });
  });

  it('offers no pin affordance outside the shell rail', async () => {
    await renderRecent();

    await screen.findByText('Newest');
    expect(
      screen.queryByRole('button', { name: /Pin/ }),
    ).not.toBeInTheDocument();
  });

  it('says so when there is no session', async () => {
    listSessions.mockResolvedValue([]);

    await renderRecent();

    expect(await screen.findByText('No sessions yet')).toBeInTheDocument();
  });

  it.each([
    ['the home list', false],
    ['the shell rail', true],
  ])(
    'says the portal session ended in %s when the portal refuses the session token, not "No sessions yet"',
    async (_where, shellRail) => {
      listSessions.mockRejectedValue(new PortalSessionEndedError());

      await renderRecent({ shellRail });

      expect(
        await screen.findByText('Your portal session ended'),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Sign in again' }),
      ).toBeInTheDocument();
      expect(screen.queryByText('No sessions yet')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Try again' }),
      ).not.toBeInTheDocument();
    },
  );

  it.each([
    ['the home list', false],
    ['the shell rail', true],
  ])(
    'asks for a sign-in in %s, not claiming no sessions, once the portal session ended',
    async (_where, shellRail) => {
      mockSessionEnd = 'signed-in-elsewhere';
      listSessions.mockResolvedValue([]);
      try {
        await renderRecent({ shellRail });

        expect(
          await screen.findByText('Sign in again to see your sessions.'),
        ).toBeInTheDocument();
        expect(screen.queryByText('No sessions yet')).not.toBeInTheDocument();
        expect(
          screen.queryByRole('button', { name: 'Try again' }),
        ).not.toBeInTheDocument();
      } finally {
        mockSessionEnd = undefined;
      }
    },
  );

  describe('when the sessions could not be read', () => {
    /** kagent down for a moment, as the API client reports it. */
    const unavailable = () =>
      Object.assign(
        new Error(
          'The Agent Platform is temporarily unavailable. Try again in a moment.',
        ),
        { status: 500, reason: 'unavailable', requestId: 'req-1' },
      );

    it.each([
      ['the home list', false],
      ['the shell rail', true],
    ])(
      'says so in %s instead of claiming no sessions, and reads again on request',
      async (_where, shellRail) => {
        listSessions.mockRejectedValueOnce(unavailable());

        await renderRecent({ shellRail });

        expect(
          await screen.findByText('Could not read your sessions.'),
        ).toBeInTheDocument();
        // Announced, politely, as the page's card is.
        expect(screen.getByRole('status')).toHaveTextContent(
          'Could not read your sessions.',
        );
        expect(screen.queryByText('No sessions yet')).not.toBeInTheDocument();
        expect(listSessions).toHaveBeenCalledTimes(1);

        await userEvent.click(
          screen.getByRole('button', { name: 'Try again' }),
        );

        expect(await screen.findByText('Newest')).toBeInTheDocument();
        expect(
          screen.queryByText('Could not read your sessions.'),
        ).not.toBeInTheDocument();
        expect(listSessions).toHaveBeenCalledTimes(2);
      },
    );

    it('stays quiet about an installation without kagent', async () => {
      // kagent absent is a 404, which is not a failed read.
      listSessions.mockRejectedValue(
        Object.assign(new Error('not found'), {
          name: 'NotFoundError',
          status: 404,
        }),
      );

      await renderRecent();

      expect(await screen.findByText('No sessions yet')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Try again' }),
      ).not.toBeInTheDocument();
    });
  });

  it('reads the sessions within the flush the unbound case waits out', async () => {
    await renderRecent();

    await act(() => new Promise(resolve => setTimeout(resolve, 100)));

    expect(listSessions).toHaveBeenCalledWith('gazelle');
  });

  it('renders nothing and reads nothing when the sessions route is not bound', async () => {
    await renderRecent({ mounted: false });

    // Long enough for the mounted case's fetch chain to reach listSessions.
    await act(() => new Promise(resolve => setTimeout(resolve, 100)));

    expect(screen.queryByText('Recent')).not.toBeInTheDocument();
    expect(listInstallations).not.toHaveBeenCalled();
    expect(listSessions).not.toHaveBeenCalled();
    expect(listSessionStates).not.toHaveBeenCalled();
  });
});

describe('pickRecentSessions', () => {
  const row = (id: string, createdAt?: string): SessionRow => ({
    id,
    sessionId: id,
    installation: 'gazelle',
    title: id,
    agentName: '',
    createdAt,
  });

  it('keeps the newest by start time and puts undated sessions last', () => {
    expect(
      pickRecentSessions(
        [
          row('undated'),
          row('a', '2026-07-01T00:00:00Z'),
          row('b', '2026-07-03T00:00:00Z'),
        ],
        3,
      ).map(r => r.id),
    ).toEqual(['b', 'a', 'undated']);
  });

  it('with states, orders by last activity', () => {
    const states = new Map([
      [
        'a',
        {
          sessionId: 'a',
          state: 'working',
          changedAt: Date.parse('2026-07-10T00:00:00Z'),
        },
      ],
    ]);
    expect(
      pickRecentSessions(
        [row('a', '2026-07-01T00:00:00Z'), row('b', '2026-07-03T00:00:00Z')],
        2,
        states,
      ).map(r => r.id),
    ).toEqual(['a', 'b']);
  });

  it('caps the list at the limit', () => {
    expect(
      pickRecentSessions(
        [row('a', '2026-07-01T00:00:00Z'), row('b', '2026-07-02T00:00:00Z')],
        1,
      ).map(r => r.id),
    ).toEqual(['b']);
  });
});

describe('railSessionGroup', () => {
  const now = new Date('2026-10-09T12:00:00');

  it.each([
    ['2026-10-09T00:00:00', 'today'],
    ['2026-10-10T08:00:00', 'today'], // clock skew counts as today
    ['2026-10-08T23:59:00', 'week'],
    ['2026-10-02T00:00:00', 'week'],
    ['2026-10-01T23:59:00', 'earlier'],
    [undefined, 'earlier'],
  ])('buckets %s as %s', (activeAt, expected) => {
    expect(
      railSessionGroup(activeAt ? Date.parse(activeAt) : undefined, now),
    ).toBe(expected);
  });
});

describe('lastActiveAt', () => {
  const row = (createdAt?: string): SessionRow => ({
    id: 'gazelle/a',
    sessionId: 'a',
    installation: 'gazelle',
    title: 'a',
    agentName: '',
    createdAt,
  });

  it('is the later of the start and the last state change', () => {
    const started = '2026-07-01T00:00:00Z';
    expect(lastActiveAt(row(started))).toBe(Date.parse(started));
    expect(
      lastActiveAt(row(started), {
        sessionId: 'a',
        state: 'completed',
        changedAt: Date.parse('2026-07-05T00:00:00Z'),
      }),
    ).toBe(Date.parse('2026-07-05T00:00:00Z'));
    expect(lastActiveAt(row())).toBeUndefined();
  });
});
