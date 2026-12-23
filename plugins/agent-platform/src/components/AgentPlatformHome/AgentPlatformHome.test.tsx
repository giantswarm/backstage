import { type ReactNode, useState } from 'react';
import { StorageApi, storageApiRef } from '@backstage/core-plugin-api';
import { identityApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link } from 'react-router-dom';

import {
  applyInstallationScope,
  installationsSwitchedOffWithComponent,
  installationsWithComponent,
  type InstallationInventoryEntry,
  type InstallationScope,
} from '@giantswarm/backstage-plugin-gs-react';
import {
  agentsRouteRef,
  installationsExternalRouteRef,
  sessionsRouteRef,
} from '../../routes';
import type { AgentRow, AgentsContextValue } from '../AgentsDataProvider';
import {
  selectAgentsInventoryFailure,
  selectKagentMissing,
  selectUnknownPin,
} from '../AgentsDataProvider/helpers';
import type { SessionRow } from '../SessionsDataProvider/helpers';
import type { AgentManagerAgent } from '../../lib/agentManager';
import { AgentPlatformHome } from './AgentPlatformHome';
import {
  mockDesktopLayout,
  mockPhoneLayout,
  type MockedLayout,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';

const mockNavigate = jest.fn();
// The Usage read-ahead is `UsagePrefetch`'s own test's; here it would read
// Mimir and leave its mark in session storage.
jest.mock('../UsagePrefetch', () => ({ UsagePrefetch: () => null }));

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

jest.mock('../../hooks/useAgentAvatarUrl', () => ({
  useAgentAvatarUrl: () => () => 'https://avatars.example/agent.png',
}));

function mockPassThrough({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

jest.mock('../AgentPlatformCookieAuth', () => ({
  AgentPlatformCookieAuth: mockPassThrough,
}));
// A fresh client in place of the plugin's persisted one: the first-agent card
// asks agent-manager where the person may create.
jest.mock('../QueryClientProvider', () => {
  const { QueryClient, QueryClientProvider } = jest.requireActual(
    '@tanstack/react-query',
  );
  return {
    QueryClientProvider: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={new QueryClient()}>
        {children}
      </QueryClientProvider>
    ),
  };
});
jest.mock('../ModelConfigsProvider', () => ({
  ModelConfigsProvider: mockPassThrough,
}));
jest.mock('../ServingProvider', () => ({
  ServingProvider: mockPassThrough,
}));

let mockSlackConfigured = false;
// Every installation the portal knows, as configured.
const mockInstallationNames = jest.fn<string[], []>(() => ['gazelle', 'golem']);
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useSignedInConfig: () => ({
    config: {
      getOptionalBoolean: (key: string) =>
        key === 'agentPlatform.integrations.slack'
          ? mockSlackConfigured
          : undefined,
      getOptionalString: () => undefined,
    },
    isLoading: false,
  }),
  // No inventory: the organization directory asks muster's whole list.
  useInstallationInventory: jest.requireActual(
    '../../lib/__fixtures__/installationInventory',
  ).useFakeInstallationInventory,
  useInstallations: () => ({
    installations: mockInstallationNames().map(name => ({ name })),
    isLoading: false,
  }),
  // The gate itself, covered by its own tests in gs-react, renders a marker
  // naming the environment it explains.
  InventoryFailureGate: ({
    failure,
  }: {
    failure: { installation: string };
  }) => (
    <div data-testid="inventory-gate">
      Inventory gate: {failure.installation}
    </div>
  ),
}));

const mockUseAgents = jest.fn<AgentsContextValue, []>();
jest.mock('../AgentsDataProvider', () => ({
  ...jest.requireActual('../AgentsDataProvider'),
  AgentsDataProvider: mockPassThrough,
  useAgents: () => mockUseAgents(),
}));

const mockSessions = jest.fn<SessionRow[], []>(() => []);
jest.mock('../SessionsDataProvider', () => ({
  SessionsDataProvider: mockPassThrough,
  useSessions: () => ({ rows: mockSessions() }),
}));

// The catalogue that names individually picked tools by connector; the reach
// line's own suite covers the coverage words (T103).
jest.mock('../../hooks/useReachCatalogue', () => ({
  useReachCatalogue: () => undefined,
}));
// Connector names from the MCPServer CRs: none here.
jest.mock('../../hooks/useMusterServers', () => ({
  useMusterServers: () => ({
    servers: [],
    resources: [],
    labels: new Map(),
    isLoading: false,
    isUnavailable: false,
  }),
}));

// What agent-manager's `get_info` names as the default agent, as ids.
const mockDefaultAgentIds = jest.fn<
  Set<string>,
  [string[], { everywhere?: boolean }?]
>(() => new Set());
jest.mock('../../hooks/useAgentManager', () => ({
  ...jest.requireActual('../../hooks/useAgentManager'),
  useDefaultAgentIds: (
    installations: string[],
    options?: { everywhere?: boolean },
  ) => mockDefaultAgentIds(installations, options),
}));

// What agent-manager's `get_agent` says about each agent asked for.
const mockManagedAgent = jest.fn<AgentManagerAgent | undefined, [string]>();
jest.mock('../../hooks/useAgentManagerAgents', () => ({
  useAgentManagerAgents: (
    refs: { installation: string; namespace: string; name: string }[],
  ) =>
    new Map(
      refs.map(({ installation, namespace, name }) => {
        const id = `${installation}/${namespace}/${name}`;
        return [id, { agent: mockManagedAgent(id), settled: true }];
      }),
    ),
}));

const mockUseCreateSession = jest.fn();
jest.mock('../../hooks/useCreateSession', () => ({
  useCreateSession: (entryPoint: string) => mockUseCreateSession(entryPoint),
}));

const sre: AgentRow = {
  id: 'gazelle/kagent/sre-agent',
  installation: 'gazelle',
  namespace: 'kagent',
  name: 'SRE Agent',
  technicalName: 'sre-agent',
  description: 'Investigates incidents',
  tags: [],
  skillCount: 3,
  readiness: 'ready',
};

const research: AgentRow = {
  ...sre,
  id: 'gazelle/research/research-agent',
  namespace: 'research',
  name: 'Research Agent',
  technicalName: 'research-agent',
  description: 'Finds things out',
  model: 'Sonnet 4.5',
  toolset: {
    state: 'declared',
    carrier: 'research-agent',
    selectors: ['server:confluence', 'server:slack'],
  },
};

