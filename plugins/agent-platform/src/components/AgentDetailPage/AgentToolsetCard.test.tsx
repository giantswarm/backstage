import { renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import {
  MCPServer,
  musterApiRef,
  TOOL_GROUP_LABEL,
  type FilterToolsOptions,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  Agent,
  RemoteMCPServer,
} from '@giantswarm/backstage-plugin-kubernetes-react';

import { agentsRouteRef } from '../../routes';
import { buildResourceErrors } from '../resourceErrorFixtures';
import { AgentToolsetCard } from './AgentToolsetCard';
import {
  ExternalUrlConsentManager,
  externalUrlConsentApiRef,
} from '@giantswarm/backstage-plugin-ui-react';

const mockUseResources = jest.fn();
jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-kubernetes-react'),
  useResources: (...args: unknown[]) => mockUseResources(...args),
}));

// agent-manager's get_info: whether the installation binds the toolset to each
// session at its start (capabilities.toolsetBound).
const mockUseAgentManagerInfo = jest.fn();
jest.mock('../../hooks/useAgentManager', () => ({
  ...jest.requireActual('../../hooks/useAgentManager'),
  useAgentManagerInfo: (...args: unknown[]) => mockUseAgentManagerInfo(...args),
}));

// The organization directory the plugin's routes mount; none by default, as
// a page outside it reads. A test sets what agent-manager names.
let mockDirectory: Record<string, unknown> | undefined;
jest.mock('../OrganizationDirectoryProvider', () => {
  const actual = jest.requireActual('../OrganizationDirectoryProvider');
  return {
    ...actual,
    useOrganizationDirectory: () => ({
      ...actual.useOrganizationDirectory(),
      ...mockDirectory,
    }),
  };
});

function managerInfo(toolsetBound?: boolean) {
  mockUseAgentManagerInfo.mockReturnValue({
    info:
      toolsetBound === undefined
        ? undefined
        : { capabilities: { toolsetBound } },
    isLoading: false,
    error: null,
  });
}

function mcpServer(
  name: string,
  spec: Record<string, unknown>,
  labels: Record<string, string> = {},
  state = 'Connected',
) {
  return new MCPServer(
    {
      apiVersion: 'muster.giantswarm.io/v1alpha1',
      kind: 'MCPServer',
      metadata: { name, namespace: 'agent-platform', labels },
      spec: { type: 'streamable-http', ...spec },
      status: { state },
    } as never,
    'gazelle',
  );
}

const SERVER_CRS = [
  mcpServer(
    'kubernetes-gazelle',
    { family: { name: 'kubernetes', instanceArg: 'management_cluster' } },
    { [TOOL_GROUP_LABEL]: 'infrastructure' },
  ),
  mcpServer('pro', { auth: { type: 'oauth' } }, {}, 'Auth Required'),
];

type ToolEntry = {
  mcpServer: { name: string };
};

function makeAgent(tools: ToolEntry[]) {
  return new Agent(
    {
      apiVersion: 'api.kagent.dev/v1alpha3',
      kind: 'Agent',
      metadata: { name: 'pr-reviewer', namespace: 'kagent' },
      spec: {
        harnessRef: { name: 'kagent' },
        template: {
          modelConfig: { name: 'opus' },
          tools: tools.map(tool => ({
            mcp: {
              server: { kind: 'RemoteMCPServer', name: tool.mcpServer.name },
            },
          })),
        },
      },
    } as never,
    'gazelle',
  );
}

// The gateway binding: the per-agent carrier RemoteMCPServer, named after the
// agent, which carries the toolset header (or not).
const GATEWAY = { name: 'pr-reviewer' };

