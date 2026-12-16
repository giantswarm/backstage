import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  renderInTestApp,
  TestApiProvider,
} from '@backstage/frontend-test-utils';
import { PageHeaderActionsProvider } from '@giantswarm/backstage-plugin-ui-react';
import { mockPhoneLayout } from '@giantswarm/backstage-plugin-ui-react/testUtils';
import { mcpServersRouteRef } from '../../routes';
import { McpServersRouter } from '../McpServersRouter';
import { toolCountsLine } from './NewConnectorTestPage';
import {
  ExternalUrlConsentManager,
  externalUrlConsentApiRef,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  musterApiRef,
  type JsonSchema,
  type ToolSummary,
  MCPServer,
} from '@giantswarm/backstage-plugin-muster-react';

// Each test walks the real multi-step flow with plenty of typing, which gets
// slow when the whole plugin suite runs in parallel (same as BotPrsPage).
jest.setTimeout(30_000);

jest.mock('@giantswarm/backstage-plugin-muster-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-muster-react'),
  QueryClientProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

jest.spyOn(window, 'scrollTo').mockImplementation(() => {});

/** Registered servers of the active installation, per test. */
let mockMcpServers: MCPServer[] = [];
/** Whether muster's session is still being probed, per test. */
let mockSessionPending = false;

