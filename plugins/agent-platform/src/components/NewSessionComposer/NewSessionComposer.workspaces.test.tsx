import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { AgentRow } from '../AgentsDataProvider';
import {
  WorkspaceManagerError,
  type Workspace,
  type WorkspaceProvider,
} from '../../lib/workspaceManager';
import {
  droppedToolchainsLine,
  NewSessionComposer,
  toolchainNotice,
} from './NewSessionComposer';

jest.mock('../../hooks/useAgentAvatarUrl', () => ({
  useAgentAvatarUrl: () => () => 'https://avatars.example/agent.png',
}));

const NOW = new Date('2026-10-21T08:00:00Z');

function workspace(overrides: Partial<Workspace>): Workspace {
  return {
    name: 'platform-mix',
    organization: 'agentlab-org',
    sources: [],
    resourceVersion: '1',
    createdAt: '2026-10-01T00:00:00Z',
    repositories: 9,
    sessions: 0,
    lastSync: { time: '2026-10-21T04:00:00Z', result: 'Succeeded' },
    ...overrides,
  };
}

const mix = workspace({});
const mcp = workspace({ name: 'platform-mcp', repositories: 1 });

/** The workspaces each installation offers; none unless a test says so. */
const mockWorkspacesOf = jest.fn<Workspace[], [string]>(() => []);
jest.mock('../../hooks/useSessionWorkspaces', () => ({
  ...jest.requireActual('../../hooks/useSessionWorkspaces'),
  useSessionWorkspaces: (installation: string) => ({
    workspaces: mockWorkspacesOf(installation),
    isLoading: false,
  }),
}));

/** The toolchains the installation offers; none unless a test says so. */
let mockToolchains: unknown[] = [];
/**
 * An installation's own toolchains, where a test gives it some, or the
 * state of its list: still read, or failed.
 */
let mockToolchainsOf: Record<string, unknown[] | 'loading' | 'error'> = {};
jest.mock('../../hooks/useToolchainManager', () => ({
  useToolchains: (installation?: string) => {
    const own = installation ? mockToolchainsOf[installation] : undefined;
    if (own === 'loading') {
      return { isAvailable: true, isLoading: true, list: {} };
    }
    if (own === 'error') {
      return { isAvailable: true, isLoading: false, list: { isError: true } };
    }
    return {
      isAvailable: true,
      isLoading: false,
      list: { data: { toolchains: own ?? mockToolchains } },
    };
  },
}));
jest.mock('../../hooks/useAgentManager', () => ({
  useAgentManagerInfo: () => ({
    info: { capabilities: { toolchains: true } },
    isLoading: false,
    error: null,
  }),
}));

jest.mock('../../hooks/useWorkspaceManager', () => ({
  ...jest.requireActual('../../hooks/useWorkspaceManager'),
  useWorkspaceManagerClient: () => undefined,
}));
/** `list_providers` as the test moves it along. */
const mockProviders: { data: WorkspaceProvider[] } = { data: [] };
jest.mock('../../hooks/useWorkspaceEditor', () => ({
  useWorkspaceProviders: () => mockProviders,
}));

/** muster's sign-in for the provider's App, as the test moves it along. */
const mockSignIn = {
  isWaiting: false,
  isConnected: false,
  isPending: false,
  signInTabOpened: false,
  authUrl: 'https://muster.example/sign-in',
  error: undefined as string | undefined,
  signIn: jest.fn(),
};
jest.mock('@giantswarm/backstage-plugin-muster-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-muster-react'),
  ServerSignIn: () => null,
  useServerSignIn: () => mockSignIn,
}));

function agentRow(overrides: Partial<AgentRow> = {}): AgentRow {
  return {
    id: 'gazelle/kagent/claude-code',
    installation: 'gazelle',
    namespace: 'kagent',
    name: 'Claude Code',
    technicalName: 'claude-code',
    description: 'Writes and changes code',
    tags: [],
    skillCount: 0,
    readiness: 'ready',
    ...overrides,
  };
}