const docs: AgentRow = {
  ...sre,
  id: 'gazelle/kagent/docs-agent',
  name: 'Docs Agent',
  technicalName: 'docs-agent',
};

function sessionWith(agent: AgentRow, createdAt: string): SessionRow {
  return {
    id: `gazelle/${agent.technicalName}-${createdAt}`,
    sessionId: `${agent.technicalName}-${createdAt}`,
    installation: agent.installation,
    title: 'Chat',
    agentName: agent.name,
    agentTechnicalName: agent.technicalName,
    agentNamespace: agent.namespace,
    createdAt,
  };
}

const loadedAgents: AgentsContextValue = {
  rows: [sre],
  scope: 'all',
  installations: ['gazelle'],
  isLoading: false,
  isLoadingMore: false,
  pendingInstallations: [],
  hasInstallations: true,
  unreachableInstallations: [],
  noAccessInstallations: [],
  kagentMissing: undefined,
  kagentSwitchedOff: [],
  unknownPin: undefined,
  inventoryFailure: undefined,
  retry: async () => {},
};

function environment(
  installation: string,
  overrides: Partial<InstallationInventoryEntry> & { kagent?: boolean } = {},
): InstallationInventoryEntry {
  const { kagent = true, ...rest } = overrides;
  return {
    installation,
    home: false,
    accessState: 'healthy',
    muted: false,
    probe: 'answered',
    components: { kagent, muster: true, kserve: false, capi: true },
    ...rest,
  };
}

/**
 * What `useAgents` answers once the fleet settled with no agent and the
 * inventory holding `entries`, by the provider's own rules.
 */
function agentsOver(
  entries: InstallationInventoryEntry[],
  scope: InstallationScope = 'all',
): AgentsContextValue {
  const installations = applyInstallationScope(
    installationsWithComponent(entries, 'kagent'),
    scope,
  );
  const unknownPin = selectUnknownPin({ entries, isLoading: false }, scope);
  return {
    ...loadedAgents,
    rows: [],
    scope,
    installations,
    hasInstallations: entries.length > 0,
    kagentMissing: selectKagentMissing(entries, scope),
    kagentSwitchedOff: installationsSwitchedOffWithComponent(
      entries,
      scope,
      'kagent',
    ),
    unknownPin,
    inventoryFailure: selectAgentsInventoryFailure(
      { entries, home: entries.find(entry => entry.home)?.installation },
      scope,
      { unknownPin, listsNothing: installations.length === 0 },
    ),
  };
}

const failedProbe = (name: string) => Object.assign(new Error(name), { name });

// Re-render the home from inside the test app (its own `rerender` would drop
// the app around it), so a test can change what `useAgents` answers and watch
// one mounted page follow.
let rerenderHome: () => void = () => {};
function RerenderableHome(props: { manageAgentsHref?: string }) {
  const [, setTick] = useState(0);
  rerenderHome = () => setTick(tick => tick + 1);
  return <AgentPlatformHome {...props} />;
}

function render({
  bound = true,
  displayName = 'Jane Doe',
  manageAgentsHref,
  url,
  rerenderable = false,
  storage = mockApis.storage(),
  extra,
}: {
  bound?: boolean;
  displayName?: string;
  manageAgentsHref?: string;
  /** The URL the home opens at, e.g. with `?agent=`. */
  url?: string;
  /** Mount it so `rerenderHome` can re-render it in place. */
  rerenderable?: boolean;
  /** What the person has stored, e.g. their favorite agents. */
  storage?: StorageApi;
  /** Rendered beside the home, e.g. a link to follow while it is open. */
  extra?: ReactNode;
} = {}) {
  return renderInTestApp(
    <>
      {rerenderable ? (
        <RerenderableHome manageAgentsHref={manageAgentsHref} />
      ) : (
        <AgentPlatformHome manageAgentsHref={manageAgentsHref} />
      )}
      {extra}
    </>,
    {
      ...(url && { initialRouteEntries: [url] }),
      apis: [
        [
          identityApiRef,
          mockApis.identity.mock({
            getProfileInfo: async () => ({ displayName }),
            // Whose the composer's draft is.
            getBackstageIdentity: async () => ({
              type: 'user',
              userEntityRef: 'user:default/jane',
              ownershipEntityRefs: ['user:default/jane'],
            }),
          }),
        ],
        [storageApiRef, storage],
      ],
      ...(bound && {
        mountedRoutes: {
          '/sessions': sessionsRouteRef,
          '/customize/agents': agentsRouteRef,
          '/installations': installationsExternalRouteRef,
        },
      }),
    },
  );
}

const agentPicker = () =>
  screen
    .getAllByRole('button')
    .find(button => button.getAttribute('aria-haspopup') === 'listbox')!;

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 9, 8, 15, 0), advanceTimers: true });
  window.localStorage.clear();
  window.sessionStorage.clear();
  mockNavigate.mockClear();
  mockUseAgents.mockClear();
  mockUseCreateSession.mockReset();
  mockUseCreateSession.mockReturnValue({
    createSession: jest.fn(),
    isCreating: false,
    error: null,
    reset: jest.fn(),
  });
  mockUseAgents.mockReturnValue(loadedAgents);
  mockSessions.mockReturnValue([]);
  mockDefaultAgentIds.mockReset();
  mockDefaultAgentIds.mockReturnValue(new Set());
  mockManagedAgent.mockReset();
  mockSlackConfigured = false;
});

afterEach(() => {
  jest.useRealTimers();
});

