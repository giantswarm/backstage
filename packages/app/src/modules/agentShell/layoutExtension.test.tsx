import {
  createFrontendPlugin,
  FeatureFlagState,
  PageBlueprint,
} from '@backstage/frontend-plugin-api';
import { mockApis, renderTestApp } from '@backstage/frontend-test-utils';
import {
  ShellDocumentTitle,
  useShellScope,
} from '@giantswarm/backstage-plugin-ui-react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { useNavigate } from 'react-router-dom';
import { agentPlatformPlugin } from '@giantswarm/backstage-plugin-agent-platform';
import { navModule } from '../nav';
import { AGENT_SHELL_FLAG } from './predicates';
import { homeRouteRef } from './routes';
import { agentShellModule } from './index';

// How often the session panel's stand-in mounted.
const mockSessionPanelMounts = { count: 0 };

jest.mock('@giantswarm/backstage-plugin-agent-platform', () => {
  const { createRouteRef } = jest.requireActual(
    '@backstage/frontend-plugin-api',
  );
  // The real Sessions route, which the real page below mounts.
  const { agentPlatformPlugin: actual } = jest.requireActual(
    '@giantswarm/backstage-plugin-agent-platform',
  );
  return {
    AGENT_SHELL_FLAG: 'agent-platform-shell',
    agentPlatformPlugin: {
      routes: {
        sessions: actual.routes.sessions,
        usage: createRouteRef(),
        agents: createRouteRef(),
        skills: createRouteRef(),
        models: createRouteRef(),
        profile: createRouteRef(),
        organizations: createRouteRef(),
      },
    },
    RecentSessions: () => null,
    useOrganizationsAvailable: () => false,
    // The session panel: reports what it sees of the shell's providers, and
    // counts its mounts, so a test can tell it stays across navigation.
    SessionPanelGate: function MockSessionPanelGate() {
      const { useContext, useEffect } = jest.requireActual('react');
      const ui = jest.requireActual('@giantswarm/backstage-plugin-ui-react');
      const router = jest.requireActual('react-router-dom');
      const navigate = router.useNavigate();
      const inShell = ui.useShellScope();
      const timeZone = ui.useDateTimeZone();
      const vocabulary = useContext(ui.TagVocabularyContext);
      useEffect(() => {
        mockSessionPanelMounts.count += 1;
      }, []);
      // As the real one, nothing in the DOM off the shell.
      if (!inShell) {
        return null;
      }
      return (
        <div
          data-testid="session-panel"
          data-in-shell={String(inShell)}
          data-time-zone={timeZone}
          data-tag-vocabulary={String(vocabulary !== undefined)}
        >
          <button onClick={() => navigate('/')}>Go home</button>
          <button onClick={() => navigate('/stub')}>Go classic</button>
        </div>
      );
    },
  };
});

jest.mock('@giantswarm/backstage-plugin-muster', () => {
  const { createRouteRef } = jest.requireActual(
    '@backstage/frontend-plugin-api',
  );
  return {
    __esModule: true,
    default: {
      routes: { mcpServers: createRouteRef(), workflows: createRouteRef() },
    },
  };
});

jest.mock('@giantswarm/backstage-plugin-gs', () => ({
  ClusterAccessConnector: () => null,
  ClusterAccessStatusSidebarItem: () => (
    <div data-testid="cluster-access-item" />
  ),
}));
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  gsAuthProvidersApiRef: { id: 'plugin.gs.auth-providers' },
  useMainSessionEnd: () => undefined,
}));

jest.mock('@backstage/plugin-user-settings', () => ({
  UserSettingsSignInAvatar: () => null,
  Settings: () => null,
}));

/**
 * A page that reports whether shared components see the shell's scope, and
 * titles the document as a shell page does.
 */
function StubPage({ testId, children }: { testId: string; children: string }) {
  const navigate = useNavigate();
  return (
    <div data-testid={testId} data-in-shell={String(useShellScope())}>
      <button onClick={() => navigate('/usage')}>Back to usage</button>
      <ShellDocumentTitle title={children} />
      {children}
    </div>
  );
}

const stubPagePlugin = createFrontendPlugin({
  pluginId: 'stub',
  extensions: [
    // A classic-portal route, outside the agent area.
    PageBlueprint.make({
      params: {
        path: '/stub',
        noHeader: true,
        loader: async () => <StubPage testId="stub-page">Stub</StubPage>,
      },
    }),
    // A route inside the agent area.
    PageBlueprint.make({
      name: 'agent-area',
      params: {
        path: '/usage',
        routeRef: agentPlatformPlugin.routes.usage,
        noHeader: true,
        loader: async () => <StubPage testId="agent-stub-page">Agent</StubPage>,
      },
    }),
    // The shell's home, where the classic sidebar's cross-link leads; the
    // home module mounts it in the app.
    PageBlueprint.make({
      name: 'home',
      params: {
        path: '/',
        routeRef: homeRouteRef,
        noHeader: true,
        loader: async () => <StubPage testId="home-stub-page">Home</StubPage>,
      },
    }),
  ],
});