const claude = agentRow();
const onStart = jest.fn();

function renderComposer(
  props: Partial<Parameters<typeof NewSessionComposer>[0]> = {},
) {
  const all = {
    agents: [claude],
    isStarting: false,
    onStart,
    offersWorkspaces: true,
    ...props,
  };
  const view = render(<NewSessionComposer {...all} />);
  return {
    ...view,
    rerenderWith: (next: Partial<Parameters<typeof NewSessionComposer>[0]>) =>
      view.rerender(<NewSessionComposer {...all} {...next} />),
  };
}

const field = () => screen.getByRole('textbox', { name: 'Prompt' });
const startButton = () => screen.getByRole('button', { name: 'Start' });
const workspacePicker = () => screen.getByRole('button', { name: /Workspace/ });

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, advanceTimers: true });
  mockProviders.data = [{ name: 'github', kind: 'github', connected: false }];
  window.localStorage.clear();
  onStart.mockReset();
  mockWorkspacesOf.mockReset();
  mockWorkspacesOf.mockReturnValue([]);
  mockToolchains = [];
  mockToolchainsOf = {};
  Object.assign(mockSignIn, { isWaiting: false, isConnected: false });
  mockProviders.data = [{ name: 'github', kind: 'github', connected: false }];
});

afterEach(() => {
  jest.useRealTimers();
});

