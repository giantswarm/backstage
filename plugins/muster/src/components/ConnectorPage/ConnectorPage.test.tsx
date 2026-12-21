import { ReactElement } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import {
  DateTimeZoneProvider,
  formatLocalDateFull,
  getRelativeDate,
  PageHeaderActionsProvider,
  ShellScopeProvider,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  mockPhoneLayout,
  type MockedLayout,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';
import { stubImageLoad } from '../../__testUtils__/stubImageLoad';
import {
  customizeExternalRouteRef,
  mcpServersRouteRef,
  usageConnectorsExternalRouteRef,
} from '../../routes';
import { ConnectorPage } from './ConnectorPage';
import {
  ExternalUrlConsentManager,
  externalUrlConsentApiRef,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  musterApiRef,
  MANAGEMENT_CLUSTER_LABEL,
  MCPServer,
  TOOL_GROUP_LABEL,
  useConnectorPageTarget,
} from '@giantswarm/backstage-plugin-muster-react';

jest.mock('@giantswarm/backstage-plugin-flux-react', () => ({
  useGitOpsSource: () => ({ isLoading: false }),
  GitOpsCard: () => null,
}));

let mockServers: MCPServer[] = [];
let mockAuthenticated = true;
let mockLoading = false;
let mockLoadingKeys = false;
const mockRefresh = jest.fn();
// What a slow read of muster's keys changes, as the provider would: the
// mocked instance re-renders its readers when a test calls mockUpdate().
const mockListeners = new Set<() => void>();
let mockVersion = 0;
function mockUpdate(change: () => void) {
  change();
  mockVersion += 1;
  mockListeners.forEach(listener => listener());
}
jest.mock('../MusterInstanceProvider', () => ({
  useMusterInstance: () => {
    jest.requireActual('react').useSyncExternalStore(
      (listener: () => void) => {
        mockListeners.add(listener);
        return () => mockListeners.delete(listener);
      },
      () => mockVersion,
    );
    return mockInstance();
  },
  useMusterSession: () => ({
    authenticated: mockAuthenticated,
    pending: false,
    connecting: false,
    connect: jest.fn(),
  }),
  useMusterMutationRefresh: () => mockRefresh,
}));

function mockInstance() {
  return {
    installations: ['gazelle'],
    isLoadingInstallations: false,
    activeInstallation: 'gazelle',
    scope: 'gazelle',
    homeInstallation: 'gazelle',
    isSingleInstallation: true,
    activeInstallationInfo: {
      name: 'gazelle',
      requiresAuth: true,
      endpoint: 'https://muster.gazelle.example.test/mcp',
    },
    mcpServers: mockServers,
    workflows: [],
    isLoading: mockLoading,
    isLoadingServerKeys: mockLoadingKeys,
    retry: jest.fn(),
    refreshInventory: jest.fn(),
  };
}

const HELM = { 'app.kubernetes.io/managed-by': 'Helm' };
/** The platform's charts label their infrastructure servers. */
const INFRASTRUCTURE = { ...HELM, [TOOL_GROUP_LABEL]: 'infrastructure' };

function makeServer(opts: {
  name: string;
  namespace?: string;
  family?: string;
  mc?: string;
  state?: string;
  labels?: Record<string, string>;
  spec?: Record<string, unknown>;
  displayName?: string;
  tags?: string;
  lastConnected?: string;
}): MCPServer {
  return new MCPServer(
    {
      apiVersion: 'muster.giantswarm.io/v1alpha1',
      kind: 'MCPServer',
      metadata: {
        name: opts.name,
        namespace: opts.namespace ?? 'agent-platform',
        annotations: {
          ...(opts.displayName
            ? { 'ui.giantswarm.io/display-name': opts.displayName }
            : {}),
          ...(opts.tags ? { 'ui.giantswarm.io/tags': opts.tags } : {}),
        },
        creationTimestamp: '2026-08-04T10:00:00Z',
        labels: {
          ...(opts.mc ? { [MANAGEMENT_CLUSTER_LABEL]: opts.mc } : {}),
          ...opts.labels,
        },
      },
      spec: {
        type: 'streamable-http',
        url: `https://${opts.name}.example.test/mcp`,
        autoStart: true,
        ...(opts.family
          ? {
              family: { name: opts.family, instanceArg: 'management_cluster' },
            }
          : {}),
        ...opts.spec,
      },
      status: {
        state: opts.state ?? 'Connected',
        ...(opts.lastConnected ? { lastConnected: opts.lastConnected } : {}),
      },
    } as never,
    'gazelle',
  );
}

/** When the failed kubernetes instance last connected. */
const LAST_CONNECTED = '2026-10-16T14:05:12Z';

const makeServers = () => [
  makeServer({
    name: 'walrus-mcp-kubernetes',
    family: 'kubernetes',
    mc: 'walrus',
    labels: INFRASTRUCTURE,
  }),
  makeServer({
    name: 'gazelle-mcp-kubernetes',
    family: 'kubernetes',
    mc: 'gazelle',
    state: 'Failed',
    labels: INFRASTRUCTURE,
    lastConnected: LAST_CONNECTED,
  }),
  makeServer({
    name: 'jira',
    spec: {
      // One sign-in for all of the person's sessions, so it reads Connected.
      auth: {
        type: 'oauth',
        authorizationServer: {
          issuer: 'https://auth.jira.example.test',
          grantScope: 'subject',
        },
      },
      description: 'Search, read and update tickets',
    },
  }),
  makeServer({ name: 'grafana', labels: HELM }),
];

const TOOLS = [
  {
    name: 'x_jira_search_issues',
    summary: 'Find tickets with a query',
    annotations: { readOnlyHint: true },
  },
  { name: 'x_jira_add_comment', summary: 'Write a comment on a ticket' },
  { name: 'x_kubernetes_get_pods', summary: 'List pods' },
];

/**
 * Opens the page's menu once it has items: the connector's writes wait for
 * the installation's writer to be known.
 */
async function openMenu() {
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'More actions' })).toBeEnabled(),
  );
  await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
}

function makeApi() {
  return {
    filterTools: jest.fn(async () => ({
      total: TOOLS.length,
      filtered_count: TOOLS.length,
      truncated: false,
      tools: TOOLS,
    })),
    listServers: jest.fn(async () => ({
      mcpServers: [{ name: 'jira', resourcesCount: 2 }],
    })),
    getAuthStatus: jest.fn(async () => ({
      servers: mockServers.map(server => ({
        name: server.getName(),
        status: server.getState() === 'Failed' ? 'failed' : 'connected',
      })),
    })),
    getServerInfo: jest.fn(async (): Promise<{ icon?: string }> => ({})),
    describeTool: jest.fn(async (name: string) => ({
      name,
      description: 'A tool.',
      inputSchema: { type: 'object', properties: {} },
    })),
    callTool: jest.fn(
      async (_tool: string, _args?: unknown, _installation?: string) =>
        ({}) as object,
    ),
    getMcpToolLatency: jest.fn(async () => ({
      available: true,
      range_hours: 720,
      tools: [{ tool: 'x_jira_search_issues', p95_seconds: 2.5 }],
    })),
    getMcpUsage: jest.fn(async () => ({
      available: true,
      range_hours: 720,
      step_hours: 24,
      buckets: [
        {
          start: '2026-10-18T00:00:00.000Z',
          ok: 3404,
          error: 4,
          error_result: 10,
        },
      ],
      totals: {
        calls: 3418,
        errors: 14,
        error_ratio: 0.004,
        p95_seconds: 0.42,
        distinct_tools: 1,
      },
      top_tools: [
        {
          tool: 'x_jira_search_issues',
          calls: 3418,
          errors: 14,
          p95_seconds: 0.42,
        },
      ],
      servers: [{ server: 'jira', calls: 3418, errors: 14, p95_seconds: 0.42 }],
    })),
  };
}

/** Where a navigation away from the connector page landed. */
function LocationProbe() {
  const { pathname, search } = useLocation();
  return <p>{`at ${pathname}${search}`}</p>;
}

/**
 * The page header's buttons, in order: every button before the tab strip
 * (the breadcrumbs above them are links).
 */
function headerButtons(): string[] {
  const tabs = screen.getByRole('tablist');
  return screen
    .getAllByRole('button')
    .filter(
      button =>
        button.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING,
    )
    .map(button => button.getAttribute('aria-label') ?? button.textContent!);
}

function TargetProbe() {
  const target = useConnectorPageTarget();
  return (
    <p>
      {`Used by ${target?.name}: ${target?.ownsTool('x_jira_add_comment')}, ${target?.readOnlyToolCount}`}
    </p>
  );
}