// Generated class-name counters and React ids differ between two renders.
function normalized(html: string): string {
  return (
    html
      .replace(/-\d+\b/g, '-N')
      .replace(/\br\d+\b/g, 'rN')
      // React's useId counts in base 32 (`ra`, `r1f`): an id derived from
      // one (the logo's gradient, `gs-logo-ant-ra`) ends in letters once a
      // run has handed out ten ids, which follows from the tests before and
      // not from the chrome.
      .replace(/-r[0-9a-v]+(?=[")])/g, '-rN')
  );
}

function renderApp(
  flag: FeatureFlagState,
  { withShellModule = true, route = '/stub' } = {},
) {
  return renderTestApp({
    features: [
      navModule,
      ...(withShellModule ? [agentShellModule] : []),
      stubPagePlugin,
    ],
    initialRouteEntries: [route],
    apis: [
      mockApis.featureFlags({ initialStates: { [AGENT_SHELL_FLAG]: flag } }),
    ],
  });
}

afterEach(() => {
  delete document.documentElement.dataset.agentShell;
});

describe('the app layout', () => {
  it('renders the classic sidebar and the page as before while the flag is off', async () => {
    renderApp(FeatureFlagState.None);

    expect(await screen.findByTestId('stub-page')).toBeInTheDocument();
    expect(screen.getByTestId('cluster-access-item')).toBeInTheDocument();
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
    expect(document.getElementById('content')).toBeNull();
  });

  it('adds nothing to the DOM while the flag is off', async () => {
    const withShell = renderApp(FeatureFlagState.None);
    await screen.findByTestId('stub-page');
    await screen.findByRole('img', { name: 'Giant Swarm' });
    const shellHtml = normalized(withShell.container.innerHTML);
    withShell.unmount();

    const without = renderApp(FeatureFlagState.None, {
      withShellModule: false,
    });
    await screen.findByTestId('stub-page');
    await screen.findByRole('img', { name: 'Giant Swarm' });

    expect(normalized(without.container.innerHTML)).toBe(shellHtml);
  });

  it('keeps the classic chrome on agent-area routes while the flag is off', async () => {
    renderApp(FeatureFlagState.None, { route: '/usage' });

    expect(await screen.findByTestId('agent-stub-page')).toBeInTheDocument();
    expect(screen.getByTestId('cluster-access-item')).toBeInTheDocument();
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
    expect(document.documentElement).not.toHaveAttribute('data-agent-shell');
  });

  it('puts an agent-area page in the shell’s main region next to the rail while the flag is on', async () => {
    renderApp(FeatureFlagState.Active, { route: '/usage' });

    const page = await screen.findByTestId('agent-stub-page');
    expect(screen.getByRole('main')).toContainElement(page);
    expect(screen.getByRole('main')).toHaveAttribute('id', 'content');
    expect(
      screen.getByRole('link', { name: 'Skip to content' }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('cluster-access-item')).not.toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('data-agent-shell', '');
  });

  it('mounts the session panel inside the shell’s providers, once, across pages', async () => {
    mockSessionPanelMounts.count = 0;
    renderApp(FeatureFlagState.Active, { route: '/usage' });

    await screen.findByTestId('agent-stub-page');
    const panel = screen.getByTestId('session-panel');
    // Outside the main region, beside the routes.
    expect(screen.getByRole('main')).not.toContainElement(panel);
    expect(panel).toHaveAttribute('data-in-shell', 'true');
    expect(panel).toHaveAttribute('data-time-zone', 'local');
    expect(panel).toHaveAttribute('data-tag-vocabulary', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Go home' }));
    await screen.findByTestId('home-stub-page');
    fireEvent.click(screen.getByRole('button', { name: 'Go classic' }));
    await screen.findByTestId('stub-page');
    // On a classic page it sees the classic scope, and hides itself there,
    // still mounted.
    expect(screen.queryByTestId('session-panel')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to usage' }));
    await screen.findByTestId('agent-stub-page');
    expect(screen.getByTestId('session-panel')).toHaveAttribute(
      'data-time-zone',
      'local',
    );
    expect(mockSessionPanelMounts.count).toBe(1);
  });

  it('ends a shell page’s document title with the product', async () => {
    renderApp(FeatureFlagState.Active, { route: '/usage' });

    await screen.findByTestId('agent-stub-page');
    await waitFor(() => expect(document.title).toBe('Agent · Agent Platform'));
  });

  it('keeps the classic sidebar and theme on routes outside the agent area while the flag is on', async () => {
    renderApp(FeatureFlagState.Active);

    expect(await screen.findByTestId('stub-page')).toBeInTheDocument();
    expect(screen.getByTestId('cluster-access-item')).toBeInTheDocument();
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
    expect(document.getElementById('content')).toBeNull();
    expect(document.documentElement).not.toHaveAttribute('data-agent-shell');
  });

  it('cross-links the classic sidebar to the agent shell in a new tab while the flag is on', async () => {
    renderApp(FeatureFlagState.Active);

    await screen.findByTestId('stub-page');
    const crossLink = screen.getByRole('link', { name: /Agent Platform/ });
    expect(crossLink).toHaveAttribute('href', '/');
    expect(crossLink).toHaveAttribute('target', '_blank');
  });

  it('offers no agent-shell cross-link while the flag is off', async () => {
    renderApp(FeatureFlagState.None);

    await screen.findByTestId('stub-page');
    expect(
      screen.queryByRole('link', { name: /Agent Platform/ }),
    ).not.toBeInTheDocument();
  });

  describe('per the deployment’s portals (no flag set)', () => {
    // No mocked FeatureFlagsApi: the shell module's own, config-aware one
    // decides, as in the real app.
    function renderDeployment(
      portals: { platformPortal?: boolean; agentPlatform?: boolean },
      route: string,
    ) {
      return renderTestApp({
        features: [navModule, agentShellModule, stubPagePlugin],
        initialRouteEntries: [route],
        config: {
          app: { baseUrl: 'http://localhost:3000', portals },
          backend: { baseUrl: 'http://localhost:7007' },
        },
      });
    }

    it('serves the shell with a Platform Portal cross-link when both are on', async () => {
      renderDeployment({ platformPortal: true, agentPlatform: true }, '/usage');

      const page = await screen.findByTestId('agent-stub-page');
      expect(screen.getByRole('main')).toContainElement(page);
      expect(page).toHaveAttribute('data-in-shell', 'true');
      const portal = screen.getByRole('link', { name: 'Platform Portal' });
      expect(portal).toHaveAttribute('href', '/clusters');
      expect(portal).toHaveAttribute('target', '_blank');
      expect(document.documentElement).toHaveAttribute('data-agent-shell', '');
    });

    it('keeps the classic chrome, cross-linked, outside the agent area when both are on', async () => {
      renderDeployment({ platformPortal: true, agentPlatform: true }, '/stub');

      expect(await screen.findByTestId('stub-page')).toHaveAttribute(
        'data-in-shell',
        'false',
      );
      expect(screen.getByTestId('cluster-access-item')).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: /Agent Platform/ }),
      ).toHaveAttribute('target', '_blank');
    });

    it('serves the shell without a Platform Portal item on an agent-only deployment', async () => {
      renderDeployment(
        { platformPortal: false, agentPlatform: true },
        '/usage',
      );

      const page = await screen.findByTestId('agent-stub-page');
      expect(screen.getByRole('main')).toContainElement(page);
      expect(
        screen.getByRole('navigation', { name: 'Main' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: 'Platform Portal' }),
      ).not.toBeInTheDocument();
      expect(document.documentElement).toHaveAttribute('data-agent-shell', '');
    });

    it('still serves a classic page reached by URL on an agent-only deployment, linking home in the same tab', async () => {
      renderDeployment({ platformPortal: false, agentPlatform: true }, '/stub');

      expect(await screen.findByTestId('stub-page')).toBeInTheDocument();
      expect(screen.queryByRole('main')).not.toBeInTheDocument();
      const home = screen.getByRole('link', { name: /Agent Platform/ });
      expect(home).toHaveAttribute('href', '/');
      expect(home).not.toHaveAttribute('target');
    });

    it('is the classic portal everywhere on a platform-only deployment', async () => {
      renderDeployment(
        { platformPortal: true, agentPlatform: false },
        '/usage',
      );

      expect(await screen.findByTestId('agent-stub-page')).toBeInTheDocument();
      expect(screen.getByTestId('cluster-access-item')).toBeInTheDocument();
      expect(screen.queryByRole('main')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('navigation', { name: 'Main' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: /Agent Platform/ }),
      ).not.toBeInTheDocument();
      expect(document.documentElement).not.toHaveAttribute('data-agent-shell');
    });
  });
});

describe('the Agent Platform per portal mode', () => {
  // The real `page:agent-platform/sessions` (the module mock above stands in
  // for the package everywhere else), its router stubbed. Enabled by default,
  // so the portal mode alone decides; the off cases also list it in
  // `app.extensions`, to show that changes nothing. No mocked
  // FeatureFlagsApi: the deployment's `app.portals` decides, through the
  // shell module's own one.
  const { agentPlatformPlugin: realAgentPlatformPlugin } = jest.requireActual(
    '@giantswarm/backstage-plugin-agent-platform',
  );
  const agentPlatform = createFrontendPlugin({
    pluginId: 'agent-platform',
    extensions: [
      realAgentPlatformPlugin
        .getExtension('page:agent-platform/sessions')
        .override({
          params: {
            path: '/sessions',
            noHeader: true,
            loader: async () => <div>Sessions content</div>,
          },
        }),
    ],
  });

  // The classic route and the home: the agent-area stub above would answer
  // `/usage` itself.
  const classicPagePlugin = createFrontendPlugin({
    pluginId: 'stub',
    extensions: [
      PageBlueprint.make({
        params: {
          path: '/stub',
          noHeader: true,
          loader: async () => <StubPage testId="stub-page">Stub</StubPage>,
        },
      }),
      // The shell's home, where the classic sidebar's link leads.
      PageBlueprint.make({
        name: 'home',
        params: {
          path: '/',
          routeRef: homeRouteRef,
          noHeader: true,
          loader: async () => <StubPage testId="home-stub-page">Home</StubPage>,
        },
      }),
    ],
  });

  function renderPortal(
    portals: { platformPortal?: boolean; agentPlatform?: boolean },
    route: string,
    extensions: string[] = [],
  ) {
    return renderTestApp({
      features: [navModule, agentShellModule, classicPagePlugin, agentPlatform],
      initialRouteEntries: [route],
      config: {
        app: {
          baseUrl: 'http://localhost:3000',
          portals,
          extensions,
        },
        backend: { baseUrl: 'http://localhost:7007' },
      },
    });
  }

  describe('with the Agent Platform off (unset or false)', () => {
    it.each([
      [{}, []],
      [{ agentPlatform: false }, []],
      [{}, ['page:agent-platform/sessions']],
    ])(
      'draws nothing of it in the classic portal (%j, extensions %j)',
      async (portals, extensions) => {
        renderPortal(portals, '/stub', extensions);

        expect(await screen.findByTestId('stub-page')).toBeInTheDocument();
        expect(screen.getByTestId('cluster-access-item')).toBeInTheDocument();
        expect(screen.queryByText(/Agent Platform/)).not.toBeInTheDocument();
      },
    );

    it.each([[[]], [['page:agent-platform/sessions']]])(
      'routes none of its pages, in classic chrome or any other (extensions %j)',
      async extensions => {
        renderPortal({}, '/sessions', extensions);

        expect(await screen.findByText(/not found/i)).toBeInTheDocument();
        expect(screen.queryByText('Sessions content')).not.toBeInTheDocument();
        expect(screen.getByTestId('cluster-access-item')).toBeInTheDocument();
        expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
        expect(screen.queryByText(/Agent Platform/)).not.toBeInTheDocument();
      },
    );
  });

  describe('with the Agent Platform on', () => {
    it('gives the classic portal one sidebar link to the new UI and nothing else', async () => {
      renderPortal({ platformPortal: true, agentPlatform: true }, '/stub');

      expect(await screen.findByTestId('stub-page')).toBeInTheDocument();
      const links = screen.getAllByRole('link', { name: /Agent Platform/ });
      expect(links).toHaveLength(1);
      expect(links[0]).toHaveAttribute('href', '/');
      expect(links[0]).toHaveAttribute('target', '_blank');
    });

    it('renders its pages in the shell only, never in classic chrome, with no app.extensions entry', async () => {
      renderPortal({ platformPortal: true, agentPlatform: true }, '/sessions');

      const content = await screen.findByText('Sessions content');
      expect(screen.getByRole('main')).toContainElement(content);
      expect(
        screen.getByRole('navigation', { name: 'Main' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId('cluster-access-item'),
      ).not.toBeInTheDocument();
      // No classic page header or tab strip.
      expect(
        screen.queryByRole('heading', { level: 1, name: 'Agent Platform' }),
      ).not.toBeInTheDocument();
      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
      // The way back to the classic portal.
      expect(
        screen.getByRole('link', { name: 'Platform Portal' }),
      ).toHaveAttribute('href', '/clusters');
    });
  });
});