/** The carrier in the agent's namespace, with the header when a toolset is given. */
function carrier(toolset?: string) {
  return new RemoteMCPServer(
    {
      apiVersion: 'api.kagent.dev/v1alpha3',
      kind: 'RemoteMCPServer',
      metadata: { name: 'pr-reviewer', namespace: 'kagent' },
      spec: {
        description: 'gateway',
        url: 'http://muster.agent-platform.svc.cluster.local:8090/mcp',
        headersFrom: toolset
          ? [{ name: 'X-Muster-Toolset', value: toolset }]
          : undefined,
      },
    } as never,
    'gazelle',
  );
}

// What the RemoteMCPServer read returns for the agent's namespace; the carrier
// without a header by default (implicit full access when bound).
let CARRIERS: RemoteMCPServer[] = [carrier()];

function withToolset(toolset: string) {
  CARRIERS = [carrier(toolset)];
  return makeAgent([{ mcpServer: GATEWAY }]);
}

const RESOLVED = [
  {
    name: 'x_kubernetes_get_pods',
    summary: 'List pods',
    server: 'kubernetes',
    kind: 'tool' as const,
    annotations: { readOnlyHint: true },
  },
  {
    name: 'workflow_incident-triage',
    kind: 'workflow' as const,
    annotations: { readOnlyHint: true },
  },
];

function makeApi(
  answer: (options: FilterToolsOptions) => unknown,
  signedInToPro = false,
) {
  const filterTools = jest.fn(async (options: FilterToolsOptions = {}) =>
    answer(options),
  );
  return {
    api: {
      filterTools,
      listTools: async () => ({
        tools: RESOLVED,
        servers_requiring_auth: signedInToPro
          ? []
          : [
              {
                name: 'pro',
                status: 'auth_required',
                auth_tool: 'core_auth_login',
              },
            ],
      }),
      getAuthStatus: async () => ({
        servers: [
          {
            name: 'pro',
            status: 'auth_required',
            auth_tool: 'core_auth_login',
          },
        ],
      }),
      listConnectorNames: jest.fn(async () => ({
        servers: [{ name: 'pro', displayName: 'Pro Search' }],
      })),
      signInServer: jest.fn(),
      signOutServer: jest.fn(),
    } as unknown as MusterApi,
    filterTools,
  };
}

const resolvedAnswer =
  (unmatched: string[] = []) =>
  (options: FilterToolsOptions) => ({
    total: RESOLVED.length,
    filtered_count: RESOLVED.length,
    truncated: false,
    tools: RESOLVED,
    toolset: options.toolset,
    toolset_unmatched: unmatched,
  });

/** One cluster's query, in the state a test needs it in. */
function query(
  state: Partial<Record<'isSuccess' | 'isError' | 'isPaused', boolean>>,
) {
  return [
    {
      cluster: 'gazelle',
      query: { isSuccess: false, isError: false, isPaused: false, ...state },
    },
  ];
}

/**
 * The read answered with a list. The card waits on the query's own terminal
 * state, not on `isLoading` and not on `errors`.
 */
const ANSWERED = query({ isSuccess: true });

/** How the RemoteMCPServer read answers, when a test needs it unsettled or failed. */
type CarrierRead = {
  resources?: unknown[];
  isLoading?: boolean;
  errors?: unknown[];
  queries?: unknown[];
};

async function renderCard(
  agent: Agent,
  api?: MusterApi,
  carrierRead: CarrierRead = {},
  serverCrs: MCPServer[] = SERVER_CRS,
) {
  mockUseResources.mockImplementation(
    (_clusters: unknown, ResourceClass: unknown) =>
      ResourceClass === RemoteMCPServer
        ? {
            resources: CARRIERS,
            isLoading: false,
            errors: [],
            queries: ANSWERED,
            ...carrierRead,
          }
        : {
            resources: serverCrs,
            isLoading: false,
            errors: [],
            queries: ANSWERED,
          },
  );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const tree = (
    <QueryClientProvider client={queryClient}>
      <AgentToolsetCard agent={agent} />
    </QueryClientProvider>
  );
  return renderInTestApp(
    api ? (
      <TestApiProvider
        apis={[
          [musterApiRef, api],
          [externalUrlConsentApiRef, new ExternalUrlConsentManager(jest.fn())],
        ]}
      >
        {tree}
      </TestApiProvider>
    ) : (
      tree
    ),
    { mountedRoutes: { '/customize/agents': agentsRouteRef } },
  );
}