// The muster providers, whose instance the mock below stands for.
jest.mock('../MusterSubPage', () => ({
  MusterSubPage: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

jest.mock('../MusterInstanceProvider', () => ({
  useMusterInstance: () => ({
    installations: ['example'],
    isLoadingInstallations: false,
    isSingleInstallation: true,
    installationInfos: [],
    activeInstallation: 'example',
    activeInstallationInfo: {
      name: 'example',
      endpoint: 'https://muster.example.example.com/mcp',
      requiresAuth: true,
    },
    setActiveInstallation: jest.fn(),
    mcpServers: mockMcpServers,
    isLoading: false,
    retry: jest.fn(),
  }),
  useMusterSession: () => ({
    authenticated: !mockSessionPending,
    pending: mockSessionPending,
    connecting: false,
    connect: jest.fn(),
  }),
}));

// Where Done leads for a registered connector: its page, at the address.
jest.mock('../ConnectorPage', () => ({
  ConnectorPage: () => {
    const { pathname } = jest.requireActual('react-router-dom').useLocation();
    return <p>{`Connector page at ${pathname}`}</p>;
  },
}));

jest.mock('../NewMcpServerPage/useTransportDetection', () => ({
  useTransportDetection: () => ({ detected: undefined, probing: false }),
}));

const callTool = jest.fn();
const listServers = jest.fn();
const getAuthStatus = jest.fn();
const filterTools = jest.fn();
// A muster whose core tools take a display name (v5.43.0 and later).
const describeTool = jest.fn(
  (name: string): Promise<{ name: string; inputSchema: JsonSchema }> =>
    Promise.resolve({
      name,
      inputSchema: { properties: { displayName: { type: 'string' } } },
    }),
);

const getServerInfo = jest.fn();
/** The governance mode `core_mcpserver_list` reports beside the servers. */
let reportedGovernance: string | undefined = 'trusted';

const musterApi = {
  callTool,
  listServers,
  getAuthStatus,
  filterTools,
  describeTool,
  getServerInfo,
} as unknown as jest.Mocked<
  import('@giantswarm/backstage-plugin-muster-react').MusterApi
>;

/** The wizard's query client, for a test that has muster's reads refresh. */
let queryClient: QueryClient;

function renderWizard(path: string) {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderInTestApp(
    <TestApiProvider
      apis={[
        [musterApiRef, musterApi],
        [externalUrlConsentApiRef, new ExternalUrlConsentManager(jest.fn())],
      ]}
    >
      <QueryClientProvider client={queryClient}>
        <PageHeaderActionsProvider>
          <Routes>
            <Route
              path="/customize/connectors/*"
              element={<McpServersRouter />}
            />
          </Routes>
        </PageHeaderActionsProvider>
      </QueryClientProvider>
    </TestApiProvider>,
    {
      initialRouteEntries: [path],
      mountedRoutes: { '/customize/connectors': mcpServersRouteRef },
    },
  );
}

/** Walks the real flow to a registered connector so the Test step has one. */
async function renderTestStep() {
  const result = await renderWizard('/customize/connectors/new');
  await userEvent.type(
    screen.getByLabelText(/^Server address/),
    'https://jira.example.com/mcp',
  );
  await userEvent.type(screen.getByLabelText(/^Name/), 'Jira');
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByText('How do people sign in?');
  await userEvent.click(screen.getByRole('button', { name: 'Add connector' }));
  // The step's intro: its heading waits for the governance mode.
  await screen.findByText(/tested as you/);
  return result;
}

function tool(name: string, readOnly: boolean, summary?: string): ToolSummary {
  return {
    name: `x_jira_${name}`,
    summary,
    annotations: readOnly ? { readOnlyHint: true } : {},
  };
}

const TOOLS: ToolSummary[] = [
  tool('search_issues', true, 'Find tickets with a query'),
  tool('get_issue', true),
  tool('list_projects', true),
  tool('add_comment', false, 'Write a comment on a ticket'),
  tool('transition_issue', false),
  tool('create_issue', false),
  tool('get_sprint', true),
  tool('list_boards', true),
];

describe('NewConnectorTestPage', () => {
  beforeEach(() => {
    mockMcpServers = [];
    jest.clearAllMocks();
    callTool.mockResolvedValue({});
    listServers.mockImplementation(() =>
      Promise.resolve({
        mcpServers: [],
        ...(reportedGovernance && { governance: reportedGovernance }),
      }),
    );
    getAuthStatus.mockResolvedValue({ servers: [] });
    filterTools.mockResolvedValue({
      total: 0,
      filtered_count: 0,
      truncated: false,
      tools: [],
    });
    // muster reports its mode on core_mcpserver_list (`/servers`), never on
    // `/server-info`; unknown is tested on its own.
    reportedGovernance = 'trusted';
    getServerInfo.mockResolvedValue({});
  });

  it('reads the settings before offering them', async () => {
    withSetApproval();
    connectedWith(approvalTools());
    let answer: () => void = () => {};
    const answered = new Promise<void>(resolve => {
      answer = resolve;
    });
    const plain = describeTool.getMockImplementation()!;
    describeTool.mockImplementation((name: string) =>
      name === 'core_mcpserver_set_approval'
        ? answered.then(() => plain(name))
        : plain(name),
    );

    await renderTestStep();

    expect(
      await screen.findByText('Reading the tool settings…'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();

    answer();
    expect(await screen.findByText('Everything runs.')).toBeInTheDocument();
  });

  it('sends a deep link with nothing registered back to the Connect step', async () => {
    await renderWizard('/customize/connectors/new/test');

    expect(await screen.findByText('Connect an app')).toBeInTheDocument();
    expect(
      screen.queryByText(/^(Test the connection|Tool permissions)$/),
    ).not.toBeInTheDocument();
  });

  it('follows the connector while it is still connecting', async () => {
    await renderTestStep();

    expect(screen.getByText('Connecting…')).toBeInTheDocument();
    expect(
      screen.getByText(/This updates automatically once Muster connects it/),
    ).toBeInTheDocument();
  });

  it('reports the connected verdict with the read/change counts and badges', async () => {
    listServers.mockResolvedValue({
      mcpServers: [{ name: 'jira', state: 'Connected', toolsCount: 8 }],
    });
    filterTools.mockResolvedValue({
      total: 8,
      filtered_count: 8,
      truncated: false,
      tools: TOOLS,
    });

    await renderTestStep();

    expect(
      await screen.findByText(
        /Jira offers 8 tools — 5 that read and 3 that change things\./,
      ),
    ).toBeInTheDocument();
    // Eight is the preview of six plus a remainder too small to hide:
    // every tool shows, prefix-stripped, each with its effect badge.
    expect(await screen.findByText('search_issues')).toBeInTheDocument();
    expect(screen.getByText('Find tickets with a query')).toBeInTheDocument();
    expect(screen.getByText('list_boards')).toBeInTheDocument();
    const list = within(screen.getByRole('list', { name: 'Tool settings' }));
    expect(list.getAllByText('Reads')).toHaveLength(5);
    expect(list.getAllByText('Changes things')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /^Show / })).toBeNull();
  });

  it('shows session discovery as pending even when the runtime is connected', async () => {
    listServers.mockResolvedValue({
      mcpServers: [{ name: 'jira', state: 'Connected', toolsCount: 0 }],
    });
    filterTools.mockResolvedValue({
      total: 0,
      filtered_count: 0,
      truncated: false,
      tools: [],
      connecting: ['jira'],
    });
    await renderTestStep();
    expect(
      await screen.findByText('Connecting to connectors'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Jira: connecting for your session/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/No tools reported yet/)).not.toBeInTheDocument();
  });

  it('reports a failed tools read instead of describing an empty catalogue', async () => {
    listServers.mockResolvedValue({
      mcpServers: [{ name: 'jira', state: 'Connected', toolsCount: 0 }],
    });
    filterTools.mockRejectedValue(new Error('Session expired'));
    await renderTestStep();
    expect(
      await screen.findByText('Could not read the tools'),
    ).toBeInTheDocument();
    expect(screen.getByText('Session expired')).toBeInTheDocument();
    expect(
      screen.queryByText('Connecting to connectors'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/No tools reported yet/)).not.toBeInTheDocument();
  });

  it('fits a phone: one line for the steps, long tool names wrap beside their setting', async () => {
    const layout = mockPhoneLayout();
    try {
      listServers.mockResolvedValue({
        mcpServers: [{ name: 'jira', state: 'Connected', toolsCount: 1 }],
      });
      filterTools.mockResolvedValue({
        total: 1,
        filtered_count: 1,
        truncated: false,
        tools: [
          {
            ...tool(
              'transition_issue_to_the_next_status_in_its_workflow',
              false,
            ),
            approval: { setting: 'allow', source: 'connector' },
          },
        ],
      });

      await renderTestStep();

      expect(
        screen.getByText('Step 3 of 3 · Test & Tools'),
      ).toBeInTheDocument();
      const name = await screen.findByText(
        'transition_issue_to_the_next_status_in_its_workflow',
      );
      // The name's column: the name, its badges and its description.
      const column = name.parentElement!.parentElement!;
      expect(getComputedStyle(column).minWidth).toBe('0px');
      expect(getComputedStyle(column).overflowWrap).toBe('anywhere');
      expect(column).toContainElement(screen.getByText('Changes things'));
      // The setting keeps its width; the name gives way.
      const setting = column.nextElementSibling!;
      expect(
        within(setting as HTMLElement).getByText('Allow'),
      ).toBeInTheDocument();
      expect(getComputedStyle(setting).flex).toMatch(/^(none|0 0 auto)$/);
    } finally {
      layout.restore();
    }
  });

  it('lists three tools with the search, no reveal control and no partial-list note', async () => {
    listServers.mockResolvedValue({
      mcpServers: [{ name: 'jira', state: 'Connected', toolsCount: 3 }],
    });
    filterTools.mockResolvedValue({
      total: 3,
      filtered_count: 3,
      truncated: false,
      tools: TOOLS.slice(0, 3),
    });

    await renderTestStep();

    expect(
      await screen.findByText(
        /Jira offers 3 tools — 3 that read and 0 that change things\./,
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Tool settings' })).getAllByText(
        'Reads',
      ),
    ).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /^Show / })).toBeNull();
    // From three tools on, as the connector page's Tools tab does.
    expect(
      screen.getByRole('searchbox', { name: 'Search tools' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/are listed here/)).toBeNull();
  });

  it('lists every tool of a 300-tool connector muster answers and says how many there are', async () => {
    listServers.mockResolvedValue({
      mcpServers: [{ name: 'jira', state: 'Connected', toolsCount: 300 }],
    });
    // muster answers the 200 asked for; its total counts every match.
    const many = Array.from({ length: 200 }, (_, index) =>
      tool(`tool_${index + 1}`, index % 2 === 0),
    );
    filterTools.mockResolvedValue({
      total: 300,
      filtered_count: 200,
      truncated: true,
      tools: many,
    });

    await renderTestStep();

    expect(
      await screen.findByText(/Jira offers 300 tools\./),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^Only the first 200 of 300 tools are listed\./),
    ).toBeInTheDocument();
    const badges = () =>
      within(screen.getByRole('list', { name: 'Tool settings' })).getAllByText(
        /^(Reads|Changes things)$/,
      ).length;
    // All 200 at once: no *Show more*.
    expect(badges()).toBe(200);
    expect(screen.getByText('tool_200')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Show / })).toBeNull();
  });

  it('keeps Test the connection while the connector waits for a sign-in', async () => {
    listServers.mockResolvedValue({
      mcpServers: [{ name: 'jira', state: 'Auth Required' }],
      governance: 'governed',
    });
    getAuthStatus.mockResolvedValue({
      servers: [{ name: 'jira', status: 'auth_required' }],
    });

    await renderTestStep();

    await screen.findByText(
      "This connector needs your sign-in — that's normal",
    );
    expect(
      screen.getByRole('heading', { level: 2, name: 'Test the connection' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Tool permissions')).not.toBeInTheDocument();
  });

  it('offers the one-time sign-in when the connector reports Auth Required', async () => {
    listServers.mockResolvedValue({
      mcpServers: [{ name: 'jira', state: 'Auth Required' }],
    });
    getAuthStatus.mockResolvedValue({
      servers: [{ name: 'jira', status: 'auth_required' }],
    });

    await renderTestStep();

    expect(
      await screen.findByText(
        "This connector needs your sign-in — that's normal",
      ),
    ).toBeInTheDocument();
  });

  it.each([
    [
      'the status does not list the connector',
      () => getAuthStatus.mockResolvedValue({ servers: [] }),
    ],
    [
      'the status cannot be read',
      () => getAuthStatus.mockRejectedValue(new Error('muster unreachable')),
    ],
  ])('keeps the sign-in offered when %s', async (_case, arrange) => {
    listServers.mockResolvedValue({
      mcpServers: [{ name: 'jira', state: 'Auth Required' }],
    });
    arrange();

    await renderTestStep();

    expect(
      await screen.findByText(
        "This connector needs your sign-in — that's normal",
      ),
    ).toBeInTheDocument();
  });

  it('offers no sign-in when the person is signed in to the connector already', async () => {
    listServers.mockResolvedValue({
      mcpServers: [{ name: 'jira', state: 'Auth Required' }],
    });
    getAuthStatus.mockResolvedValue({
      servers: [{ name: 'jira', status: 'connected' }],
    });

    await renderTestStep();

    await waitFor(() => expect(getAuthStatus).toHaveBeenCalled());
    expect(
      screen.queryByText("This connector needs your sign-in — that's normal"),
    ).not.toBeInTheDocument();
  });

  it('says what failed when the connector does not connect', async () => {
    listServers.mockResolvedValue({
      mcpServers: [
        {
          name: 'jira',
          state: 'Failed',
          statusMessage: 'connection refused',
        },
      ],
    });

    await renderTestStep();

    expect(
      await screen.findByText('The connector is not connecting'),
    ).toBeInTheDocument();
    // In the status line and the failure explanation.
    expect(screen.getAllByText('connection refused').length).toBeGreaterThan(0);
  });
});

/** A muster that saves tool settings (`core_mcpserver_set_approval`). */
function withSetApproval(rules = ['Allow', 'Ask', 'Block']) {
  describeTool.mockImplementation((name: string) => {
    const properties: Record<string, JsonSchema> =
      name === 'core_mcpserver_set_approval'
        ? {
            name: { type: 'string' },
            approval: {
              type: 'object',
              properties: { rule: { type: 'string', enum: rules } },
            },
            preset: { type: 'string' },
            expectedGeneration: { type: 'integer' },
          }
        : { displayName: { type: 'string' } };
    return Promise.resolve({ name, inputSchema: { properties } });
  });
}

/** Jira's tools as muster reports them with approval. */
function approvalTools(
  overrides: Partial<ToolSummary> = {},
  source: 'unreviewed' | 'tool' | 'connector' | 'unavailable' = 'unreviewed',
): ToolSummary[] {
  return [
    tool('search_issues', true, 'Find tickets with a query'),
    tool('get_issue', true),
    tool('add_comment', false, 'Write a comment on a ticket'),
    tool('create_issue', false),
  ].map(t => ({
    ...t,
    approval: { setting: source === 'unavailable' ? 'ask' : 'allow', source },
    ...overrides,
  }));
}

function connectedWith(
  tools: ToolSummary[],
  approval?: unknown,
  generation?: number,
) {
  listServers.mockResolvedValue({
    mcpServers: [
      {
        name: 'jira',
        state: 'Connected',
        toolsCount: tools.length,
        ...(approval ? { approval } : {}),
        ...(generation !== undefined && { generation }),
      },
    ],
    ...(reportedGovernance && { governance: reportedGovernance }),
  });
  filterTools.mockResolvedValue({
    total: tools.length,
    filtered_count: tools.length,
    truncated: false,
    tools,
  });
}

const pills = (name: string) =>
  screen.getByRole('radiogroup', { name: `Approval for ${name}` });

/** The value chosen in a radio group: muster's (`Block` for *Disable*). */
function chosen(group: HTMLElement): string | undefined {
  const radio = within(group)
    .queryAllByRole<HTMLInputElement>('radio')
    .find(input => input.checked);
  return radio?.value;
}

function setApprovalCalls() {
  return callTool.mock.calls.filter(
    ([name]) => name === 'core_mcpserver_set_approval',
  );
}

function setConnectorApprovalCalls() {
  return callTool.mock.calls.filter(
    ([name]) => name === 'x_connector-manager_set_connector_approval',
  );
}

/** A registered connector: muster's own, or one of an organization's. */
function registered(name: string, namespace = 'agent-platform'): MCPServer {
  return new MCPServer(
    {
      apiVersion: 'muster.giantswarm.io/v1alpha1',
      kind: 'MCPServer',
      metadata: { name, namespace },
      spec: { type: 'streamable-http', url: `https://${name}.example.com/mcp` },
    } as never,
    'example',
  );
}

/** The acme organization, as agent-manager's `list_organizations` lists it. */
const ACME = {
  name: 'acme',
  namespace: 'org-acme',
  publicNamespace: 'public-agents-acme',
};

/**
 * connector-manager 0.4.0 behind muster: its tools' schemas, `get_connector`
 * answering the connector in `answeredNamespace` (by default where the place
 * is: acme's namespaces, else muster's) with the person's `permissions` and
 * an etag, or `getConnector`'s answer; `set_connector_approval` answering
 * `setApproval`; agent-manager listing `organizations`.
 */
function withConnectorManager({
  permissions,
  organizations = [],
  answeredNamespace,
  getConnector,
  takesEtag = false,
  takesIfMatch = true,
  setApproval = () => Promise.resolve({}),
}: {
  permissions: { updateConnector?: boolean };
  organizations?: object[];
  answeredNamespace?: string;
  takesEtag?: boolean;
  takesIfMatch?: boolean;
  getConnector?: () => Promise<unknown>;
  setApproval?: () => Promise<unknown>;
}) {
  const plain = describeTool.getMockImplementation()!;
  describeTool.mockImplementation((name: string) => {
    const place = {
      name: { type: 'string' },
      organization: { type: 'string' },
      public: { type: 'boolean' },
    };
    if (name === 'x_connector-manager_get_connector') {
      return Promise.resolve({ name, inputSchema: { properties: place } });
    }
    if (name === 'x_connector-manager_set_connector_approval') {
      return Promise.resolve({
        name,
        inputSchema: {
          properties: {
            ...place,
            approval: {
              type: 'object',
              properties: {
                rule: { type: 'string', enum: ['Allow', 'Ask', 'Block'] },
              },
            },
            ...(takesIfMatch && { ifMatch: { type: 'string' } }),
            ...(takesEtag && { etag: { type: 'string' } }),
          },
        },
      });
    }
    return plain(name);
  });
  callTool.mockImplementation(
    (
      name: string,
      args: { name?: string; organization?: string; public?: boolean },
    ) => {
      switch (name) {
        case 'x_connector-manager_get_connector': {
          if (getConnector) {
            return getConnector();
          }
          let namespace = 'agent-platform';
          if (args.organization) {
            namespace = args.public ? ACME.publicNamespace : ACME.namespace;
          }
          return Promise.resolve({
            name: args.name,
            namespace: answeredNamespace ?? namespace,
            spec: {},
            etag: '"e1"',
            permissions,
          });
        }
        case 'x_connector-manager_set_connector_approval':
          return setApproval();
        case 'x_agent-manager_list_organizations':
          return Promise.resolve({ organizations });
        default:
          return Promise.resolve({});
      }
    },
  );
}

/** Opens the Test & Tools step of a registered connector, as its page does. */
async function renderEditTestStep(server: MCPServer) {
  mockMcpServers = [server];
  const namespace = server.getNamespace();
  await renderWizard(
    namespace === 'agent-platform'
      ? `/customize/connectors/example/${server.getName()}/edit/test`
      : `/customize/connectors/example/-/${namespace}/${server.getName()}/edit/test`,
  );
}

describe('NewConnectorTestPage: Test & Tools', () => {
  beforeEach(() => {
    mockMcpServers = [];
    mockSessionPending = false;
    jest.clearAllMocks();
    callTool.mockResolvedValue({});
    getAuthStatus.mockResolvedValue({ servers: [] });
    // muster reports its mode on core_mcpserver_list (`/servers`), never on
    // `/server-info`; unknown is tested on its own.
    reportedGovernance = 'trusted';
    getServerInfo.mockResolvedValue({});
    withSetApproval();
  });

  it('pre-selects Allow all on a trusted platform and saves every tool explicitly', async () => {
    connectedWith(approvalTools());

    await renderTestStep();

    expect(await screen.findByText('Everything runs.')).toBeInTheDocument();
    expect(chosen(pills('add_comment'))).toBe('Allow');
    expect(chosen(pills('search_issues'))).toBe('Allow');
    // The tool settings are the step's work on any installation.
    expect(
      screen.getByRole('heading', { level: 2, name: 'Tool permissions' }),
    ).toBeInTheDocument();
    expect(screen.getByText('New tools follow this rule.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
    expect(setApprovalCalls()[0]).toEqual([
      'core_mcpserver_set_approval',
      {
        name: 'jira',
        approval: {
          rule: 'Allow',
          tools: {
            search_issues: 'Allow',
            get_issue: 'Allow',
            add_comment: 'Allow',
            create_issue: 'Allow',
          },
        },
      },
      'example',
    ]);
  });

  it('pre-selects Recommended on a governed platform: reads run, the rest ask', async () => {
    reportedGovernance = 'governed';
    connectedWith(approvalTools());

    await renderTestStep();

    expect(
      await screen.findByText('Read-only tools run. The rest ask.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Tool permissions' }),
    ).toBeInTheDocument();
    expect(chosen(pills('search_issues'))).toBe('Allow');
    expect(chosen(pills('add_comment'))).toBe('Ask');
    expect(chosen(pills('create_issue'))).toBe('Ask');
    expect(
      chosen(screen.getByRole('radiogroup', { name: 'Rule for new tools' })),
    ).toBe('Ask');
  });

  it.each([
    [
      'reports no mode (an older muster)',
      () => {
        reportedGovernance = undefined;
      },
    ],
    [
      'reports another value and /server-info cannot be asked',
      () => {
        reportedGovernance = 'open';
        getServerInfo.mockRejectedValue(new Error('upstream 502'));
      },
    ],
  ])(
    'pre-selects Recommended and says so when muster %s, never Allow all',
    async (_, serve) => {
      serve();
      connectedWith(approvalTools());

      await renderTestStep();

      expect(
        await screen.findByText('Read-only tools run. The rest ask.'),
      ).toBeInTheDocument();
      expect(
        await screen.findByText(/governance mode could not be read/),
      ).toBeInTheDocument();
      expect(chosen(pills('add_comment'))).toBe('Ask');
      expect(chosen(pills('search_issues'))).toBe('Allow');

      await userEvent.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
      expect(
        (setApprovalCalls()[0][1] as { approval: { rule: string } }).approval
          .rule,
      ).toBe('Ask');
    },
  );

  it('applies a preset only on a press, never by moving the focus through Start from', async () => {
    connectedWith(approvalTools());

    await renderTestStep();
    await screen.findByText('Everything runs.');
    // A tool set by hand: no preset is chosen.
    await userEvent.click(
      within(pills('get_issue')).getByRole('radio', { name: 'Ask' }),
    );
    const before = [
      'search_issues',
      'get_issue',
      'add_comment',
      'create_issue',
    ].map(name => chosen(pills(name)));

    const presets = screen.getByRole('group', { name: 'Start from' });
    expect(within(presets).queryByRole('radio')).toBeNull();
    act(() => {
      within(presets).getByRole('button', { name: 'Recommended' }).focus();
    });
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowLeft}{ArrowDown}');
    await userEvent.tab();

    expect(
      ['search_issues', 'get_issue', 'add_comment', 'create_issue'].map(name =>
        chosen(pills(name)),
      ),
    ).toEqual(before);
    for (const button of within(presets).getAllByRole('button')) {
      expect(button).toHaveAttribute('aria-pressed', 'false');
    }

    // Enter on a preset applies it.
    expect(
      within(presets).getByRole('button', { name: 'Allow all' }),
    ).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(chosen(pills('get_issue'))).toBe('Allow');
    expect(
      within(presets).getByRole('button', { name: 'Allow all' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('fills every option from a preset, and saves a tool set apart from it', async () => {
    connectedWith(approvalTools());

    await renderTestStep();
    await screen.findByText('Everything runs.');

    await userEvent.click(screen.getByRole('button', { name: 'Ask all' }));
    expect(screen.getByText('Everything asks.')).toBeInTheDocument();
    for (const name of ['search_issues', 'get_issue', 'add_comment']) {
      expect(chosen(pills(name))).toBe('Ask');
    }

    // A tool set apart from the preset: no preset is chosen any more, and
    // no row carries an edit marker.
    await userEvent.click(
      within(pills('create_issue')).getByRole('radio', { name: 'Disable' }),
    );
    expect(chosen(pills('create_issue'))).toBe('Block');
    expect(
      screen.getByText('Your own settings. A preset fills every tool again.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Edited, was/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Reset / })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
    expect(setApprovalCalls()[0][1]).toEqual({
      name: 'jira',
      approval: {
        rule: 'Ask',
        tools: {
          search_issues: 'Ask',
          get_issue: 'Ask',
          add_comment: 'Ask',
          create_issue: 'Block',
        },
      },
    });
  });

  it('opens a reviewed connector on its saved settings, with New tools and hidden blocked ones', async () => {
    connectedWith(
      approvalTools({}, 'tool').map(t =>
        t.name === 'x_jira_create_issue'
          ? {
              ...t,
              approval: { setting: 'ask', source: 'connector', new: true },
            }
          : t,
      ),
      {
        rule: 'Ask',
        tools: {
          search_issues: 'Allow',
          get_issue: 'Allow',
          add_comment: 'Ask',
          delete_project: 'Block',
        },
      },
    );

    await renderTestStep();

    // No preset fits the saved settings; the rule and the rows show them.
    expect(
      await screen.findByText(
        'Your own settings. A preset fills every tool again.',
      ),
    ).toBeInTheDocument();
    expect(chosen(pills('add_comment'))).toBe('Ask');
    expect(chosen(pills('create_issue'))).toBe('Ask');
    expect(screen.getByText('New')).toBeInTheDocument();
    // muster lists no blocked tool; its entry still has a row.
    expect(chosen(pills('delete_project'))).toBe('Block');
    expect(
      screen.getByText(/Not listed by the connector right now/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Edited, was/)).not.toBeInTheDocument();

    await userEvent.click(
      within(pills('add_comment')).getByRole('radio', { name: 'Allow' }),
    );
    expect(chosen(pills('add_comment'))).toBe('Allow');
    // An unsaved change carries no marker, and no tool effect reads "Changed".
    expect(screen.queryByText(/^Edited, was/)).not.toBeInTheDocument();
    expect(screen.queryByText('Changed')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
    expect(setApprovalCalls()[0][1]).toEqual({
      name: 'jira',
      approval: {
        rule: 'Ask',
        tools: {
          search_issues: 'Allow',
          get_issue: 'Allow',
          add_comment: 'Allow',
          create_issue: 'Ask',
          delete_project: 'Block',
        },
      },
    });
  });

  it.each([
    ['Ask', 'recommended', 'Read-only tools run. The rest ask.', 'Allow'],
    ['Allow', 'allow-all', 'Everything runs.', 'Allow'],
  ])(
    'opens a just-created connector (rule %s stored, no tools) on its preset expanded, not reviewed, and Done writes every tool',
    async (rule, _preset, hint, readOnly) => {
      // As muster reports a create's preset: the rule alone, every tool
      // following it as New.
      connectedWith(
        approvalTools().map(t => ({
          ...t,
          approval: {
            setting: rule === 'Ask' ? ('ask' as const) : ('allow' as const),
            source: 'connector' as const,
            new: true,
          },
        })),
        { rule },
      );

      await renderTestStep();

      expect(await screen.findByText(hint)).toBeInTheDocument();
      expect(chosen(pills('search_issues'))).toBe(readOnly);
      expect(screen.queryByText('New')).not.toBeInTheDocument();
      expect(screen.queryByText(/^Edited, was/)).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
      const { approval } = setApprovalCalls()[0][1] as {
        approval: { rule: string; tools: Record<string, string> };
      };
      expect(approval.rule).toBe(rule);
      expect(Object.keys(approval.tools).sort()).toEqual([
        'add_comment',
        'create_issue',
        'get_issue',
        'search_issues',
      ]);
      expect(approval.tools.add_comment).toBe(rule);
      expect(approval.tools.search_issues).toBe('Allow');
    },
  );

  it('writes nothing over settings another admin changed since the step read them, and shows theirs', async () => {
    const saved = {
      rule: 'Ask',
      tools: {
        search_issues: 'Allow',
        get_issue: 'Allow',
        add_comment: 'Ask',
        create_issue: 'Ask',
      },
    };
    connectedWith(approvalTools({}, 'tool'), saved);

    await renderTestStep();
    await screen.findByRole('radiogroup', {
      name: 'Approval for create_issue',
    });
    expect(chosen(pills('create_issue'))).toBe('Ask');

    // Meanwhile another admin blocks create_issue.
    const theirs = {
      ...saved,
      tools: { ...saved.tools, create_issue: 'Block' },
    };
    connectedWith(approvalTools({}, 'tool'), theirs);
    await userEvent.click(
      within(pills('get_issue')).getByRole('radio', { name: 'Ask' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(
      await screen.findByText('The tool settings changed meanwhile'),
    ).toBeInTheDocument();
    expect(setApprovalCalls()).toHaveLength(0);
    // Their Block shows; the person's own change stays on top.
    await waitFor(() => expect(chosen(pills('create_issue'))).toBe('Block'));
    expect(chosen(pills('get_issue'))).toBe('Ask');

    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
    expect(setApprovalCalls()[0][1]).toEqual({
      name: 'jira',
      approval: {
        rule: 'Ask',
        tools: {
          search_issues: 'Allow',
          get_issue: 'Ask',
          add_comment: 'Ask',
          create_issue: 'Block',
        },
      },
    });
  });

  it('blocks new tools when the rule is set to Block, and says what that does', async () => {
    connectedWith(approvalTools());

    await renderTestStep();
    await screen.findByText('Everything runs.');
    const rule = screen.getByRole('radiogroup', { name: 'Rule for new tools' });
    await userEvent.click(within(rule).getByRole('radio', { name: 'Disable' }));

    expect(chosen(rule)).toBe('Block');
    expect(
      screen.getByText(
        /they are disabled and can't be used until someone sets them/,
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
    expect(
      (setApprovalCalls()[0][1] as { approval: { rule: string } }).approval
        .rule,
    ).toBe('Block');
  });

  it('keeps Ask pre-selected for new tools on a governed platform, Block selectable', async () => {
    reportedGovernance = 'governed';
    connectedWith(approvalTools());

    await renderTestStep();
    await screen.findByText('Read-only tools run. The rest ask.');
    const rule = screen.getByRole('radiogroup', { name: 'Rule for new tools' });

    expect(chosen(rule)).toBe('Ask');
    expect(within(rule).getByRole('radio', { name: 'Disable' })).toBeEnabled();
  });

  it('offers no Block rule where muster takes only Allow and Ask', async () => {
    withSetApproval(['Allow', 'Ask']);
    connectedWith(approvalTools());

    await renderTestStep();
    await screen.findByText('Everything runs.');
    const rule = screen.getByRole('radiogroup', { name: 'Rule for new tools' });

    expect(
      within(rule)
        .getAllByRole('radio')
        .map(r => r.getAttribute('value')),
    ).toEqual(['Allow', 'Ask']);
  });

  it('sends the generation it read as expectedGeneration, and shows muster refusing a stale one as a conflict', async () => {
    connectedWith(approvalTools(), undefined, 7);
    callTool.mockImplementation((name: string) =>
      name === 'core_mcpserver_set_approval'
        ? Promise.reject(
            new Error(
              "conflict: MCP server 'jira' changed since it was read (generation 8 now, expectedGeneration 7): read it again with core_mcpserver_get and apply the change to what it holds now",
            ),
          )
        : Promise.resolve({}),
    );

    await renderTestStep();
    await screen.findByText('Everything runs.');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
    expect(setApprovalCalls()[0][1]).toMatchObject({
      name: 'jira',
      expectedGeneration: 7,
    });
    expect(
      await screen.findByText('The tool settings changed meanwhile'),
    ).toBeInTheDocument();
    expect(screen.getByText('Tool permissions')).toBeInTheDocument();
  });

  it('sends no expectedGeneration to a muster whose set_approval does not take it', async () => {
    describeTool.mockImplementation((name: string) =>
      Promise.resolve({
        name,
        inputSchema: {
          properties: (name === 'core_mcpserver_set_approval'
            ? { name: {}, approval: {} }
            : { displayName: { type: 'string' } }) as Record<
            string,
            JsonSchema
          >,
        },
      }),
    );
    connectedWith(approvalTools(), undefined, 7);

    await renderTestStep();
    await screen.findByText('Everything runs.');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
    expect(setApprovalCalls()[0][1]).not.toHaveProperty('expectedGeneration');
  });

  it('keeps a stored Block rule without tool entries, and Done does not loosen it', async () => {
    connectedWith(
      approvalTools().map(t => ({
        ...t,
        approval: { setting: 'ask' as const, source: 'connector' as const },
      })),
      { rule: 'Block' },
    );

    await renderTestStep();
    const rule = await screen.findByRole('radiogroup', {
      name: 'Rule for new tools',
    });
    expect(chosen(rule)).toBe('Block');

    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
    const { approval } = setApprovalCalls()[0][1] as {
      approval: { rule: string; tools: Record<string, string> };
    };
    expect(approval.rule).toBe('Block');
    // Each listed tool stays as the rule leaves it now: Block, not Ask.
    expect(new Set(Object.values(approval.tools))).toEqual(new Set(['Block']));
  });

  it('keeps the settings when every tool is blocked and none is listed, and Done restores one', async () => {
    // muster hides blocked tools: the connector lists none.
    connectedWith([], {
      rule: 'Ask',
      tools: { add_comment: 'Block', create_issue: 'Block' },
    });

    await renderTestStep();
    expect(
      await screen.findByRole('radiogroup', { name: 'Rule for new tools' }),
    ).toBeInTheDocument();
    expect(chosen(pills('add_comment'))).toBe('Block');
    expect(chosen(pills('create_issue'))).toBe('Block');

    await userEvent.click(
      within(pills('add_comment')).getByRole('radio', { name: 'Ask' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
    expect(
      (setApprovalCalls()[0][1] as { approval: unknown }).approval,
    ).toEqual({
      rule: 'Ask',
      tools: { add_comment: 'Ask', create_issue: 'Block' },
    });
  });

  it('keeps the rule when a Block rule alone hides every tool, says why none is listed, and saves the changed rule', async () => {
    connectedWith([], { rule: 'Block' });

    await renderTestStep();
    const rule = await screen.findByRole('radiogroup', {
      name: 'Rule for new tools',
    });
    expect(chosen(rule)).toBe('Block');
    expect(
      screen.getByText(/Muster lists no tools for this connector right now/),
    ).toBeInTheDocument();

    await userEvent.click(within(rule).getByRole('radio', { name: 'Ask' }));
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
    expect(
      (setApprovalCalls()[0][1] as { approval: unknown }).approval,
    ).toEqual({ rule: 'Ask', tools: {} });
  });

  it('saves nothing when a Block rule alone is left unchanged', async () => {
    connectedWith([], { rule: 'Block' });

    await renderTestStep();
    await screen.findByRole('radiogroup', { name: 'Rule for new tools' });
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() =>
      expect(
        screen.queryByText(/^(Test the connection|Tool permissions)$/),
      ).not.toBeInTheDocument(),
    );
    expect(setApprovalCalls()).toHaveLength(0);
  });

  it('saves nothing when a reviewed connector is left unchanged', async () => {
    connectedWith(approvalTools({}, 'tool'), {
      rule: 'Allow',
      tools: {
        search_issues: 'Allow',
        get_issue: 'Allow',
        add_comment: 'Allow',
        create_issue: 'Allow',
      },
    });

    await renderTestStep();
    await screen.findByText('Everything runs.');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    await waitFor(() =>
      expect(
        screen.queryByText(/^(Test the connection|Tool permissions)$/),
      ).not.toBeInTheDocument(),
    );
    expect(setApprovalCalls()).toHaveLength(0);
  });

  describe('searching and filtering the tool settings', () => {
    const rows = () =>
      within(
        screen.getByRole('list', { name: 'Tool settings' }),
      ).queryAllByRole('listitem');

    async function openStep() {
      connectedWith(approvalTools());
      await renderTestStep();
      await screen.findByText('Everything runs.');
    }

    it('narrows the list by search and by what a tool does, and says what is hidden', async () => {
      await openStep();
      expect(rows()).toHaveLength(4);

      await userEvent.type(
        screen.getByRole('searchbox', { name: 'Search tools' }),
        'comment',
      );
      expect(rows()).toHaveLength(1);
      expect(screen.getByText('add_comment')).toBeInTheDocument();
      expect(
        screen.getByText(/3 of 4 tools are hidden by the search or filter/),
      ).toBeInTheDocument();

      await userEvent.clear(
        screen.getByRole('searchbox', { name: 'Search tools' }),
      );
      await userEvent.click(
        screen.getByRole('button', { name: /Filter by what it does/ }),
      );
      await userEvent.click(
        await screen.findByRole('option', { name: /Changes things/ }),
      );
      await userEvent.keyboard('{Escape}');
      expect(rows()).toHaveLength(2);
      expect(screen.getByText('create_issue')).toBeInTheDocument();
      expect(screen.queryByText('get_issue')).not.toBeInTheDocument();
    });

    it('never changes the settings of hidden tools: only the change made is saved over the rest', async () => {
      await openStep();
      await userEvent.type(
        screen.getByRole('searchbox', { name: 'Search tools' }),
        'comment',
      );
      await userEvent.click(
        within(pills('add_comment')).getByRole('radio', { name: 'Ask' }),
      );
      await userEvent.click(screen.getByRole('button', { name: 'Done' }));

      await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
      expect(setApprovalCalls()[0][1].approval).toEqual({
        rule: 'Allow',
        tools: {
          search_issues: 'Allow',
          get_issue: 'Allow',
          add_comment: 'Ask',
          create_issue: 'Allow',
        },
      });
    });

    it('applies a preset to all tools unfiltered, and to the shown ones only, with their count, when narrowed', async () => {
      await openStep();
      expect(screen.getByText('Start from')).toBeInTheDocument();

      await userEvent.type(
        screen.getByRole('searchbox', { name: 'Search tools' }),
        'issue',
      );
      // search_issues, get_issue, create_issue.
      expect(screen.getByText('Set the 3 shown tools to')).toBeInTheDocument();
      expect(
        screen.getByText(
          /Applies to the 3 shown only: the other 1 and the rule/,
        ),
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Ask all' }));
      expect(chosen(pills('get_issue'))).toBe('Ask');

      await userEvent.clear(
        screen.getByRole('searchbox', { name: 'Search tools' }),
      );
      expect(screen.getByText('Start from')).toBeInTheDocument();
      expect(chosen(pills('add_comment'))).toBe('Allow');
      expect(chosen(pills('create_issue'))).toBe('Ask');

      await userEvent.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
      expect(setApprovalCalls()[0][1].approval).toEqual({
        rule: 'Allow',
        tools: {
          search_issues: 'Ask',
          get_issue: 'Ask',
          add_comment: 'Allow',
          create_issue: 'Ask',
        },
      });
    });

    describe('by approval setting', () => {
      async function openReviewed() {
        connectedWith(approvalTools({}, 'tool'), {
          rule: 'Ask',
          tools: {
            search_issues: 'Allow',
            get_issue: 'Allow',
            add_comment: 'Ask',
            create_issue: 'Ask',
            delete_project: 'Block',
          },
        });
        await renderTestStep();
        await screen.findByText(
          'Your own settings. A preset fills every tool again.',
        );
      }

      async function pickApproval(option: RegExp) {
        await userEvent.click(
          screen.getByRole('button', { name: /Filter by approval/ }),
        );
        await userEvent.click(
          await screen.findByRole('option', { name: option }),
        );
        await userEvent.keyboard('{Escape}');
      }

      it('lists only the blocked tools when Block is picked, and offers the setting counts', async () => {
        await openReviewed();
        await userEvent.click(
          screen.getByRole('button', { name: /Filter by approval/ }),
        );
        expect(
          within(await screen.findByRole('listbox'))
            .getAllByRole('option')
            .map(option => option.textContent),
        ).toEqual(['Allow 2', 'Ask 2', 'Disable 1']);
        await userEvent.click(screen.getByRole('option', { name: /Disable/ }));
        await userEvent.keyboard('{Escape}');

        expect(rows()).toHaveLength(1);
        expect(screen.getByText('delete_project')).toBeInTheDocument();
        expect(
          screen.getByText(/4 of 5 tools are hidden by the search or filter/),
        ).toBeInTheDocument();
      });

      it('keeps a row listed, marked, when its setting is changed under a filter, until the filter changes', async () => {
        await openReviewed();
        await pickApproval(/Ask/);
        expect(rows()).toHaveLength(2);

        await userEvent.click(
          within(pills('add_comment')).getByRole('radio', { name: 'Allow' }),
        );
        expect(rows()).toHaveLength(2);
        expect(
          screen.getAllByText("Doesn't match the filter now"),
        ).toHaveLength(1);
        // The counts follow the pills.
        await userEvent.click(
          screen.getByRole('button', { name: /Filter by approval/ }),
        );
        expect(
          within(await screen.findByRole('listbox'))
            .getAllByRole('option')
            .map(option => option.textContent),
        ).toEqual(['Allow 3', 'Ask 1', 'Disable 1']);

        // Changing the filter lets the row go.
        await userEvent.click(screen.getByRole('option', { name: /Disable/ }));
        await userEvent.keyboard('{Escape}');
        expect(
          screen.queryByText("Doesn't match the filter now"),
        ).not.toBeInTheDocument();
        // Ask and Block now: create_issue and delete_project.
        expect(rows()).toHaveLength(2);
        expect(screen.queryByText('add_comment')).not.toBeInTheDocument();
      });

      it('applies a preset to the shown tools only, and saves the hidden ones as they were', async () => {
        await openReviewed();
        await pickApproval(/Ask/);
        expect(
          screen.getByText('Set the 2 shown tools to'),
        ).toBeInTheDocument();
        await userEvent.click(
          screen.getByRole('button', { name: 'Allow all' }),
        );
        // Both rows no longer match but stay, marked.
        expect(rows()).toHaveLength(2);
        expect(
          screen.getAllByText("Doesn't match the filter now"),
        ).toHaveLength(2);

        await userEvent.click(screen.getByRole('button', { name: 'Done' }));
        await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
        expect(setApprovalCalls()[0][1].approval.tools).toEqual({
          search_issues: 'Allow',
          get_issue: 'Allow',
          add_comment: 'Allow',
          create_issue: 'Allow',
          delete_project: 'Block',
        });
      });
    });

    it('offers the same search to a person who cannot change the settings', async () => {
      connectedWith(approvalTools({}, 'tool'), {
        tools: {
          search_issues: 'Allow',
          get_issue: 'Allow',
          add_comment: 'Allow',
          create_issue: 'Allow',
        },
      });
      withConnectorManager({ permissions: { updateConnector: false } });
      await renderEditTestStep(registered('jira'));
      await screen.findByText(/You don't have rights to change this connector/);

      await userEvent.type(
        screen.getByRole('searchbox', { name: 'Search tools' }),
        'comment',
      );
      expect(rows()).toHaveLength(1);
      expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    });
  });

  it('shows the settings read-only, with no controls and the right it needs, where connector-manager says the person may not change them', async () => {
    connectedWith(
      approvalTools({}, 'tool').map(t =>
        t.name === 'x_jira_create_issue'
          ? { ...t, approval: { setting: 'ask', source: 'tool' } }
          : t,
      ),
      {
        tools: {
          search_issues: 'Allow',
          get_issue: 'Allow',
          add_comment: 'Allow',
          create_issue: 'Ask',
        },
      },
    );

    withConnectorManager({ permissions: { updateConnector: false } });
    await renderEditTestStep(registered('jira'));

    expect(
      await screen.findByText(
        /needs the right to update MCP servers in the namespace agent-platform/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryAllByRole('radiogroup')).toHaveLength(0);
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    const createRow = screen
      .getByText('create_issue')
      .closest('[role="listitem"]') as HTMLElement;
    expect(within(createRow).getByText('Ask')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() =>
      expect(
        screen.queryByText(/^(Test the connection|Tool permissions)$/),
      ).not.toBeInTheDocument(),
    );
    expect(setApprovalCalls()).toHaveLength(0);
    expect(setConnectorApprovalCalls()).toHaveLength(0);
  });

  describe('saved through connector-manager', () => {
    /** The wiki in `namespace`, connected, its tools as muster lists them. */
    function wikiConnected(namespace = 'org-acme') {
      const wikiTools: ToolSummary[] = ['search', 'edit_page'].map(name => ({
        name: `x_${namespace}_wiki_${name}`,
        annotations: { readOnlyHint: name === 'search' },
        approval: { setting: 'allow', source: 'unreviewed' },
      }));
      listServers.mockResolvedValue({
        mcpServers: [
          {
            name: 'wiki',
            key: `${namespace}/wiki`,
            state: 'Connected',
            toolsCount: 2,
          },
        ],
        governance: 'trusted',
      });
      filterTools.mockResolvedValue({
        total: 2,
        filtered_count: 2,
        truncated: false,
        tools: wikiTools,
      });
    }

    describe.each([
      ['org-acme', { organization: 'acme' }],
      ['public-agents-acme', { organization: 'acme', public: true }],
      // One of the platform's Public connectors: by its name alone.
      ['public-agents', {}],
    ])('connector in %s', (namespace, place) => {
      it('saves at its place with only ifMatch on older versions', async () => {
        wikiConnected(namespace);
        withConnectorManager({
          permissions: { updateConnector: true },
          organizations: [ACME],
          answeredNamespace: namespace,
        });
        await renderEditTestStep(registered('wiki', namespace));

        await screen.findByText('Everything runs.');
        await userEvent.click(screen.getByRole('button', { name: 'Done' }));

        expect(
          await screen.findByText(
            `Connector page at /customize/connectors/example/-/${namespace}/wiki`,
          ),
        ).toBeInTheDocument();
        expect(setConnectorApprovalCalls()[0]).toEqual([
          'x_connector-manager_set_connector_approval',
          {
            name: 'wiki',
            ...place,
            approval: {
              rule: 'Allow',
              tools: { search: 'Allow', edit_page: 'Allow' },
            },
            ifMatch: '"e1"',
          },
          'example',
        ]);
        expect(setApprovalCalls()).toHaveLength(0);
      });
    });

    describe.each([true, false])(
      'with etag and ifMatch support set to %s',
      takesIfMatch => {
        it('sends only the fresh etag when supported', async () => {
          connectedWith(approvalTools());
          let etag = '"opened"';
          const permissions = { updateConnector: true };
          withConnectorManager({
            permissions,
            takesEtag: true,
            takesIfMatch,
            getConnector: async () => ({
              name: 'jira',
              namespace: 'agent-platform',
              spec: {},
              permissions,
              etag,
            }),
          });
          await renderEditTestStep(registered('jira'));

          await screen.findByText('Everything runs.');
          etag = '"changed-before-save"';
          await userEvent.click(screen.getByRole('button', { name: 'Done' }));

          await waitFor(() =>
            expect(setConnectorApprovalCalls()).toHaveLength(1),
          );
          expect(setConnectorApprovalCalls()[0][1]).toMatchObject({
            name: 'jira',
            etag: '"changed-before-save"',
          });
          expect(setConnectorApprovalCalls()[0][1]).not.toHaveProperty(
            'ifMatch',
          );
          expect(setConnectorApprovalCalls()[0][1]).not.toHaveProperty(
            'organization',
          );
          expect(setApprovalCalls()).toHaveLength(0);
        });
      },
    );

    it('omits both version arguments when neither is declared', async () => {
      connectedWith(approvalTools());
      withConnectorManager({
        permissions: { updateConnector: true },
        takesIfMatch: false,
      });
      await renderEditTestStep(registered('jira'));
      await screen.findByText('Everything runs.');
      await userEvent.click(screen.getByRole('button', { name: 'Done' }));

      await waitFor(() => expect(setConnectorApprovalCalls()).toHaveLength(1));
      const args = setConnectorApprovalCalls()[0][1];
      expect(args).not.toHaveProperty('etag');
      expect(args).not.toHaveProperty('ifMatch');
    });

    it("offers the settings where connector-manager does not know the person's rights, and says a refused save needs the right, sending it nowhere else", async () => {
      connectedWith(approvalTools());
      withConnectorManager({
        permissions: {},
        setApproval: () =>
          Promise.reject(
            new Error(
              'forbidden: you may not update connectors (mcpservers.muster.giantswarm.io) in namespace agent-platform',
            ),
          ),
      });
      await renderEditTestStep(registered('jira'));

      await screen.findByText('Everything runs.');
      await userEvent.click(screen.getByRole('button', { name: 'Done' }));

      expect(
        await screen.findByText(
          /so nothing was saved: that needs the right to update MCP servers in the namespace agent-platform/,
        ),
      ).toBeInTheDocument();
      expect(setConnectorApprovalCalls()).toHaveLength(1);
      expect(setApprovalCalls()).toHaveLength(0);
    });

    describe.each(['conflict', 'precondition_failed'])('on %s', code => {
      it('shows the changed settings warning for a stale connector', async () => {
        connectedWith(approvalTools());
        withConnectorManager({
          permissions: { updateConnector: true },
          takesEtag: code === 'conflict',
          setApproval: () =>
            Promise.reject(
              new Error(
                `${code}: connector agent-platform/jira has changed since you read it`,
              ),
            ),
        });
        await renderEditTestStep(registered('jira'));

        await screen.findByText('Everything runs.');
        await userEvent.click(screen.getByRole('button', { name: 'Done' }));

        expect(
          await screen.findByText('The tool settings changed meanwhile'),
        ).toBeInTheDocument();
        expect(screen.getByText('Tool permissions')).toBeInTheDocument();
      });
    });

    it.each([
      [
        'where connector-manager is not used',
        () => {},
        /organization's namespace, where it is changed/,
      ],
      [
        "where its organization is none of the person's",
        () =>
          withConnectorManager({
            permissions: { updateConnector: true },
            organizations: [],
          }),
        /can't find the organization of the namespace org-acme/,
      ],
    ])(
      "keeps an organization's connector's settings closed %s, saying why",
      async (_case, setup, reason) => {
        wikiConnected();
        setup();
        await renderEditTestStep(registered('wiki', 'org-acme'));

        expect(
          await screen.findByText(
            "This connector's tool settings can't be changed here",
          ),
        ).toBeInTheDocument();
        expect(screen.getByText(reason)).toBeInTheDocument();
        expect(screen.queryByRole('radio')).not.toBeInTheDocument();
      },
    );

    it('waits for the session before saying why the settings are closed', async () => {
      mockSessionPending = true;
      wikiConnected();
      await renderEditTestStep(registered('wiki', 'org-acme'));

      expect(
        await screen.findByText('Reading the connector…'),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(
          "This connector's tool settings can't be changed here",
        ),
      ).not.toBeInTheDocument();
    });

    it('shows the settings read-only while connector-manager is asked about the rights', async () => {
      connectedWith(approvalTools());
      withConnectorManager({
        permissions: { updateConnector: true },
        getConnector: () => new Promise(() => {}),
      });
      await renderEditTestStep(registered('jira'));

      expect(
        await screen.findByText('Reading the tool settings…'),
      ).toBeInTheDocument();
      expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    });

    it('writes nothing where connector-manager reads another connector than the one shown', async () => {
      wikiConnected();
      // As one older than 0.3.0 does: the place ignored, muster's namespace.
      withConnectorManager({
        permissions: { updateConnector: true },
        organizations: [ACME],
        answeredNamespace: 'agent-platform',
      });
      await renderEditTestStep(registered('wiki', 'org-acme'));

      await screen.findByText('Everything runs.');
      await userEvent.click(screen.getByRole('button', { name: 'Done' }));

      expect(
        await screen.findByText(
          /read the connector agent-platform\/wiki, not org-acme\/wiki, so nothing was saved/,
        ),
      ).toBeInTheDocument();
      expect(setConnectorApprovalCalls()).toHaveLength(0);
      expect(setApprovalCalls()).toHaveLength(0);
    });

    /**
     * acme's wiki and muster's own wiki, both connected, their tools of the
     * same names, both listed unless `listed` says otherwise.
     */
    function twoWikis() {
      const tools = (prefix: string): ToolSummary[] =>
        ['search', 'edit_page'].map(name => ({
          name: `${prefix}_${name}`,
          annotations: { readOnlyHint: name === 'search' },
          approval: { setting: 'allow', source: 'unreviewed' },
        }));
      listServers.mockResolvedValue({
        mcpServers: [
          {
            name: 'wiki',
            key: 'org-acme/wiki',
            state: 'Connected',
            toolsCount: 2,
          },
          { name: 'wiki', state: 'Connected', toolsCount: 2 },
        ],
        governance: 'trusted',
      });
      filterTools.mockImplementation(({ pattern }: { pattern: string }) =>
        Promise.resolve({
          total: 2,
          filtered_count: 2,
          truncated: false,
          tools: tools(pattern.replace(/_\*$/, '')),
        }),
      );
      withConnectorManager({
        permissions: { updateConnector: true },
        organizations: [ACME],
      });
    }

    /** What muster's reads answer now, as after a write elsewhere. */
    const refresh = () =>
      act(() => queryClient.invalidateQueries({ queryKey: ['muster'] }));

    async function changeEditPage() {
      await renderEditTestStep(registered('wiki', 'org-acme'));
      mockMcpServers = [registered('wiki', 'org-acme'), registered('wiki')];
      await screen.findByText('Everything runs.');
      await userEvent.click(
        within(pills('edit_page')).getByRole('radio', { name: 'Ask' }),
      );
    }

    it('keeps a changed draft where connector-manager stops taking the place, never saving it through muster', async () => {
      twoWikis();
      await changeEditPage();

      // As connector-manager 0.2.x describes it: no organization.
      const plain = describeTool.getMockImplementation()!;
      describeTool.mockImplementation((name: string) =>
        name === 'x_connector-manager_get_connector'
          ? Promise.resolve({
              name,
              inputSchema: { properties: { name: { type: 'string' } } },
            })
          : plain(name),
      );
      await refresh();
      expect(
        await screen.findByText(
          /saved through connector-manager, which is not available on example now/,
        ),
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Done' }));

      expect(
        await screen.findByText('The tool settings were not saved'),
      ).toBeInTheDocument();
      expect(screen.queryByText(/^Connector page at/)).not.toBeInTheDocument();
      expect(setConnectorApprovalCalls()).toHaveLength(0);
      expect(setApprovalCalls()).toHaveLength(0);
    });

    it("keeps a changed draft while an organization's connector is not listed, and saves it once it is again", async () => {
      twoWikis();
      await changeEditPage();

      // It goes; muster's own connector of the same name stays.
      mockMcpServers = [registered('wiki')];
      await refresh();
      expect(
        await screen.findByText(/This connector is not listed on example now/),
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Done' }));
      expect(
        await screen.findByText('The tool settings were not saved'),
      ).toBeInTheDocument();
      expect(setConnectorApprovalCalls()).toHaveLength(0);
      expect(setApprovalCalls()).toHaveLength(0);

      // It is back: the change made before is still there.
      mockMcpServers = [registered('wiki', 'org-acme'), registered('wiki')];
      await refresh();
      await waitFor(() => expect(chosen(pills('edit_page'))).toBe('Ask'));
      await userEvent.click(screen.getByRole('button', { name: 'Done' }));

      expect(
        await screen.findByText(
          'Connector page at /customize/connectors/example/-/org-acme/wiki',
        ),
      ).toBeInTheDocument();
      expect(setConnectorApprovalCalls()).toHaveLength(1);
      expect(setConnectorApprovalCalls()[0][1]).toMatchObject({
        name: 'wiki',
        organization: 'acme',
        approval: { tools: { search: 'Allow', edit_page: 'Ask' } },
      });
      expect(setApprovalCalls()).toHaveLength(0);
    });
  });

  it("checks muster's own connector's settings, not an organization's of the same name, before saving", async () => {
    listServers.mockResolvedValue({
      mcpServers: [
        {
          name: 'jira',
          key: 'org-acme/jira',
          state: 'Connected',
          toolsCount: 4,
          approval: { rule: 'Block' },
        },
        { name: 'jira', state: 'Connected', toolsCount: 4 },
      ],
      governance: 'trusted',
    });
    filterTools.mockResolvedValue({
      total: 4,
      filtered_count: 4,
      truncated: false,
      tools: approvalTools(),
    });

    await renderTestStep();
    await screen.findByText('Everything runs.');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
    expect(
      screen.queryByText('The tool settings changed meanwhile'),
    ).not.toBeInTheDocument();
  });

  it("writes nothing while muster lists only an organization's connector of the same name, and keeps the change until its own is back", async () => {
    connectedWith(approvalTools(), undefined, 7);

    await renderTestStep();
    await screen.findByText('Everything runs.');
    await userEvent.click(
      within(pills('add_comment')).getByRole('radio', { name: 'Ask' }),
    );
    // muster's own jira goes; acme's of the same name stays.
    listServers.mockResolvedValue({
      mcpServers: [
        {
          name: 'jira',
          key: 'org-acme/jira',
          state: 'Connected',
          toolsCount: 4,
          approval: { rule: 'Block' },
        },
      ],
      governance: 'trusted',
    });
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(
      await screen.findByText('The tool settings were not saved'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/does not list the connector jira/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('The tool settings changed meanwhile'),
    ).not.toBeInTheDocument();
    expect(setApprovalCalls()).toHaveLength(0);
    expect(chosen(pills('add_comment'))).toBe('Ask');

    // It is back: the change made before is saved.
    connectedWith(approvalTools(), undefined, 7);
    await act(() => queryClient.invalidateQueries({ queryKey: ['muster'] }));
    await waitFor(() => expect(chosen(pills('add_comment'))).toBe('Ask'));
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    await waitFor(() => expect(setApprovalCalls()).toHaveLength(1));
    expect(setApprovalCalls()[0][1]).toMatchObject({
      name: 'jira',
      expectedGeneration: 7,
      approval: { tools: { add_comment: 'Ask' } },
    });
  });

  it('writes nothing while muster lists no connector at all', async () => {
    connectedWith(approvalTools());

    await renderTestStep();
    await screen.findByText('Everything runs.');
    listServers.mockResolvedValue({ mcpServers: [], governance: 'trusted' });
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(
      await screen.findByText(/does not list the connector jira/),
    ).toBeInTheDocument();
    expect(setApprovalCalls()).toHaveLength(0);
  });

  it('says so when muster cannot read the settings, and offers nothing to change', async () => {
    connectedWith(approvalTools({}, 'unavailable'));

    await renderTestStep();

    expect(
      await screen.findByText("The tool settings can't be read"),
    ).toBeInTheDocument();
    // In muster's terms: the tools report Ask, and calls do not run.
    expect(
      screen.getByText(/reports every tool as Ask and does not run them/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Done saves nothing here/)).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it("describes each option by its setting's line in the legend", async () => {
    connectedWith(approvalTools());

    await renderTestStep();
    await screen.findByText('Everything runs.');

    expect(
      within(pills('add_comment')).getByRole('radio', { name: 'Allow' }),
    ).toHaveAccessibleDescription('Runs without asking.');
    expect(
      within(pills('add_comment')).getByRole('radio', { name: 'Disable' }),
    ).toHaveAccessibleDescription('Not usable by anyone.');
  });

  it('warns with the reason where approvals cannot be answered, and keeps the settings', async () => {
    connectedWith(
      approvalTools({
        approval: {
          setting: 'ask',
          source: 'connector',
          unavailable: "muster's shared store is not on Valkey",
        },
      }),
    );

    await renderTestStep();

    expect(
      await screen.findByText("Approvals can't be answered right now"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/shared store is not on Valkey/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("The tool settings can't be read"),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('radio').length).toBeGreaterThan(0);
  });

  it('keeps the person on the step with the reason when the save fails, and saves on the next Done', async () => {
    connectedWith(approvalTools());
    callTool.mockImplementation((name: string) =>
      name === 'core_mcpserver_set_approval'
        ? Promise.reject(
            new Error(
              'mcpservers.muster.giantswarm.io "jira" is forbidden: User "dev@lab.local" cannot update resource "mcpservers" in API group "muster.giantswarm.io" in the namespace "muster"',
            ),
          )
        : Promise.resolve({}),
    );

    await renderTestStep();
    await screen.findByText('Everything runs.');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(
      await screen.findByText('The tool settings were not saved'),
    ).toBeInTheDocument();
    // Said plainly, not as the apiserver's words.
    expect(
      screen.getByText(
        /so nothing was saved: that needs the right to update MCP servers in the namespace agent-platform/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Tool permissions')).toBeInTheDocument();

    callTool.mockResolvedValue({});
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() =>
      expect(
        screen.queryByText(/^(Test the connection|Tool permissions)$/),
      ).not.toBeInTheDocument(),
    );
    expect(setApprovalCalls()).toHaveLength(2);
  });

  it('keeps the reason of a save refused for another cause, forbidden or not, as muster gave it', async () => {
    connectedWith(approvalTools());
    callTool.mockImplementation((name: string) =>
      name === 'core_mcpserver_set_approval'
        ? Promise.reject(
            new Error(
              'spec.approval is forbidden: approval settings need muster 5.66 or later',
            ),
          )
        : Promise.resolve({}),
    );

    await renderTestStep();
    await screen.findByText('Everything runs.');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(
      await screen.findByText(/approval settings need muster 5\.66 or later/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/don't have rights/)).toBeNull();
    expect(
      screen.getByText(/Nothing changed; press Done to try again/),
    ).toBeInTheDocument();
  });

  it('shows the settings as they are where muster cannot save them yet', async () => {
    connectedWith(approvalTools());
    describeTool.mockImplementation((name: string) =>
      name === 'core_mcpserver_set_approval'
        ? Promise.reject(new Error('tool not found'))
        : Promise.resolve({
            name,
            inputSchema: { properties: { displayName: { type: 'string' } } },
          }),
    );

    await renderTestStep();

    expect(
      await screen.findByText(/can't save tool settings from the portal yet/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('offers no settings while the connector lists no tools, and Done saves nothing', async () => {
    connectedWith([]);

    await renderTestStep();

    expect(
      await screen.findByText(/No tools reported yet/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Tool settings' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() =>
      expect(
        screen.queryByText(/^(Test the connection|Tool permissions)$/),
      ).not.toBeInTheDocument(),
    );
    expect(setApprovalCalls()).toHaveLength(0);
  });
});

describe('toolCountsLine', () => {
  it('counts reads and changes, defaulting unannotated tools to "changes"', () => {
    expect(toolCountsLine(TOOLS)).toBe(
      '8 tools — 5 that read and 3 that change things',
    );
    expect(toolCountsLine([tool('get_issue', true)])).toBe(
      '1 tool — 1 that read and 0 that change things',
    );
  });
});