describe('NewSessionComposer workspaces', () => {
  it('offers the agent’s installation’s workspaces with their size and last sync', async () => {
    mockWorkspacesOf.mockReturnValue([mcp, mix]);
    renderComposer();

    expect(mockWorkspacesOf).toHaveBeenCalledWith('gazelle');
    expect(workspacePicker()).toHaveTextContent('No workspace');
    await userEvent.click(workspacePicker());
    const listbox = screen.getByRole('listbox');
    expect(
      within(listbox)
        .getAllByRole('option')
        .map(option => option.textContent),
    ).toEqual([
      'platform-mcp1 repository · synchronized 4 h ago',
      'platform-mix9 repositories · synchronized 4 h ago',
      'No workspace',
    ]);
  });

  it('starts in the chosen workspace and presets it next time with this agent', async () => {
    mockWorkspacesOf.mockReturnValue([mcp, mix]);
    const { unmount } = renderComposer();

    await userEvent.click(workspacePicker());
    await userEvent.click(screen.getByRole('option', { name: /platform-mix/ }));
    await userEvent.type(field(), 'List the repositories');
    await userEvent.click(startButton());

    expect(onStart).toHaveBeenCalledWith(
      claude,
      'List the repositories',
      [],
      'platform-mix',
      undefined,
    );

    unmount();
    renderComposer();
    expect(workspacePicker()).toHaveTextContent('platform-mix');
  });

  describe('on an agent with a default workspace', () => {
    const withDefault = agentRow({ defaultWorkspace: 'platform-mcp' });

    it('presets the default when nothing was chosen with the agent, and starts in it', async () => {
      mockWorkspacesOf.mockReturnValue([mcp, mix]);
      renderComposer({ agents: [withDefault] });

      expect(workspacePicker()).toHaveTextContent('platform-mcp');
      await userEvent.type(field(), 'List the repositories');
      await userEvent.click(startButton());
      expect(onStart).toHaveBeenCalledWith(
        withDefault,
        'List the repositories',
        [],
        'platform-mcp',
        undefined,
      );
    });

    it('presets the last choice with the agent before the default', () => {
      mockWorkspacesOf.mockReturnValue([mcp, mix]);
      window.localStorage.setItem(
        'gs-agent-platform-last-workspace',
        JSON.stringify({ [withDefault.id]: 'platform-mix' }),
      );
      renderComposer({ agents: [withDefault] });
      expect(workspacePicker()).toHaveTextContent('platform-mix');
    });

    it('keeps a last choice of "No workspace" over the default', async () => {
      mockWorkspacesOf.mockReturnValue([mcp, mix]);
      window.localStorage.setItem(
        'gs-agent-platform-last-workspace',
        JSON.stringify({ [withDefault.id]: '' }),
      );
      renderComposer({ agents: [withDefault] });
      expect(workspacePicker()).toHaveTextContent('No workspace');
      await userEvent.type(field(), 'Hello');
      await userEvent.click(startButton());
      expect(onStart).toHaveBeenCalledWith(
        withDefault,
        'Hello',
        [],
        undefined,
        undefined,
      );
    });

    it('falls back to the default when the last choice is no longer listed', () => {
      mockWorkspacesOf.mockReturnValue([mcp]);
      window.localStorage.setItem(
        'gs-agent-platform-last-workspace',
        JSON.stringify({ [withDefault.id]: 'gone' }),
      );
      renderComposer({ agents: [withDefault] });
      expect(workspacePicker()).toHaveTextContent('platform-mcp');
    });

    it('presets none when the default is not listed for the person', () => {
      mockWorkspacesOf.mockReturnValue([mix]);
      renderComposer({ agents: [withDefault] });
      expect(workspacePicker()).toHaveTextContent('No workspace');
    });
  });

  it('remembers "No workspace" too', async () => {
    mockWorkspacesOf.mockReturnValue([mix]);
    window.localStorage.setItem(
      'gs-agent-platform-last-workspace',
      JSON.stringify({ [claude.id]: 'platform-mix' }),
    );
    const { unmount } = renderComposer();
    expect(workspacePicker()).toHaveTextContent('platform-mix');

    await userEvent.click(workspacePicker());
    await userEvent.click(screen.getByRole('option', { name: 'No workspace' }));
    unmount();
    renderComposer();

    expect(workspacePicker()).toHaveTextContent('No workspace');
  });

  it('shows a folder rather than a label where the pickers head the box, and no word on the preset', () => {
    mockWorkspacesOf.mockReturnValue([mix]);
    window.localStorage.setItem(
      'gs-agent-platform-last-workspace',
      JSON.stringify({ [claude.id]: 'platform-mix' }),
    );
    renderComposer({ pickerPlacement: 'top', pickerLabel: () => 'Agent' });

    expect(workspacePicker()).toHaveTextContent('platform-mix');
    expect(screen.queryByText('Workspace')).not.toBeInTheDocument();
    expect(screen.queryByText(/Last used with/)).not.toBeInTheDocument();
  });

  it('starts with the toolchains the person changed, beside the workspace', async () => {
    mockWorkspacesOf.mockReturnValue([mix]);
    mockToolchains = [
      {
        name: 'go',
        source: 'agent-toolchains',
        repository: 'giantswarm/agent-toolchains',
        version: 'v0.2.0',
        image: 'gsoci.azurecr.io/giantswarm/agent-toolchains/go:0.2.0',
        versions: ['v0.2.0', 'v0.1.0'],
      },
    ];
    renderComposer({
      agents: [agentRow({ defaultToolchains: [{ name: 'go' }] })],
    });

    await userEvent.click(
      screen.getByRole('button', { name: 'Toolchains: 1 selected' }),
    );
    await userEvent.click(screen.getByRole('button', { name: /go version/ }));
    await userEvent.click(screen.getByRole('option', { name: '0.1.0' }));
    await userEvent.keyboard('{Escape}');
    await userEvent.type(field(), 'build it');
    await userEvent.click(startButton());

    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ id: claude.id }),
      'build it',
      [],
      undefined,
      ['go@0.1.0'],
    );
  });

  it("starts with the agent's defaults, naming no toolchain, when nothing was changed", async () => {
    mockToolchains = [
      {
        name: 'go',
        source: 'agent-toolchains',
        repository: 'giantswarm/agent-toolchains',
        version: 'v0.2.0',
        image: 'gsoci.azurecr.io/giantswarm/agent-toolchains/go:0.2.0',
        versions: ['v0.2.0'],
      },
    ];
    renderComposer();

    await userEvent.type(field(), 'build it');
    await userEvent.click(startButton());

    expect(onStart).toHaveBeenCalledWith(
      claude,
      'build it',
      [],
      undefined,
      undefined,
    );
  });

  it('is not there where the installation offers no workspace', () => {
    renderComposer();

    expect(screen.queryByRole('button', { name: /Workspace/ })).toBeNull();
  });

  it('never appears without offersWorkspaces, as on agent creation', () => {
    mockWorkspacesOf.mockReturnValue([mix]);
    renderComposer({ offersWorkspaces: false });

    expect(screen.queryByRole('button', { name: /Workspace/ })).toBeNull();
    expect(mockWorkspacesOf).not.toHaveBeenCalled();
  });

  it('says the access check while the start runs', async () => {
    mockWorkspacesOf.mockReturnValue([mix]);
    window.localStorage.setItem(
      'gs-agent-platform-last-workspace',
      JSON.stringify({ [claude.id]: 'platform-mix' }),
    );
    const { rerenderWith } = renderComposer();
    await userEvent.type(field(), 'List the repositories');
    await userEvent.click(startButton());
    rerenderWith({ isStarting: true });

    // The first status, above the box; the toolchain choice's is under it.
    const [notice] = screen.getAllByRole('status');
    expect(notice).toHaveTextContent('Checking access to platform-mix…');
    expect(notice).toHaveTextContent(
      'Then your directory is prepared: 9 repositories. Seconds.',
    );
  });

  it('names every unreadable repository on a refusal, keeps the prompt, and starts without the workspace on request', async () => {
    mockWorkspacesOf.mockReturnValue([mix]);
    window.localStorage.setItem(
      'gs-agent-platform-last-workspace',
      JSON.stringify({ [claude.id]: 'platform-mix' }),
    );
    const { rerenderWith } = renderComposer();
    await userEvent.type(field(), 'List the repositories');
    await userEvent.click(startButton());
    rerenderWith({
      error: new WorkspaceManagerError('refused', 'refused', [
        'agentlab-org/secret-api',
        'agentlab-org/billing',
      ]),
    });

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(
      'You cannot read 2 repositories of platform-mix',
    );
    expect(alert).toHaveTextContent(
      'agentlab-org/secret-api, agentlab-org/billing',
    );
    expect(screen.queryByText('Session not started')).toBeNull();
    expect(field()).toHaveValue('List the repositories');

    onStart.mockClear();
    await userEvent.click(
      within(alert).getByRole('button', { name: 'Start without workspace' }),
    );
    expect(onStart).toHaveBeenCalledWith(
      claude,
      'List the repositories',
      [],
      undefined,
      undefined,
    );
    expect(workspacePicker()).toHaveTextContent('No workspace');
  });

  it('says a workspace that has not synced yet', async () => {
    mockWorkspacesOf.mockReturnValue([mix]);
    window.localStorage.setItem(
      'gs-agent-platform-last-workspace',
      JSON.stringify({ [claude.id]: 'platform-mix' }),
    );
    const { rerenderWith } = renderComposer();
    await userEvent.type(field(), 'List the repositories');
    await userEvent.click(startButton());
    rerenderWith({
      error: new WorkspaceManagerError(
        'refused',
        'workspace platform-mix has not synced yet',
      ),
    });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'platform-mix cannot be used yet',
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'workspace platform-mix has not synced yet',
    );
  });

  it('shows the provider sign-in for an unconnected provider and starts again once connected', async () => {
    mockWorkspacesOf.mockReturnValue([mix]);
    window.localStorage.setItem(
      'gs-agent-platform-last-workspace',
      JSON.stringify({ [claude.id]: 'platform-mix' }),
    );
    const { rerenderWith } = renderComposer();
    await userEvent.type(field(), 'List the repositories');
    await userEvent.click(startButton());
    const notConnected = new WorkspaceManagerError(
      'not_connected',
      'sign in to github first',
      [],
      [{ provider: 'github', signIn: 'core_auth_login server=github-app' }],
    );
    rerenderWith({ error: notConnected });

    const card = screen.getByTestId('provider-connect-github');
    expect(card).toHaveTextContent('Sign in to GitHub to use platform-mix');
    await userEvent.click(
      within(card).getByRole('button', { name: /Continue with GitHub/ }),
    );
    expect(mockSignIn.signIn).toHaveBeenCalled();

    onStart.mockClear();
    mockSignIn.isWaiting = true;
    rerenderWith({ error: notConnected });
    expect(card).toHaveTextContent(
      'The session starts as soon as you are back.',
    );
    expect(onStart).not.toHaveBeenCalled();
    // muster reports the grant this card started: the start goes again, once.
    mockSignIn.isWaiting = false;
    mockSignIn.isConnected = true;
    rerenderWith({ error: notConnected });
    rerenderWith({ error: notConnected });

    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith(
      claude,
      'List the repositories',
      [],
      'platform-mix',
      undefined,
    );
    // Should that start not get under way, the person starts it.
    await userEvent.click(
      screen.getByRole('button', { name: 'Start the session' }),
    );
    expect(onStart).toHaveBeenCalledTimes(2);
  });

  it("names the App's provider from list_providers, and the App alone where none matches", async () => {
    mockWorkspacesOf.mockReturnValue([mix]);
    window.localStorage.setItem(
      'gs-agent-platform-last-workspace',
      JSON.stringify({ [claude.id]: 'platform-mix' }),
    );
    mockProviders.data = [
      {
        name: 'github-com',
        kind: 'github',
        connected: false,
        signIn: 'core_auth_login app=agent-platform-github',
      },
    ];
    const { rerenderWith } = renderComposer();
    await userEvent.type(field(), 'List the repositories');
    await userEvent.click(startButton());
    const fromMuster = (app: string) =>
      new WorkspaceManagerError(
        'not_connected',
        `auth_required: server 'workspace-manager' requires authentication: it needs your grant of a provider App (${app}) for this call.`,
        [],
        [
          {
            provider: app,
            app,
            signIn: `Grant the ${app} App in muster first: core_auth_login app=${app}`,
          },
        ],
      );

    rerenderWith({ error: fromMuster('agent-platform-github') });
    expect(screen.getByTestId('provider-connect-github-com')).toHaveTextContent(
      'Sign in to github-com (GitHub) to use platform-mix',
    );

    // No instance signs in with this App: its name, no provider's kind.
    rerenderWith({ error: fromMuster('github') });
    const card = screen.getByTestId('provider-connect-github');
    expect(card).toHaveTextContent('Sign in to github to use platform-mix');
    expect(card).not.toHaveTextContent('GitHub');
  });

  it("sets the sign-in card's Start without workspace beside its sign-in button, the hint under both", async () => {
    mockWorkspacesOf.mockReturnValue([mix]);
    window.localStorage.setItem(
      'gs-agent-platform-last-workspace',
      JSON.stringify({ [claude.id]: 'platform-mix' }),
    );
    const { rerenderWith } = renderComposer();
    await userEvent.type(field(), 'List the repositories');
    await userEvent.click(startButton());
    rerenderWith({
      error: new WorkspaceManagerError(
        'not_connected',
        'sign in first',
        [],
        [{ provider: 'github', signIn: 'core_auth_login app=github' }],
      ),
    });

    const card = screen.getByTestId('provider-connect-github');
    const signIn = within(card).getByRole('button', {
      name: /Continue with GitHub/,
    });
    const without = within(card).getByRole('button', {
      name: 'Start without workspace',
    });
    // One row of buttons; what the sign-in says follows the row.
    expect(without.parentElement).toBe(signIn.parentElement);
    const hint = within(card).getByText(
      'Opens a new tab. What you entered here stays.',
    );
    expect(
      signIn.parentElement!.compareDocumentPosition(hint) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(signIn.parentElement).not.toContainElement(hint);
  });

  it('starts nothing by itself without a sign-in made here', async () => {
    mockWorkspacesOf.mockReturnValue([mix]);
    window.localStorage.setItem(
      'gs-agent-platform-last-workspace',
      JSON.stringify({ [claude.id]: 'platform-mix' }),
    );
    const { rerenderWith } = renderComposer();
    await userEvent.type(field(), 'List the repositories');
    await userEvent.click(startButton());
    onStart.mockClear();
    // The manager still asks for the grant while muster and list_providers
    // already read it held: no retry, which would only ask again.
    mockSignIn.isConnected = true;
    mockProviders.data = [{ name: 'github', kind: 'github', connected: true }];
    rerenderWith({
      error: new WorkspaceManagerError(
        'not_connected',
        'sign in to github first',
        [],
        [{ provider: 'github', signIn: 'core_auth_login app=github' }],
      ),
    });

    expect(
      within(screen.getByTestId('provider-connect-github')).getByRole(
        'button',
        { name: /Continue with GitHub/ },
      ),
    ).toBeInTheDocument();
    expect(onStart).not.toHaveBeenCalled();
  });

  it.each([
    ['failed', 'workspace-manager: connection reset by peer'],
    ['unavailable', 'tool not found: x_workspace-manager_authorize_workspace'],
    ['not_connected', 'sign in first'],
  ] as const)(
    'says a %s start once, below the box, rather than nothing',
    async (kind, message) => {
      mockWorkspacesOf.mockReturnValue([mix]);
      window.localStorage.setItem(
        'gs-agent-platform-last-workspace',
        JSON.stringify({ [claude.id]: 'platform-mix' }),
      );
      const { rerenderWith } = renderComposer();
      await userEvent.type(field(), 'List the repositories');
      await userEvent.click(startButton());
      // not_connected without a provider to sign in to has no card either.
      rerenderWith({ error: new WorkspaceManagerError(kind, message) });

      expect(screen.getAllByText('Session not started')).toHaveLength(1);
      expect(screen.getByText(message)).toBeInTheDocument();
      expect(screen.queryByTestId(/^provider-connect-/)).toBeNull();
      expect(field()).toHaveValue('List the repositories');
    },
  );
});