const card = () =>
  screen
    .getByRole('heading', { name: 'Toolset' })
    .closest('article, div, section')!.parentElement as HTMLElement;

describe('AgentToolsetCard', () => {
  beforeEach(() => {
    mockDirectory = undefined;
    mockUseResources.mockReset();
    managerInfo();
    CARRIERS = [carrier()];
  });

  it('says the toolset is bound to each session where agent-manager binds it', async () => {
    managerInfo(true);
    const { api } = makeApi(resolvedAnswer());
    await renderCard(withToolset('preset:read-only'), api);

    expect(
      screen.getByText(
        'Bound to each session at its start. A change applies to new sessions.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Composition, not authorization: never more than your own access.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/omits the header/)).not.toBeInTheDocument();
    expect(mockUseAgentManagerInfo).toHaveBeenCalledWith('gazelle');
  });

  it.each([
    ['reports it unbound', false],
    ['has not answered', undefined],
  ])(
    'says the toolset is declared, with the header caveat, where agent-manager %s',
    async (_case, toolsetBound) => {
      managerInfo(toolsetBound);
      const { api } = makeApi(resolvedAnswer());
      await renderCard(withToolset('preset:read-only'), api);

      expect(
        screen.getByText(
          /^Declared: the agent sends it as the X-Muster-Toolset header, and a process in its sandbox that omits the header is not held to it\.$/,
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/Bound to each session/),
      ).not.toBeInTheDocument();
    },
  );

  it('keeps the implicit full access label as it is where the toolset is bound', async () => {
    managerInfo(true);
    const { api } = makeApi(resolvedAnswer());
    await renderCard(makeAgent([{ mcpServer: GATEWAY }]), api);

    expect(screen.getByText('Implicit full access')).toBeInTheDocument();
    expect(screen.queryByText(/Bound to each session/)).not.toBeInTheDocument();
  });

  it('says it is reading while the carrier read has not answered', async () => {
    await renderCard(makeAgent([{ mcpServer: GATEWAY }]), undefined, {
      resources: [],
      isLoading: true,
      queries: query({}),
    });

    // The flash this guards against: an unanswered read is not evidence that
    // the carrier cannot be read.
    expect(screen.queryByText('Toolset not readable')).not.toBeInTheDocument();
    expect(
      await screen.findByRole('progressbar', {
        name: "Reading the agent's toolset…",
      }),
    ).toBeInTheDocument();
  });

  it('says the carriers could not be read when the read failed', async () => {
    await renderCard(makeAgent([{ mcpServer: GATEWAY }]), undefined, {
      resources: [],
      errors: buildResourceErrors({ failed: ['gazelle'] }),
      queries: query({ isError: true }),
    });

    expect(screen.getByText('Toolset not readable')).toBeInTheDocument();
    expect(
      screen.getByText(/RemoteMCPServers in kagent on gazelle/),
    ).toBeInTheDocument();
  });

  it('says the toolset is not shown, not missing, where its header is sourced', async () => {
    const sourced = new RemoteMCPServer(
      {
        apiVersion: 'api.kagent.dev/v1alpha3',
        kind: 'RemoteMCPServer',
        metadata: { name: 'pr-reviewer', namespace: 'kagent' },
        spec: {
          description: 'gateway',
          url: 'http://muster.agent-platform.svc.cluster.local:8090/mcp',
          headersFrom: [
            {
              name: 'X-Muster-Toolset',
              valueFrom: {
                type: 'ConfigMap',
                name: 'agent-tools',
                key: 'toolset',
              },
            },
          ],
        },
      } as never,
      'gazelle',
    );
    await renderCard(makeAgent([{ mcpServer: GATEWAY }]), undefined, {
      resources: [sourced],
    });

    expect(screen.getByText('Toolset not shown')).toBeInTheDocument();
    expect(screen.getByText(/from a ConfigMap or Secret/)).toBeInTheDocument();
    expect(
      screen.queryByText('Gateway server missing'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Implicit full access')).not.toBeInTheDocument();
  });

  it('names the gateway server as missing when the read answered without it', async () => {
    await renderCard(makeAgent([{ mcpServer: GATEWAY }]), undefined, {
      resources: [],
    });

    expect(screen.getByText('Gateway server missing')).toBeInTheDocument();
    expect(
      screen.getByText(/which does not exist in kagent/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Toolset not readable')).not.toBeInTheDocument();
  });

  // The page shows the card for an agent with tools only (`toolsetHasTools`);
  // for one without, it draws nothing rather than a second "No tools".
  it('draws nothing for an agent without a gateway entry, without waiting for the read', async () => {
    await renderCard(
      makeAgent([{ mcpServer: { name: 'grafana' } }]),
      undefined,
      {
        resources: [],
        isLoading: true,
        queries: query({}),
      },
    );

    expect(screen.queryByText('Toolset')).not.toBeInTheDocument();
    expect(screen.queryByTestId('progress')).not.toBeInTheDocument();
  });

  it('labels an agent without a toolset as implicit full access', async () => {
    const { api, filterTools } = makeApi(resolvedAnswer());
    await renderCard(makeAgent([{ mcpServer: GATEWAY }]), api);

    expect(screen.getByText('Implicit full access')).toBeInTheDocument();
    expect(screen.getByText(/No toolset declared/)).toBeInTheDocument();
    // Nothing to resolve.
    expect(filterTools).not.toHaveBeenCalled();
  });

  it('draws nothing for the none preset, without asking muster', async () => {
    const { api, filterTools } = makeApi(resolvedAnswer());
    await renderCard(withToolset('preset:none'), api);

    expect(screen.queryByText('Toolset')).not.toBeInTheDocument();
    expect(filterTools).not.toHaveBeenCalled();
  });

  it('labels the full preset loudly as full gateway access', async () => {
    const { api } = makeApi(resolvedAnswer());
    await renderCard(withToolset('preset:full'), api);

    expect(screen.getByText('Full gateway access')).toBeInTheDocument();
    expect(screen.getByText(/platform tools included/)).toBeInTheDocument();
  });

  it("names a public namespace's server by its organization's display name, with the Public badge", async () => {
    // agent-manager names `shared-zz9` the public namespace of `quince`; its
    // name says nothing of it.
    mockDirectory = {
      publicOwnerOf: (installation: string, namespace: string) =>
        installation === 'gazelle' && namespace === 'shared-zz9'
          ? { organization: 'quince', displayName: 'Quince', member: false }
          : undefined,
    };
    const { api } = makeApi(resolvedAnswer());
    await renderCard(
      withToolset('server:shared-zz9/wiki,server:agents-acme/wiki'),
      api,
    );

    const declared = screen.getByRole('list', { name: 'Declared toolset' });
    const [shared, own] = within(declared).getAllByRole('listitem');
    expect(shared).toHaveTextContent(
      'server:shared-zz9/wiki · Owner: Quince Public',
    );
    expect(
      within(shared).getByRole('button', { name: 'What Public means' }),
    ).toBeInTheDocument();
    expect(own.textContent).toBe('server:agents-acme/wiki');
  });

  it('shows the declared selectors and what they resolve to for the viewer, per group', async () => {
    const { api, filterTools } = makeApi(resolvedAnswer());
    await renderCard(
      withToolset('preset:read-only,workflow:incident-triage'),
      api,
    );

    const declared = screen.getByRole('list', { name: 'Declared toolset' });
    expect(
      within(declared)
        .getAllByRole('listitem')
        .map(item => item.textContent),
    ).toEqual(['Read-only tools', 'workflow:incident-triage']);
    expect(within(declared).getByTitle('preset:read-only')).toHaveTextContent(
      'Read-only tools',
    );

    expect(
      await screen.findByText('x_kubernetes_get_pods'),
    ).toBeInTheDocument();
    // The groups are the resolved list's own disclosures, headed by their
    // counts; a resolution this short opens itself.
    expect(
      screen.getByRole('button', {
        name: 'Infrastructure — 1 connector with 1 tool',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Workflows — 1 workflow' }),
    ).toBeInTheDocument();
    // h3, matching the level bui gives every disclosure heading below it —
    // an h4 here would put the section beneath its own contents in the
    // document outline.
    expect(
      screen.getByRole('heading', {
        name: 'Resolves to, for you (2)',
        level: 3,
      }),
    ).toBeInTheDocument();
    expect(filterTools).toHaveBeenCalledWith(
      expect.objectContaining({
        installation: 'gazelle',
        toolset: ['preset:read-only', 'workflow:incident-triage'],
      }),
    );
    // Never the forbidden vocabulary.
    expect(card().textContent).not.toMatch(/restricted|enforced|permission/i);
  });

  it('marks selectors that match nothing for the viewer', async () => {
    const { api } = makeApi(resolvedAnswer(['tool:x_gone_away']));
    await renderCard(withToolset('preset:read-only,tool:x_gone_away'), api);

    expect(
      await screen.findByText('Some selectors match nothing for you'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('tool:x_gone_away (matches nothing for you)'),
    ).toBeInTheDocument();
  });

  it('offers the sign-in for a server the viewer has not authenticated with', async () => {
    const { api } = makeApi(resolvedAnswer(['server:pro']));
    await renderCard(withToolset('preset:read-only,server:pro'), api);

    expect(
      await screen.findByText("Sign in to see these connectors' tools"),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    // By the MCPServer's label, as the rest of the card names it, not by
    // the display name muster answers ("Pro Search"), whose names the card
    // reads only for muster's key of each server.
    expect(
      screen.getByText(
        'pro — in the toolset, but you are not signed in to them: their tools are missing below, and the agent cannot reach them through you.',
      ),
    ).toBeInTheDocument();
  });

  // A viewer who cannot read the MCPServer: muster-backend names it.
  it('names a connector whose MCPServer the viewer cannot read as muster does', async () => {
    const { api } = makeApi(resolvedAnswer(['server:pro']));
    await renderCard(
      withToolset('preset:read-only,server:pro'),
      api,
      {},
      SERVER_CRS.filter(server => server.getName() !== 'pro'),
    );

    expect(
      await screen.findByText(
        'Pro Search — in the toolset, but you are not signed in to them: their tools are missing below, and the agent cannot reach them through you.',
      ),
    ).toBeInTheDocument();
  });

  it("shows muster's error when the toolset names a preset the installation does not define", async () => {
    const { api } = makeApi(() => {
      throw new Error(
        'toolset [preset:legacy] names unknown preset "legacy"; known presets: read-only, none, full',
      );
    });
    await renderCard(withToolset('preset:legacy'), api);

    expect(
      await screen.findByText(
        'The toolset names a preset this environment does not define',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/unknown preset "legacy"/)).toBeInTheDocument();
  });

  it('says so when this muster does not evaluate toolsets yet', async () => {
    const { api } = makeApi(() => ({
      total: 2,
      filtered_count: 2,
      truncated: false,
      tools: RESOLVED,
    }));
    await renderCard(withToolset('preset:read-only'), api);

    expect(
      await screen.findByText(
        "This environment's muster does not evaluate toolsets yet",
      ),
    ).toBeInTheDocument();
  });

  it('shows the declaration without a resolution where the muster plugin is not installed', async () => {
    await renderCard(withToolset('preset:read-only,server:pro'));

    expect(screen.getByText('Read-only tools')).toBeInTheDocument();
    expect(
      screen.getByText('Resolution not available in this portal'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Sign in' }),
    ).not.toBeInTheDocument();
  });
});