async function renderAt(
  path: string,
  {
    api = makeApi(),
    usedBy,
    customizeBound = true,
  }: {
    api?: ReturnType<typeof makeApi>;
    usedBy?: ReactElement;
    customizeBound?: boolean;
  } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  await renderInTestApp(
    // The shell mounts the scope and its clock around its pages, as the app
    // does.
    <DateTimeZoneProvider timeZone="local">
      <ShellScopeProvider>
        <QueryClientProvider client={queryClient}>
          <PageHeaderActionsProvider>
            <Routes>
              {/* The connector wizard, where Edit leads. */}
              <Route
                path="/customize/connectors/:installation/:server/edit"
                element={<LocationProbe />}
              />
              <Route
                path="/customize/connectors/:installation/-/:namespace/:server/edit"
                element={<LocationProbe />}
              />
              <Route
                path="/customize/connectors/:installation/-/:namespace/:server/*"
                element={
                  <>
                    <LocationProbe />
                    <ConnectorPage usedBy={usedBy} />
                  </>
                }
              />
              <Route
                path="/customize/connectors/:installation/:server/*"
                element={
                  <>
                    <LocationProbe />
                    <ConnectorPage usedBy={usedBy} />
                  </>
                }
              />
            </Routes>
          </PageHeaderActionsProvider>
        </QueryClientProvider>
      </ShellScopeProvider>
    </DateTimeZoneProvider>,
    {
      initialRouteEntries: [path],
      apis: [
        [musterApiRef, api as never],
        [externalUrlConsentApiRef, new ExternalUrlConsentManager(jest.fn())],
      ],
      mountedRoutes: {
        '/customize/connectors': mcpServersRouteRef,
        '/usage/connectors': usageConnectorsExternalRouteRef,
        ...(customizeBound && { '/customize': customizeExternalRouteRef }),
      },
    },
  );
  return api;
}

const BASE = '/customize/connectors/gazelle';

beforeEach(() => {
  mockServers = makeServers();
  mockAuthenticated = true;
  mockLoading = false;
  mockLoadingKeys = false;
  mockRefresh.mockClear();
});