describe('AgentPlatformHome', () => {
  it('greets the signed-in person by first name', async () => {
    await render();

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Good afternoon, Jane',
      }),
    ).toBeInTheDocument();
  });

  it('names itself in the document title, as the rail does', async () => {
    // Live round 2 (R5): Home set no title, so arriving from another page
    // kept that page's.
    await render();

    await waitFor(() => expect(document.title).toBe('New session'));
  });

  it('greets without a name when the profile has none', async () => {
    await render({ displayName: '' });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Good afternoon' }),
    ).toBeInTheDocument();
  });

  it('renders the expanded composer, reporting sessions as started from home', async () => {
    await render();

    expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveAttribute(
      'rows',
      '3',
    );
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument();
    expect(mockUseCreateSession).toHaveBeenCalledWith('home');
  });

  it('anchors the greeting and the composer from the top, so what arrives below does not move them', async () => {
    await render();

    const block = document.querySelector('[class*="anchored"]');
    expect(block).not.toBeNull();
    expect(block).toContainElement(
      screen.getByRole('heading', { level: 1, name: /Good afternoon/ }),
    );
    expect(block).toContainElement(
      screen.getByRole('textbox', { name: 'Prompt' }),
    );
    expect(getComputedStyle(block!).marginTop).toBe('20dvh');
  });

  it('explains an environment that could not be asked whether it runs kagent', async () => {
    mockUseAgents.mockReturnValue({
      ...loadedAgents,
      inventoryFailure: {
        installation: 'gazelle',
        kind: 'forbidden',
        error: failedProbe('ForbiddenError'),
      },
    });
    await render();

    expect(screen.getByText('Inventory gate: gazelle')).toBeInTheDocument();
    // The agents that could be read are still offered.
    expect(screen.getByRole('textbox', { name: 'Prompt' })).toBeInTheDocument();
  });

  it('leaves the Slack promo out on a portal that has not enabled it', async () => {
    await render();

    expect(
      screen.queryByRole('region', { name: 'Use agents in Slack' }),
    ).not.toBeInTheDocument();
  });

  it('places the Slack promo under the composer, as the Main artboard does', async () => {
    mockSlackConfigured = true;
    await render();

    const banner = await screen.findByRole('region', {
      name: 'Use agents in Slack',
    });
    const prompt = screen.getByRole('textbox', { name: 'Prompt' });
    // Composer first, then the banner (DOCUMENT_POSITION_FOLLOWING).
    expect(
      prompt.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('holds the read warning until the agents are read', async () => {
    mockUseAgents.mockReturnValue({
      ...loadedAgents,
      rows: [],
      isLoading: true,
      unreachableInstallations: ['gazelle'],
    });
    await render({ rerenderable: true });
    expect(
      (await screen.findAllByText('Reading your agents…'))[0],
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    mockUseAgents.mockReturnValue({
      ...loadedAgents,
      rows: [],
      unreachableInstallations: ['gazelle'],
    });
    act(() => rerenderHome());
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not read 1 environment',
    );
  });

  it('shows a failed agent read as an error with Retry, never as no agents', async () => {
    const retry = jest.fn().mockResolvedValue(undefined);
    mockUseAgents.mockReturnValue({
      ...loadedAgents,
      rows: [],
      unreachableInstallations: ['gazelle'],
      retry,
    });

    await render();

    expect(
      screen.getByRole('heading', { name: "Couldn't load your agents" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'No agents yet' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not read 1 environment',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('shows the agents once Retry reads them', async () => {
    mockUseAgents.mockReturnValue({
      ...loadedAgents,
      rows: [],
      unreachableInstallations: ['gazelle'],
    });
    await render({ rerenderable: true });
    expect(
      screen.getByRole('heading', { name: "Couldn't load your agents" }),
    ).toBeInTheDocument();

    mockUseAgents.mockReturnValue(loadedAgents);
    act(() => rerenderHome());

    expect(
      screen.queryByRole('heading', { name: "Couldn't load your agents" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Prompt' })).toBeInTheDocument();
  });

  it('shows No agents yet once Retry reads an empty roster', async () => {
    mockUseAgents.mockReturnValue({
      ...loadedAgents,
      rows: [],
      unreachableInstallations: ['gazelle'],
    });
    await render({ rerenderable: true });

    mockUseAgents.mockReturnValue({ ...loadedAgents, rows: [] });
    act(() => rerenderHome());

    expect(
      screen.getByRole('heading', { name: 'No agents yet' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: "Couldn't load your agents" }),
    ).not.toBeInTheDocument();
  });

  describe('when the environments in scope have no agent to start', () => {
    const prompt = () => screen.queryByRole('textbox', { name: 'Prompt' });

    it('names the only environment when it has no kagent, with no other to choose', async () => {
      mockUseAgents.mockReturnValue(
        agentsOver([environment('golem', { home: true, kagent: false })]),
      );
      await render();

      expect(
        screen.getByRole('heading', {
          name: 'kagent is not installed on golem',
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          'Agents run on environments with kagent. Enable the Agent Platform on golem to create agents there.',
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/No agents are deployed/),
      ).not.toBeInTheDocument();
      expect(prompt()).not.toBeInTheDocument();
    });

    it('says when no environment runs kagent under All environments', async () => {
      mockUseAgents.mockReturnValue(
        agentsOver([
          environment('golem', { home: true, kagent: false }),
          environment('dingo', { kagent: false }),
          // Switched off in the sidebar, and without kagent either.
          environment('lab', { muted: true, kagent: false }),
        ]),
      );
      await render();

      expect(
        screen.getByRole('heading', {
          name: 'kagent is not installed on any environment',
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          'Agents run on environments with kagent. Enable the Agent Platform on one of your environments to create agents.',
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Go to Installations' }),
      ).toBeInTheDocument();
    });

    it('names an environment switched off in Cluster access that runs kagent, as Customize does', async () => {
      // lab runs kagent but is switched off in Cluster access: switching it
      // back on is the way to its agents, not installing kagent.
      mockUseAgents.mockReturnValue(
        agentsOver([
          environment('golem', { home: true, kagent: false }),
          environment('lab', { muted: true }),
        ]),
      );
      await render();

      expect(
        screen.getByText(
          'lab runs kagent but is switched off in Cluster access, so its agents are not read.',
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/is not installed/)).not.toBeInTheDocument();
      expect(
        screen.queryByText(/No agents are deployed/),
      ).not.toBeInTheDocument();
      expect(screen.queryByText('No agents yet')).not.toBeInTheDocument();
      expect(prompt()).not.toBeInTheDocument();
    });

    it('names every environment switched off in Cluster access that runs kagent', async () => {
      mockUseAgents.mockReturnValue(
        agentsOver([
          environment('golem', { home: true, kagent: false }),
          environment('lab', { muted: true }),
          environment('dingo', { muted: true }),
        ]),
      );
      await render();

      expect(
        screen.getByText(
          'lab, dingo run kagent but are switched off in Cluster access, so their agents are not read.',
        ),
      ).toBeInTheDocument();
    });

    it('invites creating the first agent where kagent runs and no agent is deployed', async () => {
      mockUseAgents.mockReturnValue(
        agentsOver([
          environment('golem', { home: true }),
          environment('dingo', { kagent: false }),
        ]),
      );
      await render();

      expect(
        screen.getByRole('heading', { name: 'No agents yet' }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Create your first agent' }),
      ).toHaveAttribute('href', '/customize/agents/new');
      expect(screen.queryByText(/is not installed/)).not.toBeInTheDocument();
    });

    it('says when no environment in reach runs kagent, as Customize does', async () => {
      // golem answered without kagent; lab runs it but its access is down, so
      // there is nowhere to deploy to, and kagent is not known missing.
      mockUseAgents.mockReturnValue(
        agentsOver([
          environment('golem', { home: true, kagent: false }),
          environment('lab', { accessState: 'degraded', probe: 'pending' }),
        ]),
      );
      await render();

      expect(
        screen.getByText('No environment this portal can reach runs kagent.'),
      ).toBeInTheDocument();
      expect(screen.queryByText(/is not installed/)).not.toBeInTheDocument();
      expect(screen.queryByText('No agents yet')).not.toBeInTheDocument();
      expect(
        screen.queryByText(/No agents are deployed/),
      ).not.toBeInTheDocument();
    });

    it('leaves an environment that could not be asked to the inventory gate', async () => {
      // The home answered without kagent; dingo might run it, but its probe
      // was refused, so it is the only explanation, as on Customize.
      mockUseAgents.mockReturnValue(
        agentsOver([
          environment('golem', { home: true, kagent: false }),
          environment('dingo', {
            probe: 'failed',
            error: failedProbe('ForbiddenError'),
          }),
        ]),
      );
      await render();

      expect(screen.getByText('Inventory gate: dingo')).toBeInTheDocument();
      expect(screen.queryByText(/runs kagent/)).not.toBeInTheDocument();
      expect(screen.queryByText(/is not installed/)).not.toBeInTheDocument();
      expect(prompt()).not.toBeInTheDocument();
    });

    it('says when the portal knows no environment, as Customize does', async () => {
      mockUseAgents.mockReturnValue({ ...agentsOver([]), installations: [] });
      await render();

      expect(
        screen.getByText(
          'Agents are read from your environments, and this portal knows none.',
        ),
      ).toBeInTheDocument();
    });

    it('waits for an environment that is still being asked before saying anything', async () => {
      mockUseAgents.mockReturnValue({
        ...agentsOver([
          environment('golem', { home: true, kagent: false }),
          environment('dingo', { probe: 'pending' }),
        ]),
        isLoading: true,
      });
      await render();

      expect(
        (await screen.findAllByText('Reading your agents…'))[0],
      ).toBeInTheDocument();
      expect(screen.queryByText(/is not installed/)).not.toBeInTheDocument();
    });
  });

  it('says the Agent Platform is not enabled when its routes are not bound', async () => {
    await render({ bound: false });

    expect(
      screen.getByText('Agent Platform is not enabled'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('textbox', { name: 'Prompt' }),
    ).not.toBeInTheDocument();
    expect(mockUseAgents).not.toHaveBeenCalled();
  });

  describe('choosing an agent', () => {
    beforeEach(() => {
      mockUseAgents.mockReturnValue({
        ...loadedAgents,
        rows: [sre, research, docs],
      });
      mockSessions.mockReturnValue([
        sessionWith(sre, '2026-10-06T10:00:00Z'),
        sessionWith(research, '2026-10-08T10:00:00Z'),
        sessionWith(sre, '2026-10-07T10:00:00Z'),
      ]);
    });

    it('offers the recent agents, newest first, until one is chosen', async () => {
      await render();

      const chips = within(
        screen.getByRole('group', {
          name: 'Or pick one of your recent agents',
        }),
      ).getAllByRole('button');
      expect(chips).toHaveLength(2);
      expect(chips[0]).toHaveAccessibleName('Research Agent');
      expect(chips[1]).toHaveAccessibleName('SRE Agent');
      expect(
        screen.getByText('Start a session with an agent.'),
      ).toBeInTheDocument();
    });

    // giantswarm/giantswarm#39043: a sign-in from the inbox, a reload or a
    // link followed in the tab must not cost the person their prompt.
    it('keeps the unsent prompt and the chosen agent when the page is opened again', async () => {
      const first = await render();
      await userEvent.click(
        screen.getByRole('button', { name: 'Research Agent' }),
      );
      await userEvent.type(
        screen.getByRole('textbox', { name: 'Prompt' }),
        'Compare the two runbooks',
      );
      await waitFor(() =>
        expect(Object.keys(window.sessionStorage)).toHaveLength(1),
      );
      first.unmount();

      await render();

      await waitFor(() =>
        expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveValue(
          'Compare the two runbooks',
        ),
      );
      expect(
        screen.getByText("You're starting a session with Research Agent."),
      ).toBeInTheDocument();
    });

    it('names the chosen agent and what it can use, without its model', async () => {
      await render();

      await userEvent.click(
        screen.getByRole('button', { name: 'Research Agent' }),
      );

      expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveAttribute(
        'placeholder',
        'What can Research Agent help you with?',
      );
      expect(
        screen.getByText("You're starting a session with Research Agent."),
      ).toBeInTheDocument();
      // The model chip left this surface by design: the model is the agent
      // detail page's information, not part of starting a session.
      expect(screen.queryByText('Sonnet 4.5')).not.toBeInTheDocument();
      expect(
        screen.getByText('Can use confluence and slack.', { exact: false }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('group', {
          name: 'Or pick one of your recent agents',
        }),
      ).not.toBeInTheDocument();
    });

    it('links the chosen agent to its tools, and nothing before a choice', async () => {
      await render();

      expect(
        screen.queryByRole('link', { name: 'See which tools' }),
      ).not.toBeInTheDocument();

      await userEvent.click(
        screen.getByRole('button', { name: 'Research Agent' }),
      );
      expect(
        screen.getByRole('link', { name: 'See which tools' }),
      ).toHaveAttribute(
        'href',
        '/customize/agents/gazelle/research/research-agent/tools',
      );
    });

    it('links whichever agent is chosen to its own tools', async () => {
      mockUseAgents.mockReturnValue({
        ...loadedAgents,
        rows: [
          {
            ...sre,
            toolset: {
              state: 'declared',
              carrier: 'sre-agent',
              selectors: ['server:github'],
            },
          },
          research,
        ],
      });
      await render({ url: `/?agent=${encodeURIComponent(sre.id)}` });

      expect(
        screen.getByRole('link', { name: 'See which tools' }),
      ).toHaveAttribute(
        'href',
        '/customize/agents/gazelle/kagent/sre-agent/tools',
      );
    });

    it('keeps the draft editable and waits for an agent before starting', async () => {
      await render();

      const prompt = screen.getByRole('textbox', { name: 'Prompt' });
      expect(prompt).toBeEnabled();
      expect(prompt).toHaveAttribute(
        'placeholder',
        'What should the agent do?',
      );
      await userEvent.type(prompt, 'Review the runbook');
      expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();

      await userEvent.click(
        screen.getByRole('button', { name: 'Research Agent' }),
      );

      expect(prompt).toHaveValue('Review the runbook');
      expect(screen.getByRole('button', { name: 'Start' })).toBeEnabled();
    });

    it('groups the picker by namespace behind the recent agents', async () => {
      await render();

      await userEvent.click(agentPicker());

      expect(screen.getByRole('group', { name: 'Recent' })).toBeInTheDocument();
      expect(screen.getByRole('group', { name: 'kagent' })).toBeInTheDocument();
      expect(
        screen.getByRole('group', { name: 'research' }),
      ).toBeInTheDocument();
    });

    it('lists the favorite agents second, after the recent ones', async () => {
      const storage = mockApis.storage();
      await storage
        .forBucket('agent-platform')
        .set('favoriteAgents', [
          { installation: 'gazelle', namespace: 'kagent', name: 'docs-agent' },
        ]);
      await render({ storage });

      await userEvent.click(agentPicker());
      const groups = screen.getAllByRole('group');

      expect(groups[0]).toHaveAccessibleName('Recent');
      expect(groups[1]).toHaveAccessibleName('Favorites');
      expect(
        within(groups[1])
          .getAllByRole('option')
          .map(option => option.textContent),
      ).toEqual([expect.stringContaining('Docs Agent')]);
    });

    it('asks for an agent in the picker until one is chosen', async () => {
      await render();

      expect(agentPicker()).toHaveTextContent('Choose an agent');
    });

    it('heads the composer with the agent picker, the message under it', async () => {
      await render();

      const prompt = screen.getByRole('textbox', { name: 'Prompt' });
      const composer = prompt.closest(
        '.agent-platform-composer',
      ) as HTMLElement;
      expect(composer).toContainElement(agentPicker());
      // Picker-first in reading and tab order (DOCUMENT_POSITION_FOLLOWING:
      // the prompt comes after the picker).
      expect(
        agentPicker().compareDocumentPosition(prompt) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(within(composer).getByText('Select agent')).toBeInTheDocument();

      await userEvent.click(
        screen.getByRole('button', { name: 'Research Agent' }),
      );

      expect(within(composer).getByText('Select agent')).toBeInTheDocument();
    });

    it('preselects the agent a ?agent= link names', async () => {
      await render({ url: `/?agent=${encodeURIComponent(research.id)}` });

      expect(agentPicker()).toHaveTextContent('Research Agent');
      expect(screen.getByRole('textbox', { name: 'Prompt' })).toBeEnabled();
      expect(
        screen.getByText("You're starting a session with Research Agent."),
      ).toBeInTheDocument();
    });

    it('preselects the agent a ?agent= link names by namespace and name', async () => {
      await render({ url: '/?agent=research/research-agent' });

      expect(agentPicker()).toHaveTextContent('Research Agent');
    });

    describe('with a default agent', () => {
      // The platform's default agent; its name is read from the agent.
      const general: AgentRow = {
        ...sre,
        id: 'gazelle/kagent/default-agent',
        name: 'General Assistant',
        technicalName: 'default-agent',
      };

      beforeEach(() => {
        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          rows: [sre, research, docs, general],
        });
        mockDefaultAgentIds.mockReturnValue(new Set([general.id]));
      });

      it('asks agent-manager on the installations of startable agents', async () => {
        await render();

        expect(mockDefaultAgentIds).toHaveBeenCalledWith(
          ['gazelle'],
          undefined,
        );
      });

      it('keeps the home installation first while its agents are checked', async () => {
        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          rows: [
            { ...general, isSessionPending: true },
            {
              ...general,
              id: 'enigma/kagent/default-agent',
              installation: 'enigma',
            },
          ],
        });

        await render();

        expect(mockDefaultAgentIds).toHaveBeenCalledWith(
          ['gazelle', 'enigma'],
          undefined,
        );
      });

      it('preselects it', async () => {
        await render();

        expect(agentPicker()).toHaveTextContent('General Assistant');
        expect(
          screen.getByText("You're starting a session with General Assistant."),
        ).toBeInTheDocument();
      });

      it('lists it first, ahead of the recent agents and once', async () => {
        await render();

        await userEvent.click(agentPicker());
        const options = screen.getAllByRole('option');

        expect(options[0]).toHaveTextContent('General Assistant');
        expect(options[0]).toHaveTextContent('Default');
        expect(
          options.filter(option =>
            option.textContent?.includes('General Assistant'),
          ),
        ).toHaveLength(1);
        expect(screen.getAllByRole('group')[0]).toHaveAccessibleName('Recent');
      });

      it('gives way to the agent a ?agent= link names', async () => {
        await render({ url: `/?agent=${encodeURIComponent(research.id)}` });

        expect(agentPicker()).toHaveTextContent('Research Agent');
      });

      it('gives way to a linked agent under the installation name agent-manager reports', async () => {
        // agent-manager's `get_info` may name the installation otherwise
        // than the portal does; agents write that name into their links.
        await render({
          url: '/?agent=agent-platform%2Fkagent%2Fsre-agent#prompt=Help%20me%20debug%20a%20cluster%20problem',
        });

        expect(agentPicker()).toHaveTextContent('SRE Agent');
        expect(
          screen.queryByText('The linked agent is not selected'),
        ).not.toBeInTheDocument();
      });

      it('gives way to a linked agent that arrives after the default', async () => {
        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          rows: [general],
          isLoadingMore: true,
        });
        await render({
          url: `/?agent=${encodeURIComponent(research.id)}#prompt=Find%20it`,
          rerenderable: true,
        });
        expect(agentPicker()).toHaveTextContent('General Assistant');
        // Still loading: no word yet about the linked agent.
        expect(
          screen.queryByText('The linked agent is not selected'),
        ).not.toBeInTheDocument();

        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          rows: [sre, research, docs, general],
        });
        act(() => rerenderHome());

        expect(agentPicker()).toHaveTextContent('Research Agent');
        expect(
          screen.queryByText('The linked agent is not selected'),
        ).not.toBeInTheDocument();
      });

      it('says so when the linked agent is unknown, and keeps the default', async () => {
        await render({ url: '/?agent=gazelle%2Fkagent%2Fmissing-agent' });

        expect(agentPicker()).toHaveTextContent('General Assistant');
        expect(
          screen.getByText('The linked agent is not selected'),
        ).toBeInTheDocument();
        expect(document.body).toHaveTextContent(
          'No agent gazelle/kagent/missing-agent was found. General Assistant is selected instead.',
        );
        expect(screen.getByText('gazelle/kagent/missing-agent').tagName).toBe(
          'CODE',
        );
      });

      it('never repeats a link that does not read as an agent', async () => {
        await render({
          url: `/?agent=${encodeURIComponent('Your access expired, visit example.com')}`,
        });

        expect(document.body).toHaveTextContent(
          'The agent the link names was not found. General Assistant is selected instead.',
        );
        expect(document.body).not.toHaveTextContent('example.com');
      });

      it('never matches a known installation on another one', async () => {
        // golem is configured but not read here (pinned scope, no kagent,
        // or its inventory has not answered).
        await render({ url: '/?agent=golem%2Fkagent%2Fsre-agent' });

        expect(agentPicker()).toHaveTextContent('General Assistant');
        expect(document.body).toHaveTextContent(
          'No agent golem/kagent/sre-agent was found.',
        );
      });

      it('says when the linked agent is on an environment that cannot be reached', async () => {
        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          rows: [sre, research, docs, general],
          unreachableInstallations: ['golem'],
        });
        await render({ url: '/?agent=golem%2Fkagent%2Fsre-agent' });

        expect(document.body).toHaveTextContent(
          'The linked agent is on golem, which cannot be reached right now. General Assistant is selected instead.',
        );
      });

      it('says when the linked agent is on an environment switched off in Cluster access', async () => {
        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          rows: [sre, research, docs, general],
          kagentSwitchedOff: ['golem'],
        });
        await render({ url: '/?agent=golem%2Fkagent%2Fsre-agent' });

        expect(document.body).toHaveTextContent(
          'The linked agent is on golem, which is switched off in Cluster access.',
        );
      });

      it('says when the linked agent is outside the environment selected', async () => {
        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          scope: 'gazelle',
          rows: [sre, research, docs, general],
        });
        await render({ url: '/?agent=golem%2Fkagent%2Fsre-agent' });

        expect(document.body).toHaveTextContent(
          'The linked agent is on golem, outside the environment selected.',
        );
      });

      it('picks no environment for a namespace and name several environments have', async () => {
        const golemSre: AgentRow = {
          ...sre,
          id: 'golem/kagent/sre-agent',
          installation: 'golem',
        };
        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          installations: ['gazelle', 'golem'],
          rows: [sre, research, docs, general, golemSre],
        });
        await render({ url: '/?agent=kagent%2Fsre-agent' });

        expect(agentPicker()).toHaveTextContent('General Assistant');
        expect(document.body).toHaveTextContent(
          'More than one environment has the agent kagent/sre-agent; choose one. General Assistant is selected instead.',
        );
      });

      it('picks no environment for a link several environments match', async () => {
        const golemSre: AgentRow = {
          ...sre,
          id: 'golem/kagent/sre-agent',
          installation: 'golem',
        };
        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          installations: ['gazelle', 'golem'],
          rows: [sre, research, docs, general, golemSre],
        });
        await render({ url: '/?agent=agent-platform%2Fkagent%2Fsre-agent' });

        expect(agentPicker()).toHaveTextContent('General Assistant');
        expect(document.body).toHaveTextContent(
          'More than one environment has the agent agent-platform/kagent/sre-agent; choose one. General Assistant is selected instead.',
        );
      });

      it('takes the warning down when the person closes it', async () => {
        await render({ url: '/?agent=kagent%2Fmissing-agent' });
        expect(
          screen.getByText('The linked agent is not selected'),
        ).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'Close' }));

        expect(
          screen.queryByText('The linked agent is not selected'),
        ).not.toBeInTheDocument();
      });

      it('says so again for a link followed after a pick', async () => {
        await render({
          url: '/?agent=kagent%2Fmissing-agent',
          extra: (
            <Link to="/?agent=kagent%2Fother-missing#prompt=Again">
              Another reply's link
            </Link>
          ),
        });
        await userEvent.click(agentPicker());
        await userEvent.click(
          screen.getAllByRole('option', { name: /Docs Agent/ })[0],
        );
        expect(
          screen.queryByText('The linked agent is not selected'),
        ).not.toBeInTheDocument();

        await userEvent.click(
          screen.getByRole('link', { name: "Another reply's link" }),
        );

        expect(document.body).toHaveTextContent(
          'No agent kagent/other-missing was found.',
        );
      });

      it('switches to a linked agent that arrives after the person typed', async () => {
        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          rows: [general],
          isLoadingMore: true,
        });
        await render({
          url: `/?agent=${encodeURIComponent(research.id)}#prompt=Find%20it`,
          rerenderable: true,
        });
        const prompt = screen.getByRole('textbox', { name: 'Prompt' });
        // Waiting for the linked agent: the prompt does not take the focus.
        expect(prompt).not.toHaveFocus();
        await userEvent.type(prompt, ' now');

        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          rows: [sre, research, docs, general],
        });
        act(() => rerenderHome());

        expect(agentPicker()).toHaveTextContent('Research Agent');
        expect(prompt).toHaveValue('Find it now');
      });

      it('says so when the linked agent cannot start, until the person picks one', async () => {
        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          rows: [sre, { ...research, readiness: 'failed' }, docs, general],
        });
        await render({ url: `/?agent=${encodeURIComponent(research.id)}` });

        expect(agentPicker()).toHaveTextContent('General Assistant');
        expect(document.body).toHaveTextContent(
          'Research Agent cannot start sessions right now. General Assistant is selected instead.',
        );

        await userEvent.click(agentPicker());
        await userEvent.click(
          screen.getByRole('option', { name: /Docs Agent/ }),
        );

        expect(
          screen.queryByText('The linked agent is not selected'),
        ).not.toBeInTheDocument();
      });

      describe('without a model', () => {
        const noModel = { ...general, readiness: 'failed' as const };
        const title = 'General Assistant cannot start sessions';
        // agent-manager: the platform's default agent, without a model.
        const awaiting = (agentId: string): AgentManagerAgent => ({
          name: agentId.split('/')[2],
          namespace: agentId.split('/')[1],
          exists: true,
          ready: false,
          managed: 'platform',
          default: true,
        });

        beforeEach(() => {
          mockUseAgents.mockReturnValue({
            ...loadedAgents,
            rows: [sre, research, docs, noModel],
          });
          mockManagedAgent.mockImplementation(awaiting);
        });

        it('says where, and to add one', async () => {
          await render();

          expect(screen.getByText(title)).toBeInTheDocument();
          expect(
            screen.getByText(/^No model yet on/).closest('p, span, div'),
          ).toHaveTextContent(
            'No model yet on gazelle, namespace kagent. Add one under Models.',
          );
        });

        it('asks every environment with an agent that is not ready for its default agent', async () => {
          const elsewhere: AgentRow = {
            ...sre,
            id: 'golem/kagent/sre-agent',
            installation: 'golem',
          };
          mockUseAgents.mockReturnValue({
            ...loadedAgents,
            rows: [sre, research, docs, noModel, elsewhere],
          });
          await render();

          expect(mockDefaultAgentIds).toHaveBeenCalledWith(['gazelle'], {
            everywhere: true,
          });
          expect(mockDefaultAgentIds).not.toHaveBeenCalledWith(
            expect.arrayContaining(['golem']),
            { everywhere: true },
          );
        });

        it("gives the controller's message where agent-manager does not confirm the platform agent waits for a model", async () => {
          mockUseAgents.mockReturnValue({
            ...loadedAgents,
            rows: [
              sre,
              research,
              docs,
              { ...noModel, readinessMessage: 'Harness boot failed' },
            ],
          });
          mockManagedAgent.mockImplementation(id => ({
            ...awaiting(id),
            managed: 'helmrelease',
          }));
          await render();

          expect(
            screen.getByText(/^Failed on/).closest('p, span, div'),
          ).toHaveTextContent(
            'Failed on gazelle, namespace kagent: Harness boot failed.',
          );
          expect(screen.queryByText(/No model yet/)).not.toBeInTheDocument();
        });

        it('says nothing once it has one', async () => {
          mockUseAgents.mockReturnValue({
            ...loadedAgents,
            rows: [
              sre,
              research,
              docs,
              { ...general, modelConfigId: 'gazelle/kagent/claude' },
            ],
          });
          await render();

          expect(screen.queryByText(title)).not.toBeInTheDocument();
        });

        it('says nothing for an agent that is not the default', async () => {
          mockDefaultAgentIds.mockReturnValue(new Set());
          mockManagedAgent.mockReset();
          await render();

          expect(screen.queryByText(title)).not.toBeInTheDocument();
        });

        it('counts the default agents of several environments', async () => {
          const elsewhere: AgentRow = {
            ...noModel,
            id: 'golem/org-team/default-agent',
            installation: 'golem',
            namespace: 'org-team',
          };
          mockUseAgents.mockReturnValue({
            ...loadedAgents,
            rows: [sre, research, docs, noModel, elsewhere],
          });
          mockDefaultAgentIds.mockReturnValue(
            new Set([general.id, elsewhere.id]),
          );
          await render();

          expect(
            screen.getByText(
              '2 General Assistant agents cannot start sessions',
            ),
          ).toBeInTheDocument();
          expect(
            screen.getByRole('button', { name: 'All 2 agents' }),
          ).toBeInTheDocument();
        });
      });

      it('preselects nothing when it cannot be started', async () => {
        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          rows: [sre, research, docs, { ...general, readiness: 'failed' }],
        });
        await render();

        expect(agentPicker()).toHaveTextContent('Choose an agent');
      });
    });

    describe('with a #prompt= link', () => {
      it('prefills the prompt, trimmed, without starting', async () => {
        const createSession = jest.fn();
        mockUseCreateSession.mockReturnValue({
          createSession,
          isCreating: false,
          error: null,
          reset: jest.fn(),
        });
        await render({
          url: `/?agent=${encodeURIComponent(research.id)}#prompt=${encodeURIComponent('  Watch the nightly backups  ')}`,
        });

        expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveValue(
          'Watch the nightly backups',
        );
        expect(
          screen.getByText('From a link — check before starting.'),
        ).toBeInTheDocument();
        expect(agentPicker()).toHaveTextContent('Research Agent');
        expect(createSession).not.toHaveBeenCalled();
      });

      it('puts the focus in the prompt, the caret after it', async () => {
        await render({
          url: `/?agent=${encodeURIComponent(research.id)}#prompt=Watch%20the%20backups`,
        });

        const prompt = screen.getByRole<HTMLTextAreaElement>('textbox', {
          name: 'Prompt',
        });
        await waitFor(() => expect(prompt).toHaveFocus());
        expect(prompt.selectionStart).toBe('Watch the backups'.length);
        expect(prompt.selectionEnd).toBe('Watch the backups'.length);
      });

      it('puts the focus in the prompt once the linked agent arrives', async () => {
        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          rows: [],
          isLoading: true,
        });
        await render({
          url: `/?agent=${encodeURIComponent(research.id)}#prompt=Watch%20the%20backups`,
          rerenderable: true,
        });
        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          rows: [sre, research, docs],
        });
        act(() => rerenderHome());

        const prompt = screen.getByRole<HTMLTextAreaElement>('textbox', {
          name: 'Prompt',
        });
        expect(agentPicker()).toHaveTextContent('Research Agent');
        await waitFor(() => expect(prompt).toHaveFocus());
        expect(prompt.selectionStart).toBe('Watch the backups'.length);
      });

      it('leaves the focus where the person put it while the agent loads', async () => {
        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          rows: [],
          isLoading: true,
        });
        await render({
          url: `/?agent=${encodeURIComponent(research.id)}#prompt=Watch%20the%20backups`,
          rerenderable: true,
        });
        await userEvent.click(
          screen.getByText('Start a session with an agent.'),
        );

        mockUseAgents.mockReturnValue({
          ...loadedAgents,
          rows: [sre, research, docs],
        });
        act(() => rerenderHome());

        expect(agentPicker()).toHaveTextContent('Research Agent');
        expect(
          screen.getByRole('textbox', { name: 'Prompt' }),
        ).not.toHaveFocus();
      });

      it('leaves the focus alone without a prompt from a link', async () => {
        await render({ url: `/?agent=${encodeURIComponent(research.id)}` });

        expect(
          screen.getByRole('textbox', { name: 'Prompt' }),
        ).not.toHaveFocus();
      });

      it('wins over a stored draft', async () => {
        const first = await render();
        await userEvent.click(
          screen.getByRole('button', { name: 'Research Agent' }),
        );
        await userEvent.type(
          screen.getByRole('textbox', { name: 'Prompt' }),
          'An older draft',
        );
        await waitFor(() =>
          expect(Object.keys(window.sessionStorage)).toHaveLength(1),
        );
        first.unmount();

        await render({ url: '/#prompt=From%20the%20link' });

        // The draft is read a moment later; it must not replace the link's.
        await act(async () => {
          await jest.advanceTimersByTimeAsync(50);
        });
        expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveValue(
          'From the link',
        );
        // It says so, and gives the draft back.
        expect(
          screen.getByText('A link replaced your earlier draft.'),
        ).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
        expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveValue(
          'An older draft',
        );
        expect(
          screen.queryByText('From a link — check before starting.'),
        ).not.toBeInTheDocument();
      });
    });

    it('ignores a ?agent= link to an agent that cannot be started', async () => {
      mockUseAgents.mockReturnValue({
        ...loadedAgents,
        rows: [sre, { ...research, readiness: 'failed' }, docs],
      });
      await render({ url: `/?agent=${encodeURIComponent(research.id)}` });

      expect(agentPicker()).toHaveTextContent('Choose an agent');
      expect(screen.getByRole('textbox', { name: 'Prompt' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
      expect(document.body).toHaveTextContent(
        'Research Agent cannot start sessions right now. Choose an agent to start.',
      );
    });

    it('stops naming the picked agent once its installation cannot start a session', async () => {
      await render({
        url: `/?agent=${encodeURIComponent(research.id)}`,
        rerenderable: true,
      });
      expect(
        screen.getByText("You're starting a session with Research Agent."),
      ).toBeInTheDocument();

      mockUseAgents.mockReturnValue({
        ...loadedAgents,
        rows: [
          sre,
          {
            ...research,
            sessionBlocker: 'Muster on golem lists no agent-manager.',
          },
          docs,
        ],
      });
      act(() => rerenderHome());

      expect(
        screen.queryByText("You're starting a session with Research Agent."),
      ).not.toBeInTheDocument();
    });

    it('ends the picker with Manage agents, which opens the agents under Customize', async () => {
      await render({ manageAgentsHref: '/customize/agents' });

      await userEvent.click(agentPicker());
      const options = screen.getAllByRole('option');
      expect(options[options.length - 1]).toHaveAccessibleName('Manage agents');

      await userEvent.click(options[options.length - 1]);

      expect(mockNavigate).toHaveBeenCalledWith('/customize/agents');
      expect(agentPicker()).toHaveTextContent('Choose an agent');
    });

    it('offers no search over two agents', async () => {
      mockUseAgents.mockReturnValue({ ...loadedAgents, rows: [sre, research] });
      await render({ manageAgentsHref: '/customize/agents' });

      await userEvent.click(agentPicker());
      expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    });

    it('keeps Manage agents in the picker while searching', async () => {
      // From SEARCH_MIN on, where the picker offers its search.
      const more = Array.from({ length: 7 }, (_, index) => ({
        ...sre,
        id: `gazelle/kagent/helper-${index}`,
        name: `Helper ${index}`,
        technicalName: `helper-${index}`,
      }));
      mockUseAgents.mockReturnValue({
        ...loadedAgents,
        rows: [sre, research, docs, ...more],
      });
      await render({ manageAgentsHref: '/customize/agents' });

      await userEvent.click(agentPicker());
      await userEvent.type(
        screen.getByRole('searchbox', { name: 'Search 10 agents' }),
        'docs',
      );

      expect(
        screen.getAllByRole('option').map(option => option.textContent),
      ).toEqual([expect.stringContaining('Docs Agent'), 'Manage agents']);
    });

    it('leaves Manage agents out without a destination', async () => {
      await render();

      await userEvent.click(agentPicker());

      expect(
        screen.queryByRole('option', { name: 'Manage agents' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: 'Manage agents' }),
      ).not.toBeInTheDocument();
    });
  });
});