describe('NewSessionComposer toolchains', () => {
  const toolchain = (name: string, versions: string[]) => ({
    name,
    source: 'agent-toolchains',
    repository: 'example/agent-toolchains',
    version: versions[0],
    image: `registry.example.com/${name}:${versions[0].slice(1)}`,
    versions,
  });
  const coder = agentRow({
    id: 'gazelle/kagent/coder',
    name: 'Coder',
    technicalName: 'coder',
    defaultToolchains: [{ name: 'go' }],
  });
  const reviewer = agentRow({
    id: 'gazelle/kagent/reviewer',
    name: 'Reviewer',
    technicalName: 'reviewer',
    defaultToolchains: [{ name: 'node' }],
  });
  const builder = agentRow({
    id: 'fennel/kagent/builder',
    installation: 'fennel',
    name: 'Builder',
    technicalName: 'builder',
    defaultToolchains: [{ name: 'rust' }],
  });

  beforeEach(() => {
    mockToolchainsOf = {
      gazelle: [
        toolchain('go', ['v0.2.0', 'v0.1.0']),
        toolchain('node', ['v0.2.0']),
        toolchain('rust', ['v1.1.0']),
      ],
      fennel: [toolchain('go', ['v0.2.0']), toolchain('rust', ['v1.0.0'])],
    };
  });

  const toolchainStatus = () =>
    screen.getByRole('status', { name: 'Toolchain choice' });
  const toolchainsButton = () =>
    screen.getByRole('button', { name: /^Toolchains:/ });
  const toolchainsDialog = async () => {
    await userEvent.click(toolchainsButton());
    return screen.findByRole('dialog', { name: 'Toolchains' });
  };
  const toggle = async (name: string) => {
    const dialog = await toolchainsDialog();
    await userEvent.click(within(dialog).getByRole('checkbox', { name }));
    await userEvent.keyboard('{Escape}');
  };
  const pickAgent = async (name: RegExp) => {
    await userEvent.click(screen.getByRole('button', { name: /Agent/ }));
    await userEvent.click(screen.getByRole('option', { name }));
  };
  const start = async () => {
    await userEvent.type(field(), 'build it');
    await userEvent.click(startButton());
    return onStart.mock.lastCall?.[4];
  };

  const expectDefaultsOf = async (agent: string, picked: string[]) => {
    const dialog = await toolchainsDialog();
    expect(
      within(dialog).getByText(new RegExp(`^${agent}’s defaults`)),
    ).toBeInTheDocument();
    const checked = within(dialog)
      .getAllByRole('checkbox')
      .filter(box => (box as HTMLInputElement).checked)
      .map(box => box.closest('label')?.textContent);
    expect(checked).toEqual(picked);
    // Escape closes the popover from inside it.
    within(dialog).getAllByRole('checkbox')[0].focus();
    await userEvent.keyboard('{Escape}');
  };

  it("follows each agent's defaults until the person changes them", async () => {
    renderComposer({ agents: [coder, reviewer, builder] });
    await pickAgent(/Coder/);
    await expectDefaultsOf('Coder', ['go']);

    await pickAgent(/Reviewer/);

    await expectDefaultsOf('Reviewer', ['node']);
    expect(await start()).toBeUndefined();
  });

  it('keeps the toolchains the person picked for the next agent', async () => {
    renderComposer({ agents: [coder, reviewer, builder] });
    await pickAgent(/Coder/);
    await toggle('node');

    await pickAgent(/Reviewer/);

    expect(toolchainsButton()).toHaveAccessibleName('Toolchains: 2 selected');
    expect(toolchainStatus()).toBeEmptyDOMElement();
    expect(await start()).toEqual(['go', 'node']);
  });

  it('keeps an explicit none for the next agent', async () => {
    renderComposer({ agents: [coder, reviewer, builder] });
    await pickAgent(/Coder/);
    await toggle('go');

    await pickAgent(/Builder/);

    expect(toolchainsButton()).toHaveAccessibleName(
      'Toolchains: none selected',
    );
    expect(await start()).toEqual([]);
  });

  it('drops the picks another installation does not offer, and says which', async () => {
    renderComposer({ agents: [coder, reviewer, builder] });
    await pickAgent(/Coder/);
    const dialog = await toolchainsDialog();
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: 'node' }),
    );
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: 'rust' }),
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: /go version/ }),
    );
    await userEvent.click(screen.getByRole('option', { name: '0.1.0' }));
    await userEvent.keyboard('{Escape}');

    await pickAgent(/Builder/);

    expect(toolchainStatus()).toHaveTextContent(
      'Your toolchains go 0.1.0 and node aren’t offered on fennel, so the session starts without them.',
    );
    expect(toolchainsButton()).toHaveAccessibleName('Toolchains: 1 selected');
    expect(await start()).toEqual(['rust']);

    // Back on the installation they were picked on, every pick is there again.
    await pickAgent(/Reviewer/);
    expect(toolchainStatus()).toBeEmptyDOMElement();
    expect(toolchainsButton()).toHaveAccessibleName('Toolchains: 3 selected');
  });

  it('keeps the picks another installation dropped through a change there', async () => {
    renderComposer({ agents: [coder, reviewer, builder] });
    await pickAgent(/Coder/);
    await toggle('node');
    await pickAgent(/Builder/);
    expect(toolchainStatus()).toHaveTextContent(
      'Your toolchain node isn’t offered on fennel',
    );

    await toggle('rust');
    expect(await start()).toEqual(['go', 'rust']);

    // node, which fennel does not list, is there again on gazelle.
    await pickAgent(/Reviewer/);
    expect(toolchainsButton()).toHaveAccessibleName('Toolchains: 3 selected');
    expect(toolchainStatus()).toBeEmptyDOMElement();
  });

  it("waits with a Start until the other installation's toolchains are read", async () => {
    const { rerenderWith } = renderComposer({
      agents: [coder, reviewer, builder],
    });
    await pickAgent(/Coder/);
    await toggle('rust');
    mockToolchainsOf.fennel = 'loading';
    await pickAgent(/Builder/);

    await userEvent.type(field(), 'build it');
    await userEvent.click(startButton());
    expect(onStart).not.toHaveBeenCalled();
    // Pending, react-aria names the button "Start Loading".
    expect(screen.getByRole('button', { name: /^Start\b/ })).toHaveAttribute(
      'data-pending',
      'true',
    );

    mockToolchainsOf.fennel = [
      toolchain('go', ['v0.2.0']),
      toolchain('rust', ['v1.0.0']),
    ];
    rerenderWith({});

    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart.mock.lastCall?.[4]).toEqual(['go', 'rust']);
  });

  it("leaves the agent's defaults where the other installation's list cannot be read", async () => {
    mockToolchainsOf.fennel = 'error';
    renderComposer({ agents: [coder, reviewer, builder] });
    await pickAgent(/Coder/);
    await toggle('node');

    await pickAgent(/Builder/);

    expect(toolchainStatus()).toHaveTextContent(
      'Your toolchain choice can’t be checked on fennel, so the agent’s defaults apply.',
    );
    expect(await start()).toBeUndefined();
  });

  it("leaves the agent's defaults where the other installation lists none, and keeps the choice", async () => {
    mockToolchainsOf.fennel = [];
    renderComposer({ agents: [coder, reviewer, builder] });
    await pickAgent(/Coder/);
    await toggle('go');

    await pickAgent(/Builder/);

    expect(toolchainStatus()).toHaveTextContent(
      'No toolchains are offered on fennel, so the agent’s defaults apply.',
    );
    expect(await start()).toBeUndefined();

    // The explicit none applies again on gazelle.
    await pickAgent(/Reviewer/);
    expect(toolchainsButton()).toHaveAccessibleName(
      'Toolchains: none selected',
    );
  });

  it("goes back to each agent's defaults with Use the agent's defaults", async () => {
    renderComposer({ agents: [coder, reviewer, builder] });
    await pickAgent(/Coder/);
    await toggle('node');
    await pickAgent(/Builder/);

    const dialog = await toolchainsDialog();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Use Builder’s defaults' }),
    );
    await userEvent.keyboard('{Escape}');
    await pickAgent(/Reviewer/);

    await expectDefaultsOf('Reviewer', ['node']);
    expect(await start()).toBeUndefined();
  });
});

describe('toolchainNotice', () => {
  it('says nothing without a reason', () => {
    expect(
      toolchainNotice({ picks: [], dropped: [], pending: false }, 'fennel'),
    ).toBeUndefined();
  });
});

describe('droppedToolchainsLine', () => {
  it('names one pick, and several', () => {
    expect(
      droppedToolchainsLine([{ name: 'go', version: 'v0.1.0' }], 'fennel'),
    ).toBe(
      'Your toolchain go 0.1.0 isn’t offered on fennel, so the session starts without it.',
    );
    expect(
      droppedToolchainsLine(
        [{ name: 'go' }, { name: 'node' }, { name: 'rust', version: '1.0.0' }],
        'fennel',
      ),
    ).toBe(
      'Your toolchains go, node, and rust 1.0.0 aren’t offered on fennel, so the session starts without them.',
    );
  });
});