describe('ConnectorPage', () => {
  it('keeps the tool count pending while the session connector connects', async () => {
    const api = makeApi();
    const pending = {
      total: 0,
      filtered_count: 0,
      truncated: false,
      tools: [],
      connecting: ['jira'],
    };
    api.filterTools.mockResolvedValue(pending);
    await renderAt(`${BASE}/jira`, { api });
    expect(
      await screen.findByText('Connecting to connectors'),
    ).toBeInTheDocument();
    expect(
      screen
        .getByRole('tab', { name: 'Tools' })
        .querySelector('[data-count="loading"]'),
    ).not.toBeNull();
    expect(
      screen.queryByRole('tab', { name: 'Tools (0)' }),
    ).not.toBeInTheDocument();
  });

  it('heads the page with its place under Customize, its state and description', async () => {
    await renderAt(`${BASE}/jira`);

    expect(
      screen.getByRole('heading', { level: 1, name: 'jira' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Customize' })).toHaveAttribute(
      'href',
      '/customize',
    );
    expect(screen.getByRole('link', { name: 'Connectors' })).toHaveAttribute(
      'href',
      '/customize/connectors',
    );
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(
      screen.getByText('Search, read and update tickets'),
    ).toBeInTheDocument();
  });

  it('leads its Connectors crumb back to the list, while loading too', async () => {
    mockLoading = true;
    await renderAt(`${BASE}/kubernetes`);
    expect(screen.getByRole('link', { name: 'Connectors' })).toHaveAttribute(
      'href',
      '/customize/connectors',
    );
  });

  it('says an infrastructure family has an instance per management cluster', async () => {
    await renderAt(`${BASE}/kubernetes`);
    expect(
      screen.getByText(/It has an instance per management cluster/),
    ).toBeInTheDocument();
  });

  it('lists the tag a family’s tool-group label reads as, linking to the list', async () => {
    await renderAt(`${BASE}/kubernetes/details`);
    const facts = await screen.findByRole('region', {
      name: 'Connector details',
    });
    expect(
      within(facts).getByRole('link', { name: 'infrastructure' }),
    ).toHaveAttribute(
      'href',
      '/customize/connectors?installation=gazelle&tags=infrastructure',
    );
  });

  it("shows muster's own page with its endpoint to copy, and that it is fixed", async () => {
    await renderAt(`${BASE}/muster`);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Muster' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Connectors' })).toHaveAttribute(
      'href',
      '/customize/connectors',
    );
    expect(
      screen.getByText(/It comes with the Agent Platform/),
    ).toBeInTheDocument();
    // Above the tabs, not among the facts.
    const endpoint = screen.getByText(
      'https://muster.gazelle.example.test/mcp',
    );
    expect(endpoint.closest('p')).toHaveTextContent(
      'Endpoint https://muster.gazelle.example.test/mcp',
    );
    expect(
      within(endpoint.closest('p')!).getByRole('button', {
        name: 'Copy endpoint',
      }),
    ).toBeInTheDocument();
    expect(
      screen
        .getByRole('tab', { name: /^Tools/ })
        .compareDocumentPosition(endpoint) & Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy();
    // Not a fact: muster has none, and no MCPServer, so no Details tab.
    expect(screen.queryByRole('tab', { name: 'Details' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Edit' }),
    ).not.toBeInTheDocument();
  });

  describe("muster's logo", () => {
    const SVG = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=';
    let restoreImage: () => void;
    beforeEach(() => {
      restoreImage = stubImageLoad();
    });
    afterEach(() => restoreImage());

    it('shows the icon muster announces in the header, as an image', async () => {
      const api = makeApi();
      api.getServerInfo.mockImplementation(async () => ({ icon: SVG }));
      await renderAt(`${BASE}/muster`, { api });

      await waitFor(() =>
        expect(document.querySelector(`img[src="${SVG}"]`)).not.toBeNull(),
      );
      expect(api.getServerInfo).toHaveBeenCalledWith('gazelle');
    });

    it('shows the letter tile when muster announces no icon', async () => {
      const api = makeApi();
      await renderAt(`${BASE}/muster`, { api });

      await waitFor(() => expect(api.getServerInfo).toHaveBeenCalled());
      expect(document.querySelector('img')).toBeNull();
      expect(screen.getByText('M')).toBeInTheDocument();
    });

    it("does not ask muster for its icon on another connector's page", async () => {
      const api = makeApi();
      await renderAt(`${BASE}/jira`, { api });

      expect(
        await screen.findByRole('heading', { level: 1, name: 'jira' }),
      ).toBeInTheDocument();
      expect(api.getServerInfo).not.toHaveBeenCalled();
    });
  });

  it('names the connector in the document title', async () => {
    await renderAt(`${BASE}/jira`);

    await waitFor(() => expect(document.title).toBe('jira · Connectors'));
  });

  it('heads the page, its crumb and the document title with the display name', async () => {
    mockServers = [
      makeServer({ name: 'mcp-jira', displayName: 'Acme Jira' }),
      ...makeServers(),
    ];
    await renderAt(`${BASE}/mcp-jira`);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Acme Jira' }),
    ).toBeInTheDocument();
    const breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(breadcrumb).getByText('Acme Jira')).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Acme Jira · Connectors'));
  });

  it('names Customize without a link where Customize is not bound', async () => {
    await renderAt(`${BASE}/jira`, { customizeBound: false });

    // The Connectors list is the tab's own route, so it still links.
    const breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(breadcrumb).getByText('Customize')).toBeInTheDocument();
    expect(
      within(breadcrumb)
        .getAllByRole('link')
        // The back arrow has no text, only its label.
        .map(link => link.textContent || link.getAttribute('aria-label')),
    ).toEqual(['Back to Connectors', 'Connectors']);
  });

  it('lists a connector’s tags on the Details tab', async () => {
    mockServers = [makeServer({ name: 'jira', tags: 'ticketing,support' })];
    await renderAt(`${BASE}/jira`);
    await userEvent.click(screen.getByRole('tab', { name: 'Details' }));
    const facts = await screen.findByRole('region', {
      name: 'Connector details',
    });
    expect(
      within(within(facts).getByRole('list', { name: 'Tags' }))
        .getAllByRole('listitem')
        .map(item => item.textContent),
    ).toEqual(['ticketing', 'support']);
    // Each opens the connector's Customize list with that tag picked.
    expect(
      within(facts).getByRole('link', { name: 'support' }),
    ).toHaveAttribute(
      'href',
      '/customize/connectors?installation=gazelle&tags=support',
    );
  });

  it('lists the facts on the Details tab, not beside the content', async () => {
    const api = await renderAt(`${BASE}/jira`);
    expect(
      screen.queryByRole('complementary', { name: 'Connector details' }),
    ).toBeNull();

    await userEvent.click(screen.getByRole('tab', { name: 'Details' }));
    const facts = await screen.findByRole('region', {
      name: 'Connector details',
    });
    expect(
      within(facts).getByText('Each person signs in with their own account'),
    ).toBeInTheDocument();
    expect(
      within(facts).getByText('1 of 1 instance healthy'),
    ).toBeInTheDocument();
    // The Usage tab's 30 days, read for this connector alone.
    expect(within(facts).getByText('Calls, last 30 days')).toBeInTheDocument();
    expect(
      await within(facts).findByText('3,418 · 0.4% errors'),
    ).toBeInTheDocument();
    expect(api.getMcpUsage).toHaveBeenCalledWith({
      installation: 'gazelle',
      hours: 720,
      servers: ['jira'],
    });
    // Added: how long ago, the local date and time on hover.
    const added = within(facts).getByText(
      getRelativeDate('2026-08-04T10:00:00Z', new Date()),
    );
    expect(added).toHaveTextContent(/ ago$/);
    expect(added).toHaveAttribute(
      'title',
      formatLocalDateFull('2026-08-04T10:00:00Z'),
    );
    // The address is technical: in the fold-out's configuration.
    expect(screen.queryByText('https://jira.example.test/mcp')).toBeNull();
  });

  it('holds the Calls line in place with a skeleton while the usage is read', async () => {
    const api = makeApi();
    let answer: (usage: unknown) => void = () => {};
    api.getMcpUsage.mockImplementation(
      () =>
        new Promise(resolve => {
          answer = resolve as typeof answer;
        }),
    );
    await renderAt(`${BASE}/jira/details`, { api });

    const facts = screen.getByRole('region', { name: 'Connector details' });
    const labels = () =>
      Array.from(facts.querySelectorAll('dt')).map(dt => dt.textContent);
    // Every line from the first paint, Calls in the place it keeps.
    expect(labels()).toEqual([
      'Sign-in',
      'Health',
      'Calls, last 30 days',
      'Added',
    ]);
    expect(within(facts).getByTestId('cell-skeleton')).toBeInTheDocument();

    answer(await makeApi().getMcpUsage());
    expect(
      await within(facts).findByText('3,418 · 0.4% errors'),
    ).toBeInTheDocument();
    expect(within(facts).queryByTestId('cell-skeleton')).toBeNull();
    expect(labels()).toEqual([
      'Sign-in',
      'Health',
      'Calls, last 30 days',
      'Added',
    ]);
  });

  it('reads the calls on the Details tab addressed with a trailing slash', async () => {
    const api = await renderAt(`${BASE}/jira/details/`);

    const facts = screen.getByRole('region', { name: 'Connector details' });
    expect(
      await within(facts).findByText('3,418 · 0.4% errors'),
    ).toBeInTheDocument();
    expect(api.getMcpUsage).toHaveBeenCalledWith({
      installation: 'gazelle',
      hours: 720,
      servers: ['jira'],
    });
  });

  it('keeps the Calls line without a muster session, saying why', async () => {
    mockAuthenticated = false;
    const api = await renderAt(`${BASE}/jira/details`);

    const facts = screen.getByRole('region', { name: 'Connector details' });
    expect(within(facts).getByText('Calls, last 30 days')).toBeInTheDocument();
    expect(
      within(facts).getByText('Needs a Muster session'),
    ).toBeInTheDocument();
    expect(api.getMcpUsage).not.toHaveBeenCalled();
  });

  it('keeps the tools search across a visit to another tab', async () => {
    await renderAt(`${BASE}/jira?q=search`);

    const searchbox = () =>
      screen.getByRole('searchbox', { name: 'Search tools' });
    expect(
      await screen.findByRole('link', { name: /search_issues/ }),
    ).toBeInTheDocument();
    expect(searchbox()).toHaveValue('search');
    expect(screen.queryByRole('link', { name: /add_comment/ })).toBeNull();

    // The address's search, back from Details.
    await userEvent.click(screen.getByRole('tab', { name: 'Details' }));
    await screen.findByRole('region', { name: 'Connector details' });
    await userEvent.click(screen.getByRole('tab', { name: /^Tools/ }));
    expect(searchbox()).toHaveValue('search');
    expect(screen.queryByRole('link', { name: /add_comment/ })).toBeNull();

    // And one typed on the tab, which the address does not carry.
    await userEvent.clear(searchbox());
    await userEvent.type(searchbox(), 'comment');
    await userEvent.click(screen.getByRole('tab', { name: 'Details' }));
    await userEvent.click(screen.getByRole('tab', { name: /^Tools/ }));
    expect(searchbox()).toHaveValue('comment');
    expect(
      screen.getByRole('link', { name: /add_comment/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /search_issues/ })).toBeNull();
  });

  it('holds the Tools count’s place in the frame drawn while the connectors load', async () => {
    mockLoading = true;
    await renderAt(`${BASE}/jira`);

    expect(
      screen
        .getByRole('tab', { name: 'Tools' })
        .querySelector('[data-count="loading"]'),
    ).not.toBeNull();
  });

  it('holds the logo’s place with a skeleton, not the letter, while the connectors load', async () => {
    mockLoading = true;
    await renderAt(`${BASE}/jira`);

    expect(document.querySelector('.bui-Skeleton')).not.toBeNull();
    expect(screen.queryByText('j')).toBeNull();
  });

  it('holds the Tools count’s place while the tools load', async () => {
    const api = makeApi();
    let answer: (value: unknown) => void = () => {};
    api.filterTools.mockImplementationOnce(
      () => new Promise(resolve => (answer = resolve)) as never,
    );
    await renderAt(`${BASE}/jira`, { api });

    const tools = screen.getByRole('tab', { name: 'Tools' });
    expect(tools.querySelector('[data-count="loading"]')).not.toBeNull();

    answer({ total: 2, filtered_count: 2, truncated: false, tools: TOOLS });
    expect(await screen.findByRole('tab', { name: /^Tools \(\d+\)$/ })).toBe(
      tools,
    );
    expect(tools.querySelector('[data-count="loading"]')).toBeNull();
  });

  it('counts no tools for a connector muster is not connected to, and says why', async () => {
    mockServers = [makeServer({ name: 'jira', state: 'Disconnected' })];
    const api = makeApi();
    api.filterTools.mockResolvedValue({
      total: 0,
      filtered_count: 0,
      truncated: false,
      tools: [],
    } as never);
    await renderAt(`${BASE}/jira`, { api });

    expect(
      await screen.findByText(
        'This connector is disconnected, so its tools cannot be shown.',
      ),
    ).toBeInTheDocument();
    const tools = screen.getByRole('tab', { name: 'Tools' });
    expect(tools.querySelector('[data-count]')).toBeNull();
  });

  it('lists a few tools without search or filter, each a link to its page', async () => {
    await renderAt(`${BASE}/jira`);

    expect(
      await screen.findByRole('link', { name: /search_issues/ }),
    ).toHaveAttribute('href', `${BASE}/jira/tools/x_jira_search_issues`);
    expect(
      screen.getByRole('link', { name: /add_comment/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/get_pods/)).not.toBeInTheDocument();
    // Two tools are read, not searched (the filter is covered at scale in
    // ConnectorToolsTab.test.tsx).
    expect(
      screen.queryByRole('searchbox', { name: 'Search tools' }),
    ).toBeNull();
    expect(screen.queryByRole('radio', { name: /Reads/ })).toBeNull();
    // Trying a tool is its page's: nothing runs from the list.
    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull();
  });

  it('shows the attached Used by tab with the connector as its target', async () => {
    await renderAt(`${BASE}/jira/used-by`, { usedBy: <TargetProbe /> });

    expect(screen.getByRole('tab', { name: /Used by/ })).toBeInTheDocument();
    expect(
      await screen.findByText('Used by jira: true, 1'),
    ).toBeInTheDocument();
  });

  it('leaves Used by out when nothing is attached, and shows Resources when there are some', async () => {
    await renderAt(`${BASE}/jira`);

    expect(
      await screen.findByRole('tab', { name: /Resources/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('tab', { name: /Used by/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('tab', { name: /Prompts/ }),
    ).not.toBeInTheDocument();
  });

  it('opens the connector wizard on this connector from Edit', async () => {
    await renderAt(`${BASE}/jira`);

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));

    expect(
      await screen.findByText('at /customize/connectors/gazelle/jira/edit'),
    ).toBeInTheDocument();
  });

  describe('tool settings and edit rights', () => {
    const approved = () => {
      const api = makeApi();
      api.filterTools.mockResolvedValue({
        total: 2,
        filtered_count: 2,
        truncated: false,
        tools: [
          {
            name: 'x_jira_search_issues',
            summary: 'Find tickets with a query',
            annotations: { readOnlyHint: true },
            approval: { setting: 'allow', source: 'tool' },
          },
          {
            name: 'x_jira_add_comment',
            approval: { setting: 'ask', source: 'tool' },
          },
        ] as never,
      });
      return api;
    };

    /**
     * connector-manager behind muster: `get_connector` taking
     * `organization` (0.3.0 and later) unless `older`, none at all when
     * `absent`, answering `permissions`, or failing with `getError`;
     * agent-manager listing `organizations`.
     */
    const withConnectorManager = (
      api: ReturnType<typeof makeApi>,
      {
        permissions,
        older = false,
        absent = false,
        getError,
        organizations = [],
        kustomization,
      }: {
        permissions?: { updateConnector?: boolean; deleteConnector?: boolean };
        older?: boolean;
        absent?: boolean;
        getError?: Error;
        organizations?: object[];
        kustomization?: string;
      },
    ) => {
      api.describeTool.mockImplementation(async (name: string) => {
        if (absent && name === 'x_connector-manager_get_connector') {
          throw new Error(`Tool not found: ${name}`);
        }
        return {
          name,
          description: 'A tool.',
          inputSchema: {
            type: 'object',
            properties:
              name === 'x_connector-manager_get_connector'
                ? { name: {}, ...(!older && { organization: {}, public: {} }) }
                : {},
          },
        };
      });
      api.callTool.mockImplementation(async (tool: string, args?: unknown) => {
        if (tool === 'x_connector-manager_get_connector') {
          if (getError) {
            throw getError;
          }
          return {
            name: (args as { name: string }).name,
            namespace: 'agent-platform',
            spec: {},
            etag: '"e1"',
            ...(permissions && { permissions }),
            ...(kustomization && { kustomization }),
          };
        }
        if (tool === 'x_agent-manager_list_organizations') {
          return { organizations };
        }
        return {};
      });
      return api;
    };

    const getConnectorCalls = (api: ReturnType<typeof makeApi>) =>
      api.callTool.mock.calls.filter(
        ([tool]) => tool === 'x_connector-manager_get_connector',
      );

    it('moves Change tool settings into the menu next to Edit, leading to the wizard step', async () => {
      await renderAt(`${BASE}/jira`, {
        api: withConnectorManager(approved(), {
          permissions: { updateConnector: true },
        }),
      });
      await screen.findByText('search_issues');

      // Not on the tab any more.
      expect(
        screen.queryByRole('link', { name: 'Change tool settings' }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Edit' })).toBeEnabled();

      await userEvent.click(
        screen.getByRole('button', { name: 'More actions' }),
      );
      expect(
        screen.getByRole('menuitem', { name: 'Change tool settings' }),
      ).toHaveAttribute('href', `${BASE}/jira/edit/test`);
    });

    it('disables Edit and Change tool settings, naming the right, when connector-manager says the person may not update it', async () => {
      const api = withConnectorManager(approved(), {
        permissions: { updateConnector: false },
      });
      await renderAt(`${BASE}/jira`, { api });
      await screen.findByText('search_issues');

      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled(),
      );
      expect(
        screen.getByRole('button', { name: 'Edit' }),
      ).toHaveAccessibleDescription(
        /update MCP servers in the namespace agent-platform/,
      );

      await userEvent.click(
        screen.getByRole('button', { name: 'More actions' }),
      );
      const item = screen.getByRole('menuitem', {
        name: 'Change tool settings',
      });
      expect(item).toHaveAttribute('aria-disabled', 'true');
      expect(item).not.toHaveAttribute('href');
      expect(item).toHaveAccessibleDescription(
        /update MCP servers in the namespace agent-platform/,
      );
      // One of the platform's Public connectors: asked about by its name.
      expect(getConnectorCalls(api)).toEqual([
        ['x_connector-manager_get_connector', { name: 'jira' }, 'gazelle'],
      ]);
    });

    it.each([
      ['connector-manager does not know', { permissions: {} }, 1],
      [
        'get_connector fails',
        { getError: new Error('internal_error: the call failed') },
        1,
      ],
      // 0.2.x ignores `organization` and acts in muster's namespace.
      ['connector-manager is older than 0.3.0', { older: true }, 0],
      ['no connector-manager runs', { absent: true }, 0],
    ])(
      'leaves Edit and Change tool settings enabled where %s',
      async (_case, setup, asked) => {
        const api = withConnectorManager(approved(), setup);
        await renderAt(`${BASE}/jira`, { api });
        await screen.findByText('search_issues');
        await waitFor(() =>
          expect(api.describeTool).toHaveBeenCalledWith(
            'x_connector-manager_get_connector',
            'gazelle',
          ),
        );
        await waitFor(() => expect(getConnectorCalls(api)).toHaveLength(asked));

        expect(screen.getByRole('button', { name: 'Edit' })).toBeEnabled();
        await userEvent.click(
          screen.getByRole('button', { name: 'More actions' }),
        );
        // Enabled, leading to the step, where Edit is: a refused save says why.
        const item = screen.getByRole('menuitem', {
          name: 'Change tool settings',
        });
        expect(item).not.toHaveAttribute('aria-disabled', 'true');
        expect(item).toHaveAttribute('href', `${BASE}/jira/edit/test`);
      },
    );

    it('offers no write of a Platform server where connector-manager writes, saying where its settings come from, and never asks it', async () => {
      mockServers = [
        ...makeServers(),
        makeServer({
          name: 'agent-manager',
          labels: { [TOOL_GROUP_LABEL]: 'agent-platform' },
        }),
      ];
      const api = withConnectorManager(approved(), {
        permissions: { updateConnector: false },
      });
      await renderAt(`${BASE}/agent-manager`, { api });
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled(),
      );

      expect(
        screen.getByRole('button', { name: 'Edit' }),
      ).toHaveAccessibleDescription(
        /The Agent Platform installs this connector, so its settings come from the platform's configuration/,
      );
      await userEvent.click(
        screen.getByRole('button', { name: 'More actions' }),
      );
      const item = screen.getByRole('menuitem', {
        name: 'Change tool settings',
      });
      expect(item).toHaveAttribute('aria-disabled', 'true');
      expect(item).toHaveAccessibleDescription(
        /The Agent Platform installs this connector/,
      );
      for (const name of ['Turn off…', 'Reconnect…', 'Remove…']) {
        expect(
          screen.queryByRole('menuitem', { name }),
        ).not.toBeInTheDocument();
      }
      expect(getConnectorCalls(api)).toEqual([]);
    });

    it('keeps the writes of a Platform server with muster where connector-manager is not used', async () => {
      mockServers = [
        ...makeServers(),
        makeServer({
          name: 'agent-manager',
          labels: { [TOOL_GROUP_LABEL]: 'agent-platform' },
        }),
      ];
      const api = withConnectorManager(approved(), { absent: true });
      await renderAt(`${BASE}/agent-manager`, { api });
      await waitFor(() =>
        expect(api.describeTool).toHaveBeenCalledWith(
          'x_connector-manager_get_connector',
          'gazelle',
        ),
      );

      expect(screen.getByRole('button', { name: 'Edit' })).toBeEnabled();
      await openMenu();
      expect(
        screen.getByRole('menuitem', { name: 'Turn off…' }),
      ).toBeInTheDocument();
    });

    it.each([
      ["one of the platform's Public connectors", 'jira', { name: 'jira' }],
    ])(
      'turns off and removes %s through connector-manager at its location',
      async (_case, name, location) => {
        const api = withConnectorManager(approved(), {
          permissions: { updateConnector: true, deleteConnector: true },
        });
        await renderAt(`${BASE}/${name}`, { api });
        await screen.findByText('search_issues');

        await openMenu();
        await userEvent.click(
          screen.getByRole('menuitem', { name: 'Turn off…' }),
        );
        await userEvent.click(
          await screen.findByRole('button', { name: 'Turn off' }),
        );
        await waitFor(() =>
          expect(api.callTool).toHaveBeenCalledWith(
            'x_connector-manager_suspend_connector',
            { ...location, suspended: true },
            'gazelle',
            { urlElicitation: true },
          ),
        );
        expect(api.callTool).not.toHaveBeenCalledWith(
          'core_service_stop',
          expect.anything(),
          expect.anything(),
        );
      },
    );

    it('disables Remove, naming the right, when connector-manager says the person may not delete it', async () => {
      const api = withConnectorManager(approved(), {
        permissions: { updateConnector: true, deleteConnector: false },
      });
      await renderAt(`${BASE}/jira`, { api });
      await screen.findByText('search_issues');

      await openMenu();
      const remove = await screen.findByRole('menuitem', { name: 'Remove…' });
      expect(remove).toHaveAttribute('aria-disabled', 'true');
      expect(remove).toHaveAccessibleDescription(
        /delete MCP servers in the namespace agent-platform/,
      );
    });

    it('removes a connector managed in git through a pull request, staying on the page', async () => {
      const api = withConnectorManager(approved(), {
        permissions: { updateConnector: true, deleteConnector: true },
        kustomization: 'flux-system/connectors',
      });
      const read = api.callTool.getMockImplementation()!;
      api.callTool.mockImplementation(async (tool: string, args?: unknown) => {
        if (tool === 'x_connector-manager_delete_connector') {
          return {
            mode: 'commit',
            dryRun: false,
            commit: {
              pullRequest: 'https://github.com/example/config/pull/3',
              number: 3,
            },
            next: 'Flux removes it once the pull request merges.',
          };
        }
        return read(tool, args);
      });
      await renderAt(`${BASE}/jira`, { api });
      await screen.findByText('search_issues');

      await openMenu();
      expect(
        screen.queryByRole('menuitem', { name: 'Reconnect…' }),
      ).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('menuitem', { name: 'Remove…' }));
      expect(
        await screen.findByText(
          /Opens a pull request that removes the connector/,
        ),
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Remove' }));

      expect(
        await screen.findByText('Pull request #3 opened'),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: /Review pull request/ }),
      ).toHaveAttribute('href', 'https://github.com/example/config/pull/3');
      expect(
        screen.getByText('Flux removes it once the pull request merges.'),
      ).toBeInTheDocument();
      // Still on the connector's page, under the dialog.
      expect(
        screen.getByRole('heading', { level: 1, hidden: true }),
      ).toBeInTheDocument();
    });

    it('offers Change tool settings, enabled, for a connector that lists no tool (a Block rule hides them all)', async () => {
      const api = makeApi();
      api.filterTools.mockResolvedValue({
        total: 0,
        filtered_count: 0,
        truncated: false,
        tools: [],
      });
      await renderAt(`${BASE}/jira`, { api });

      expect(await screen.findByRole('button', { name: 'Edit' })).toBeEnabled();
      await userEvent.click(
        screen.getByRole('button', { name: 'More actions' }),
      );
      expect(
        screen.getByRole('menuitem', { name: 'Change tool settings' }),
      ).toHaveAttribute('href', `${BASE}/jira/edit/test`);
    });

    describe("of an organization's connector", () => {
      const acmeWiki = (namespace: string) =>
        makeServer({ name: 'wiki', namespace, displayName: 'Acme wiki' });
      const ACME = {
        name: 'acme',
        namespace: 'org-acme',
        publicNamespace: 'public-agents-acme',
      };

      it.each([
        ['org-acme', { name: 'wiki', organization: 'acme' }],
        [
          'public-agents-acme',
          { name: 'wiki', organization: 'acme', public: true },
        ],
      ])(
        'offers Edit and them in %s, asking connector-manager at its organization',
        async (namespace, location) => {
          mockServers = [...makeServers(), acmeWiki(namespace)];
          const api = withConnectorManager(approved(), {
            permissions: { updateConnector: true },
            organizations: [ACME],
          });
          await renderAt(`${BASE}/-/${namespace}/wiki`, { api });
          await waitFor(() => expect(getConnectorCalls(api)).toHaveLength(1));
          expect(getConnectorCalls(api)).toEqual([
            ['x_connector-manager_get_connector', location, 'gazelle'],
          ]);
          // Edited where connector-manager writes it.
          await waitFor(() =>
            expect(screen.getByRole('button', { name: 'Edit' })).toBeEnabled(),
          );

          await openMenu();
          expect(
            await screen.findByRole('menuitem', {
              name: 'Change tool settings',
            }),
          ).toHaveAttribute('href', `${BASE}/-/${namespace}/wiki/edit/test`);
          // Removed through connector-manager at its location, which muster
          // could not.
          await userEvent.click(
            screen.getByRole('menuitem', { name: 'Remove…' }),
          );
          await userEvent.click(
            await screen.findByRole('button', { name: 'Remove' }),
          );
          await waitFor(() =>
            expect(api.callTool).toHaveBeenCalledWith(
              'x_connector-manager_delete_connector',
              location,
              'gazelle',
              { urlElicitation: true },
            ),
          );
        },
      );

      it("opens the connector wizard at an organization's connector's own address from Edit", async () => {
        mockServers = [...makeServers(), acmeWiki('org-acme')];
        const api = withConnectorManager(approved(), {
          permissions: { updateConnector: true },
          organizations: [ACME],
        });
        await renderAt(`${BASE}/-/org-acme/wiki`, { api });
        await waitFor(() =>
          expect(screen.getByRole('button', { name: 'Edit' })).toBeEnabled(),
        );

        await userEvent.click(screen.getByRole('button', { name: 'Edit' }));

        expect(
          await screen.findByText(
            'at /customize/connectors/gazelle/-/org-acme/wiki/edit',
          ),
        ).toBeInTheDocument();
      });

      it("asks about one of the platform's Public connectors by its name alone, as muster's own", async () => {
        mockServers = [...makeServers(), acmeWiki('public-agents')];
        const api = withConnectorManager(approved(), {
          permissions: { updateConnector: true },
          organizations: [ACME],
        });
        await renderAt(`${BASE}/-/public-agents/wiki`, { api });
        await waitFor(() => expect(getConnectorCalls(api)).toHaveLength(1));

        expect(getConnectorCalls(api)).toEqual([
          ['x_connector-manager_get_connector', { name: 'wiki' }, 'gazelle'],
        ]);
        expect(api.callTool).not.toHaveBeenCalledWith(
          'x_agent-manager_list_organizations',
          expect.anything(),
          expect.anything(),
        );
        await userEvent.click(
          screen.getByRole('button', { name: 'More actions' }),
        );
        expect(
          screen.getByRole('menuitem', { name: 'Change tool settings' }),
        ).toHaveAttribute('href', `${BASE}/-/public-agents/wiki/edit/test`);
      });

      it('lists a tool its settings disable by its own name, its namespace in the prefix', async () => {
        mockServers = [
          ...makeServers(),
          makeServer({
            name: 'wiki',
            namespace: 'org-acme',
            spec: { approval: { rule: 'Ask', tools: { edit_page: 'Block' } } },
          }),
        ];
        const api = makeApi();
        api.filterTools.mockResolvedValue({
          total: 1,
          filtered_count: 1,
          truncated: false,
          tools: [
            {
              name: 'x_org-acme_wiki_search',
              approval: { setting: 'ask', source: 'connector' },
            },
          ] as never,
        });
        await renderAt(`${BASE}/-/org-acme/wiki`, { api });

        expect(await screen.findByText('edit_page')).toBeInTheDocument();
        expect(screen.queryByText(/x_wiki_edit_page/)).not.toBeInTheDocument();
      });

      it("says why they can't be changed when its organization is none of the person's, asking nothing", async () => {
        mockServers = [...makeServers(), acmeWiki('public-agents-quince')];
        const api = withConnectorManager(approved(), {
          permissions: { updateConnector: true },
          organizations: [ACME],
        });
        await renderAt(`${BASE}/-/public-agents-quince/wiki`, { api });

        await openMenu();
        const item = await screen.findByRole('menuitem', {
          name: 'Change tool settings',
        });
        expect(item).toHaveAttribute('aria-disabled', 'true');
        expect(item).toHaveAccessibleDescription(
          /organization of the namespace public-agents-quince/,
        );
        expect(getConnectorCalls(api)).toEqual([]);
      });

      it('leaves them out where connector-manager is not used', async () => {
        mockServers = [...makeServers(), acmeWiki('org-acme')];
        const api = approved();
        await renderAt(`${BASE}/-/org-acme/wiki`, { api });
        await waitFor(() =>
          expect(api.describeTool).toHaveBeenCalledWith(
            'x_connector-manager_get_connector',
            'gazelle',
          ),
        );

        await userEvent.click(
          screen.getByRole('button', { name: 'More actions' }),
        );
        expect(
          screen.queryByRole('menuitem', { name: 'Change tool settings' }),
        ).not.toBeInTheDocument();
        expect(api.callTool).not.toHaveBeenCalledWith(
          'x_agent-manager_list_organizations',
          expect.anything(),
          expect.anything(),
        );
      });
    });
  });

  it('leaves the Settings tab out of the tab strip', async () => {
    await renderAt(`${BASE}/jira`);

    expect(screen.getByRole('tab', { name: /Tools/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('tab', { name: /Settings/ }),
    ).not.toBeInTheDocument();
  });

  it('keeps Edit of a connector managed in Git in place, disabled, naming GitOps', async () => {
    await renderAt(`${BASE}/grafana`);

    const edit = screen.getByRole('button', { name: 'Edit' });
    expect(edit).toBeDisabled();
    expect(edit).toHaveAccessibleDescription(/managed by GitOps/);

    // The tooltip opens from the wrapper: a disabled button takes no hover.
    await userEvent.hover(edit.parentElement!);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      /managed by GitOps/,
    );

    // Where it is changed instead is in the menu.
    expect(headerButtons()).toEqual(['Edit', 'More actions']);
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(
      screen.getByRole('menuitem', { name: 'Edit in Git…' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: 'Remove…' }),
    ).not.toBeInTheDocument();
  });

  it("puts a family's instances on their own tab", async () => {
    await renderAt(`${BASE}/kubernetes/instances`);

    expect(
      await screen.findByRole('tab', { name: /Instances/, selected: true }),
    ).toBeInTheDocument();
    expect(screen.getByText('walrus-mcp-kubernetes')).toBeInTheDocument();
    // Last connected: how long ago, the local date and time on hover, as
    // the expanded row's Health says it; a dash for one that never has.
    const lastConnected = screen.getByText(
      getRelativeDate(LAST_CONNECTED, new Date()),
    );
    expect(lastConnected).toHaveAttribute(
      'title',
      formatLocalDateFull(LAST_CONNECTED),
    );
    expect(
      within(
        screen.getByRole('row', { name: /walrus-mcp-kubernetes/ }),
      ).getByTitle('—'),
    ).toBeInTheDocument();
    // Helm-applied instances: changed in Git, not here.
    const edit = screen.getByRole('button', { name: 'Edit' });
    expect(edit).toBeDisabled();
    expect(edit).toHaveAccessibleDescription(/managed by GitOps/);
  });

  it('keeps Edit and the menu in place without a muster session, disabled with the reason', async () => {
    mockAuthenticated = false;
    await renderAt(`${BASE}/jira`);

    expect(headerButtons()).toEqual(['Edit', 'More actions']);
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Edit' }),
    ).toHaveAccessibleDescription(/Muster session, which is not connected/);
    expect(screen.getByRole('button', { name: 'More actions' })).toBeDisabled();
  });

  it('offers Edit as JSON where the wizard cannot represent the connector', async () => {
    mockServers = [
      ...makeServers(),
      makeServer({
        name: 'local-tools',
        spec: { type: 'stdio', url: undefined, command: 'local-tools' },
      }),
    ];
    await renderAt(`${BASE}/local-tools`);

    const edit = screen.getByRole('button', { name: 'Edit' });
    expect(edit).toBeDisabled();
    expect(edit).toHaveAccessibleDescription(/Edit as JSON/);
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(
      screen.getByRole('menuitem', { name: 'Edit as JSON…' }),
    );
    expect(
      await screen.findByRole('heading', {
        name: 'Edit as JSON — local-tools',
      }),
    ).toBeInTheDocument();
  });

  it('shows the same header actions whether or not the person is signed in to the connector', async () => {
    // Signed out: the tools are hidden, and the Tools tab offers the sign-in.
    const signedOut = makeApi();
    signedOut.getAuthStatus.mockResolvedValue({
      servers: [{ name: 'jira', status: 'auth_required' }],
    } as never);
    signedOut.filterTools.mockResolvedValue({
      total: 0,
      filtered_count: 0,
      truncated: false,
      tools: [],
    });
    await renderAt(`${BASE}/jira`, { api: signedOut });
    expect(
      await screen.findByText('Sign in to this connector to see its tools.'),
    ).toBeInTheDocument();
    const signedOutHeader = headerButtons();
    cleanup();

    // Signed in: Sign out joins the menu, the header itself is unchanged.
    const signedIn = makeApi();
    signedIn.getAuthStatus.mockResolvedValue({
      servers: [{ name: 'jira', status: 'connected' }],
    } as never);
    await renderAt(`${BASE}/jira`, { api: signedIn });
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(
      await screen.findByRole('menuitem', { name: 'Sign out' }),
    ).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    expect(signedOutHeader).toEqual(['Edit', 'More actions']);
    expect(headerButtons()).toEqual(signedOutHeader);
  });

  it("says a sign-in that cannot pass hides the tools, with muster's reason and no Sign in", async () => {
    const reason =
      "Cannot sign in to 'jira': your login method cannot be checked here.";
    const api = makeApi();
    api.getAuthStatus.mockResolvedValue({
      servers: [
        { name: 'jira', status: 'auth_required', kind: 'grant', error: reason },
      ],
    } as never);
    api.filterTools.mockResolvedValue({
      total: 0,
      filtered_count: 0,
      truncated: false,
      tools: [],
    });
    await renderAt(`${BASE}/jira`, { api });

    expect(
      await screen.findByText(
        'You cannot sign in to this connector here, so its tools stay hidden.',
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(
      screen.queryByText('Sign in to this connector to see its tools.'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Sign in' }),
    ).not.toBeInTheDocument();
  });

  describe('a connector whose sign-in serves one session', () => {
    beforeEach(() => {
      mockServers = [
        ...makeServers(),
        makeServer({
          name: 'grafana-cloud',
          spec: { auth: { type: 'oauth' } },
        }),
      ];
    });

    function signedIn(status: Record<string, unknown> = {}) {
      const api = makeApi();
      api.getAuthStatus.mockResolvedValue({
        servers: [
          {
            name: 'grafana-cloud',
            status: 'connected',
            kind: 'grant',
            ...status,
          },
        ],
      } as never);
      return api;
    }

    it('says the sign-in covers the portal only, not plain Connected', async () => {
      const user = userEvent.setup();
      await renderAt(`${BASE}/grafana-cloud`, {
        api: signedIn({ grant_scope: 'session' }),
      });

      expect(await screen.findByText('Portal only')).toBeInTheDocument();
      expect(screen.queryByText('Connected')).toBeNull();
      // react-aria opens a tooltip on hover only once it has seen a pointer
      // move, and a hover's own move lands after its enter.
      await user.hover(document.body);
      await user.hover(
        screen.getByRole('button', {
          name: 'About the state of grafana-cloud',
        }),
      );
      expect(await screen.findByRole('tooltip')).toHaveTextContent(
        'Your sign-in to grafana-cloud covers this portal only. Each agent conversation asks you to sign in again.',
      );
    });

    it('reports unavailable access when muster does not report the session', async () => {
      const api = makeApi();
      api.getAuthStatus.mockResolvedValue({ servers: [] } as never);
      await renderAt(`${BASE}/grafana-cloud`, { api });

      expect(await screen.findByText('Status unavailable')).toBeInTheDocument();
      expect(screen.queryByText('Portal only')).toBeNull();
    });

    it('reads Connected where Muster reports the grant as the person’s', async () => {
      await renderAt(`${BASE}/grafana-cloud`, {
        api: signedIn({ grant_scope: 'subject' }),
      });

      expect(await screen.findByText('Connected')).toBeInTheDocument();
      expect(screen.queryByText('Portal only')).toBeNull();
    });
  });

  describe('an SSO connector', () => {
    const REFUSAL =
      "ID token forwarding failed: authentication required: server returned 401 Unauthorized (forwarded token iss=https://dex.example.test, aud=[portal]; the backend must trust this issuer's JWKS and one of these audiences to accept forwarded tokens)";

    function ssoApi(status: Record<string, unknown>) {
      const api = makeApi();
      api.getAuthStatus.mockResolvedValue({
        servers: [
          { name: 'grafana', token_forwarding_enabled: true, ...status },
        ],
      } as never);
      api.filterTools.mockResolvedValue({
        total: 0,
        filtered_count: 0,
        truncated: false,
        tools: [],
      });
      return api;
    }

    it('that refused the sign-in says it cannot connect, with muster’s reason under Details', async () => {
      const api = ssoApi({
        status: 'reauth_required',
        sso_attempt_failed: true,
        error: REFUSAL,
      });
      await renderAt(`${BASE}/grafana`, { api });

      expect(
        await screen.findByText('grafana cannot connect for you'),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          "grafana uses your portal sign-in, so there is nothing to sign in to. It did not accept that sign-in, so you and your agents cannot use its tools yet. An administrator needs to add the portal sign-in's audience to the connector's trusted audiences.",
        ),
      ).toBeInTheDocument();
      // Not a sign-in: there is nothing to sign in to.
      expect(
        screen.queryByText('Sign in to this connector to see its tools.'),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Sign in' }),
      ).not.toBeInTheDocument();

      // muster's own words, folded until asked for.
      expect(screen.queryByText(REFUSAL)).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Details' }));
      expect(screen.getByText(REFUSAL)).toBeInTheDocument();
    });

    it('that refused the sign-in without a reason offers no Details', async () => {
      const api = ssoApi({
        status: 'reauth_required',
        sso_attempt_failed: true,
      });
      await renderAt(`${BASE}/grafana`, { api });

      expect(
        await screen.findByText('grafana cannot connect for you'),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Details' }),
      ).not.toBeInTheDocument();
    });

    it('connected in this session ignores a failure muster kept from another session', async () => {
      const api = makeApi();
      api.getAuthStatus.mockResolvedValue({
        servers: [
          {
            name: 'grafana',
            status: 'connected',
            token_forwarding_enabled: true,
            sso_attempt_failed: true,
          },
        ],
      } as never);
      api.filterTools.mockResolvedValue({
        total: 1,
        filtered_count: 1,
        truncated: false,
        tools: [{ name: 'x_grafana_query', summary: 'Query a dashboard' }],
      } as never);
      await renderAt(`${BASE}/grafana`, { api });

      expect(
        await screen.findByRole('link', { name: /query/ }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/cannot connect/)).not.toBeInTheDocument();
      expect(screen.queryByText(/trusted audiences/)).not.toBeInTheDocument();
    });

    it('not connected yet asks for no sign-in', async () => {
      const api = ssoApi({ status: 'auth_required' });
      await renderAt(`${BASE}/grafana`, { api });

      expect(await screen.findByText(/^No tools exposed/)).toBeInTheDocument();
      expect(
        screen.queryByText('Sign in to this connector to see its tools.'),
      ).not.toBeInTheDocument();
      expect(screen.queryByText(/cannot connect/)).not.toBeInTheDocument();
    });
  });

  it('offers reconnect, turn off and remove, and confirms a removal', async () => {
    await renderAt(`${BASE}/jira`);

    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(
      screen.getByRole('menuitem', { name: 'Reconnect…' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('menuitem', { name: 'Turn off…' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove…' }));

    expect(
      await screen.findByRole('heading', { name: 'Remove "jira"?' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
  });

  describe("an organization's connector", () => {
    const orgWiki = (spec: Record<string, unknown> = {}, state = 'Connected') =>
      makeServer({
        name: 'wiki',
        namespace: 'org-gazelle',
        displayName: 'Gazelle wiki',
        state,
        spec,
      });

    const golemWiki = () =>
      makeServer({
        name: 'wiki',
        namespace: 'org-golem',
        displayName: 'Golem wiki',
        spec: { auth: { type: 'oauth' } },
        state: 'Auth Required',
      });

    it.each([
      ['org-gazelle', 'Gazelle wiki'],
      ['org-golem', 'Golem wiki'],
    ])(
      "opens %s's wiki at its own address, beside another organization's",
      async (namespace, heading) => {
        mockServers = [...makeServers(), orgWiki(), golemWiki()];
        await renderAt(`${BASE}/-/${namespace}/wiki/details`);

        expect(
          screen.getByRole('heading', { level: 1, name: heading }),
        ).toBeInTheDocument();
        expect(
          screen.getByText(`at ${BASE}/-/${namespace}/wiki/details`),
        ).toBeInTheDocument();
        await userEvent.click(screen.getByRole('tab', { name: /^Tools/ }));
        expect(
          await screen.findByText(`at ${BASE}/-/${namespace}/wiki`),
        ).toBeInTheDocument();
      },
    );

    it('moves its address before it had its own to it, keeping the tab and query', async () => {
      mockServers = [...makeServers(), orgWiki()];
      await renderAt(`${BASE}/wiki/usage?window=7`);

      expect(
        await screen.findByText(`at ${BASE}/-/org-gazelle/wiki/usage?window=7`),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 1, name: 'Gazelle wiki' }),
      ).toBeInTheDocument();
    });

    it('lists the connectors of that name at that address where several organizations have one', async () => {
      mockServers = [...makeServers(), orgWiki(), golemWiki()];
      await renderAt(`${BASE}/wiki`);

      expect(
        screen.getByRole('heading', { level: 1, name: 'wiki' }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          '2 organizations on gazelle each have a connector named “wiki”. Open the one you are looking for:',
        ),
      ).toBeInTheDocument();
      const list = screen.getByRole('list', { name: 'Connectors named wiki' });
      expect(
        within(list)
          .getAllByRole('link')
          .map(link => [link.textContent, link.getAttribute('href')]),
      ).toEqual([
        ['Gazelle wiki', `${BASE}/-/org-gazelle/wiki`],
        ['Golem wiki', `${BASE}/-/org-golem/wiki`],
      ]);
      expect(within(list).getByText('Namespace org-golem')).toBeInTheDocument();
    });

    describe("with muster outside the chart's namespace, its keys read slowly", () => {
      // muster runs in `muster-system`: until its keys are read, its own
      // `github` there looks like an organization's.
      const ownGithub = () =>
        makeServer({ name: 'github', namespace: 'muster-system' });

      it('waits for the keys before deciding an old address, then opens the page in place', async () => {
        mockLoadingKeys = true;
        mockServers = [ownGithub()];
        await renderAt(`${BASE}/github/details`);

        // The page's loading frame: its skeletons, no tab content.
        expect(document.querySelector('.bui-Skeleton')).not.toBeNull();
        expect(
          screen.getByText(`at ${BASE}/github/details`),
        ).toBeInTheDocument();
        expect(screen.queryByText(/No connector/)).toBeNull();

        act(() =>
          mockUpdate(() => {
            mockLoadingKeys = false;
            mockServers = [ownGithub().withMusterKey('github')];
          }),
        );

        // Its own page, read: the tab strip past Tools.
        expect(
          await screen.findByRole('tab', { name: 'Details' }),
        ).toBeInTheDocument();
        expect(
          screen.getByText(`at ${BASE}/github/details`),
        ).toBeInTheDocument();
      });

      it("moves an organization's address of muster's own server to its own", async () => {
        mockServers = [ownGithub().withMusterKey('github')];
        await renderAt(`${BASE}/-/muster-system/github`);

        expect(
          await screen.findByText(`at ${BASE}/github`),
        ).toBeInTheDocument();
      });

      it('redirects to an organization connector only once the keys say it is one', async () => {
        mockLoadingKeys = true;
        mockServers = [orgWiki()];
        await renderAt(`${BASE}/wiki`);
        expect(screen.getByText(`at ${BASE}/wiki`)).toBeInTheDocument();

        act(() =>
          mockUpdate(() => {
            mockLoadingKeys = false;
            mockServers = [orgWiki().withMusterKey('org-gazelle/wiki')];
          }),
        );
        expect(
          await screen.findByText(`at ${BASE}/-/org-gazelle/wiki`),
        ).toBeInTheDocument();
      });
    });

    it("says there is none at an organization's address it does not have", async () => {
      mockServers = [...makeServers(), orgWiki()];
      await renderAt(`${BASE}/-/org-golem/wiki`);

      expect(
        screen.getByText('No connector “org-golem/wiki” on gazelle'),
      ).toBeInTheDocument();
    });

    it("signs in to it by muster's key for it", async () => {
      mockServers = [
        ...makeServers(),
        orgWiki({ auth: { type: 'oauth' } }, 'Auth Required'),
        golemWiki(),
      ];
      const api = {
        ...makeApi(),
        signInServer: jest.fn(async () => ({
          status: 'auth_required' as const,
          authUrl: 'https://wiki.example.test/authorize',
        })),
      };
      api.getAuthStatus.mockResolvedValue({
        servers: [
          {
            name: 'org-gazelle/wiki',
            status: 'auth_required',
            auth_tool: 'core_auth_login',
          },
          {
            name: 'org-golem/wiki',
            status: 'auth_required',
            auth_tool: 'core_auth_login',
          },
        ],
      } as never);
      api.filterTools.mockResolvedValue({
        total: 0,
        filtered_count: 0,
        truncated: false,
        tools: [],
      });
      await renderAt(`${BASE}/-/org-gazelle/wiki`, { api });

      expect(
        await screen.findByText('Sign in to this connector to see its tools.'),
      ).toBeInTheDocument();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Sign in' }),
      );
      await waitFor(() =>
        expect(api.signInServer).toHaveBeenCalledWith(
          'org-gazelle/wiki',
          'gazelle',
        ),
      );
    });

    it('reconnects and turns it off by its key where muster writes, and offers neither Remove nor Edit', async () => {
      mockServers = [...makeServers(), golemWiki(), orgWiki()];
      const api = makeApi();
      await renderAt(`${BASE}/-/org-gazelle/wiki`, { api });

      const edit = screen.getByRole('button', { name: 'Edit' });
      expect(edit).toBeDisabled();
      expect(edit).toHaveAccessibleDescription(
        /organization's namespace, where it is changed/,
      );

      await openMenu();
      expect(
        screen.queryByRole('menuitem', { name: 'Remove…' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('menuitem', { name: 'Edit as JSON…' }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('menuitem', { name: 'Turn off…' }),
      ).toBeInTheDocument();
      await userEvent.click(
        screen.getByRole('menuitem', { name: 'Reconnect…' }),
      );
      await userEvent.click(
        await screen.findByRole('button', { name: 'Confirm' }),
      );

      await waitFor(() =>
        expect(api.callTool).toHaveBeenCalledWith(
          'core_service_restart',
          { name: 'org-gazelle/wiki' },
          'gazelle',
        ),
      );
    });
  });

  it('says so when the installation has no such connector', async () => {
    await renderAt(`${BASE}/nope`);

    expect(
      screen.getByText('No connector “nope” on gazelle'),
    ).toBeInTheDocument();
  });
});

describe('ConnectorPage Tools tab', () => {
  const NO_TOOLS = {
    total: 0,
    filtered_count: 0,
    truncated: false,
    tools: [],
  };

  it('warns that a failed connector exposes no tools', async () => {
    mockServers = [
      ...makeServers(),
      makeServer({ name: 'linear', state: 'Failed' }),
    ];
    await renderAt(`${BASE}/linear`);

    const explanation = await screen.findByText(
      'This connector failed to connect, so its tools cannot be shown.',
    );
    expect(explanation.closest('[data-status]')).toHaveAttribute(
      'data-status',
      'warning',
    );
  });

  it('warns when every instance of a connector failed', async () => {
    mockServers = [
      makeServer({
        name: 'walrus-mcp-kubernetes',
        family: 'kubernetes',
        mc: 'walrus',
        state: 'Failed',
        labels: INFRASTRUCTURE,
      }),
      makeServer({
        name: 'gazelle-mcp-kubernetes',
        family: 'kubernetes',
        mc: 'gazelle',
        state: 'Failed',
        labels: INFRASTRUCTURE,
      }),
    ];
    const api = makeApi();
    api.filterTools.mockResolvedValue(NO_TOOLS);
    await renderAt(`${BASE}/kubernetes`, { api });

    const explanation = await screen.findByText(
      'No tools exposed — every instance of this connector failed to connect.',
    );
    expect(explanation.closest('[data-status]')).toHaveAttribute(
      'data-status',
      'warning',
    );
  });

  it('explains partial personal access when the catalogue lists no tools', async () => {
    const api = makeApi();
    api.filterTools.mockResolvedValue(NO_TOOLS);
    await renderAt(`${BASE}/kubernetes`, { api });

    const explanation = await screen.findByText(
      '1 of 2 instances are connected for you. View instances to check the others.',
    );
    expect(explanation.closest('[data-status]')).toHaveAttribute(
      'data-status',
      'info',
    );
  });

  it('offers one sign-in for the family when its instances wait for grants', async () => {
    const api = makeApi();
    api.getAuthStatus.mockResolvedValue({
      servers: ['walrus-mcp-kubernetes', 'gazelle-mcp-kubernetes'].map(
        name => ({
          name,
          status: 'auth_required',
          kind: 'grant',
          auth_tool: 'core_auth_login',
        }),
      ),
    } as never);
    api.filterTools.mockResolvedValue(NO_TOOLS);
    await renderAt(`${BASE}/kubernetes`, { api });

    const alert = (
      await screen.findByText('Sign in to see its tools.')
    ).closest('[data-status]') as HTMLElement;
    expect(alert).toHaveAttribute('data-status', 'warning');
    expect(
      within(alert).getByRole('button', { name: 'Sign in' }),
    ).toBeVisible();
    expect(
      within(alert).queryByRole('link', { name: 'View instances' }),
    ).not.toBeInTheDocument();
  });

  it('keeps the failure plain while the sign-in error alert says something is wrong', async () => {
    mockServers = [
      ...makeServers().filter(server => server.getName() !== 'jira'),
      makeServer({
        name: 'jira',
        state: 'Failed',
        spec: {
          auth: {
            type: 'oauth',
            authorizationServer: {
              issuer: 'https://auth.jira.example.test',
              grantScope: 'subject',
            },
          },
        },
      }),
    ];
    const api = makeApi();
    api.getAuthStatus.mockResolvedValue({
      servers: [{ name: 'jira', status: 'connected' }],
    } as never);
    api.filterTools.mockResolvedValue(NO_TOOLS);
    (api as Record<string, unknown>).signOutServer = jest.fn(async () => {
      throw new Error('network down');
    });
    await renderAt(`${BASE}/jira`, { api });

    const explanation = await screen.findByText(
      'This connector failed to connect, so its tools cannot be shown.',
    );
    expect(explanation.closest('[data-status]')).toHaveAttribute(
      'data-status',
      'warning',
    );

    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Sign out' }),
    );

    const error = await screen.findByText(
      'Sign-out request failed: network down',
    );
    expect(error.closest('[data-status]')).toHaveAttribute(
      'data-status',
      'danger',
    );
    expect(
      screen
        .getByText(
          'This connector failed to connect, so its tools cannot be shown.',
        )
        .closest('[data-status]'),
    ).toBeNull();
  });
});

describe('ConnectorPage Usage tab', () => {
  it("sits before Used by and shows the connector's figures", async () => {
    await renderAt(`${BASE}/jira/usage`, { usedBy: <TargetProbe /> });

    const tabs = screen.getAllByRole('tab').map(tab => tab.textContent);
    expect(tabs.indexOf('Usage')).toBe(tabs.indexOf('Used by') - 1);
    expect(
      screen.getByRole('tab', { name: 'Usage', selected: true }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        "Every caller's tool calls to this connector over the last 30 days on gazelle.",
      ),
    ).toBeInTheDocument();
    // One of the two tools it offers was called.
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in Usage' })).toHaveAttribute(
      'href',
      '/usage/connectors?installation=gazelle',
    );
  });

  it('covers the window Usage → Connectors linked with; Details keeps 30 days', async () => {
    const api = await renderAt(`${BASE}/jira/usage?window=90d`);

    expect(
      await screen.findByText(
        "Every caller's tool calls to this connector over the last 90 days on gazelle.",
      ),
    ).toBeInTheDocument();
    expect(api.getMcpUsage).toHaveBeenCalledWith({
      installation: 'gazelle',
      hours: 2160,
      servers: ['jira'],
    });
    // The way back opens Usage → Connectors on the same window, and each
    // tool's Usage tab covers it too.
    expect(screen.getByRole('link', { name: 'Open in Usage' })).toHaveAttribute(
      'href',
      '/usage/connectors?installation=gazelle&window=90d',
    );
    const toolLinks = screen
      .getAllByRole('link')
      .map(link => link.getAttribute('href') ?? '')
      .filter(href => href.includes('/tools/'));
    expect(toolLinks.length).toBeGreaterThan(0);
    for (const href of toolLinks) {
      expect(href).toMatch(/\/usage\?window=90d$/);
    }

    await userEvent.click(screen.getByRole('tab', { name: 'Details' }));
    await screen.findByText('Calls, last 30 days');
    await waitFor(() =>
      expect(api.getMcpUsage).toHaveBeenLastCalledWith({
        installation: 'gazelle',
        hours: 720,
        servers: ['jira'],
      }),
    );
  });

  it('reads the usage once for the tab and the Details facts', async () => {
    const api = await renderAt(`${BASE}/jira/usage`);
    await screen.findByText('1 of 2');

    await userEvent.click(screen.getByRole('tab', { name: 'Details' }));
    await screen.findByText('3,418 · 0.4% errors');

    expect(api.getMcpUsage).toHaveBeenCalledTimes(1);
  });

  it('reads each tool’s p95 apart, on the Usage tab only', async () => {
    const api = await renderAt(`${BASE}/jira/usage`);
    await screen.findByText('1 of 2');

    expect(api.getMcpToolLatency).toHaveBeenCalledWith({
      installation: 'gazelle',
      hours: 720,
      servers: ['jira'],
    });
    expect(await screen.findByText('2.5 s')).toBeInTheDocument();

    api.getMcpToolLatency.mockClear();
    await userEvent.click(screen.getByRole('tab', { name: 'Details' }));
    await screen.findByText('3,418 · 0.4% errors');
    expect(api.getMcpToolLatency).not.toHaveBeenCalled();
  });

  it("reads a family's usage for all its instances", async () => {
    const api = await renderAt(`${BASE}/kubernetes/usage`);

    await screen.findByRole('tab', { name: 'Usage', selected: true });
    await waitFor(() =>
      expect(api.getMcpUsage).toHaveBeenCalledWith({
        installation: 'gazelle',
        hours: 720,
        servers: ['gazelle-mcp-kubernetes', 'walrus-mcp-kubernetes'],
      }),
    );
  });

  it('reads no usage on Tools, where a connector opens and shows none', async () => {
    const api = await renderAt(`${BASE}/jira`);

    expect(
      await screen.findByRole('link', { name: /search_issues/ }),
    ).toBeInTheDocument();
    expect(api.getMcpUsage).not.toHaveBeenCalled();
  });

  it('asks for a muster session instead of reading the usage', async () => {
    mockAuthenticated = false;
    const api = await renderAt(`${BASE}/jira/usage`);

    expect(
      screen.getByText(/Usage figures need a Muster session/),
    ).toBeInTheDocument();
    expect(api.getMcpUsage).not.toHaveBeenCalled();
  });

  it("is not on muster's own page, whose own tools no connector counts", async () => {
    const api = await renderAt(`${BASE}/muster/usage`);

    expect(
      await screen.findByRole('tab', { name: /Tools/, selected: true }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Usage' })).toBeNull();
    expect(api.getMcpUsage).not.toHaveBeenCalled();
  });
});

describe('ConnectorPage at phone width', () => {
  let layout: MockedLayout;
  beforeEach(() => {
    layout = mockPhoneLayout();
  });
  afterEach(() => layout.restore());

  it('keeps Edit and the menu in the header, and the facts on the Details tab', async () => {
    await renderAt(`${BASE}/jira/details`);

    // The header holds one button and the menu: nothing to overflow.
    expect(headerButtons()).toEqual(['Edit', 'More actions']);
    // No facts fold-out above the content any more: the tab holds them.
    expect(screen.queryByRole('button', { name: 'Details' })).toBeNull();
    expect(
      screen.getByRole('tab', { name: 'Details', selected: true }),
    ).toBeInTheDocument();
    const facts = screen.getByRole('region', { name: 'Connector details' });
    expect(
      within(facts).getByText('1 of 1 instance healthy'),
    ).toBeInTheDocument();
    const foldOut = screen.getByRole('button', { name: 'Technical details' });
    expect(
      facts.compareDocumentPosition(foldOut) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await userEvent.click(foldOut);
    expect(
      screen.getByText('https://jira.example.test/mcp'),
    ).toBeInTheDocument();
  });
});

describe('ConnectorPage Details tab', () => {
  const foldOut = () =>
    screen.getByRole('button', { name: 'Technical details' });
  /** A fact of the fold-out's Resource card, by its label. */
  const resourceFact = (label: string) =>
    within(
      screen.getByRole('heading', { name: 'Resource' }).closest('article')!,
    )
      .getByText(label)
      .closest('dt')?.nextElementSibling;

  it('folds the connector resource under the facts', async () => {
    await renderAt(`${BASE}/jira/details`);

    expect(foldOut()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading', { name: 'Resource' })).toBeNull();

    await userEvent.click(foldOut());
    expect(resourceFact('Namespace')).toHaveTextContent(/^agent-platform$/);
    expect(resourceFact('Name')).toHaveTextContent(/^jira$/);
    expect(
      screen.getByRole('heading', { name: 'Authentication' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('https://jira.example.test/mcp'),
    ).toBeInTheDocument();
  });

  it('reads at the page body size, facts and technical details alike', async () => {
    await renderAt(`${BASE}/jira/details`);
    await userEvent.click(foldOut());

    // FactList sets its labels and values, Mono among them, in bui's
    // body-medium (14px) inside the shell.
    for (const text of ['1 of 1 instance healthy', 'Auto start']) {
      expect(screen.getByText(text)).toHaveAttribute(
        'data-variant',
        'body-medium',
      );
    }
    expect(
      within(resourceFact('Name') as HTMLElement).getByText('jira'),
    ).toHaveAttribute('data-variant', 'body-medium');
  });

  it("lists a family's facts and one instance's technical details", async () => {
    await renderAt(`${BASE}/kubernetes/details`);

    expect(
      within(
        screen.getByRole('region', { name: 'Connector details' }),
      ).getByText('1 of 2 instances healthy'),
    ).toBeInTheDocument();
    // A failed instance does not open the family's fold-out: the Instances
    // tab says which one.
    expect(foldOut()).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(foldOut());
    expect(
      screen.getByText(/each instance's own configuration, health and/),
    ).toBeInTheDocument();
  });

  it('keeps the resource name of a connector with a display name in its technical details', async () => {
    mockServers = [
      makeServer({ name: 'mcp-jira', displayName: 'Acme Jira' }),
      ...makeServers(),
    ];
    await renderAt(`${BASE}/mcp-jira/details`);
    await userEvent.click(foldOut());

    expect(resourceFact('Name')).toHaveTextContent(/^mcp-jira$/);
  });

  it('opens the fold-out on arrival while Muster reports the connector failed', async () => {
    mockServers = [
      ...makeServers(),
      makeServer({ name: 'linear', state: 'Failed' }),
    ];
    await renderAt(`${BASE}/linear/details`);

    expect(foldOut()).toHaveAttribute('aria-expanded', 'true');
    expect(resourceFact('Name')).toHaveTextContent(/^linear$/);
  });

  it("is not on muster's own page, whose address leads to its tools", async () => {
    await renderAt(`${BASE}/muster/details`);

    expect(
      await screen.findByRole('tab', { name: /^Tools/, selected: true }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Details' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Technical details' }),
    ).toBeNull();
  });
});