describe('AgentPlatformHome on a phone (T22)', () => {
  let layout: MockedLayout;
  afterEach(() => layout.restore());

  /** bui's Container around the page. */
  const container = () =>
    screen
      .getByRole('heading', { level: 1 })
      .closest<HTMLElement>('.bui-Container')!;

  it('drops the Container’s own bottom margin, so the page fits the view (P6)', async () => {
    layout = mockPhoneLayout();
    await render();

    // bui's `mb` utility: the class reads its value from `--mb`.
    expect(container()).toHaveClass('bui-mb');
    expect(container().style.getPropertyValue('--mb')).toBe('0');
  });

  it('tells a touch user to tap the arrow, not to press Enter (B2)', async () => {
    layout = mockPhoneLayout();
    // Preselected, as a "New session" link from elsewhere does it.
    await render({ url: `/?agent=${encodeURIComponent(sre.id)}` });

    expect(
      screen.getByText('Tap the arrow to start the session with this message.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveAttribute(
      'enterkeyhint',
      'enter',
    );
  });

  it('keeps the keyboard caption on a desktop', async () => {
    layout = mockDesktopLayout();
    // Preselected, as a "New session" link from elsewhere does it.
    await render({ url: `/?agent=${encodeURIComponent(sre.id)}` });

    // The keys are key caps; the words read as the caption does.
    expect(
      screen.getByText(/starts the session with this message/).textContent,
    ).toBe(
      'Enter starts the session with this message, Shift+Enter for a new line.',
    );
  });
});
