import { FeatureFlagState } from '@backstage/frontend-plugin-api';
import { mockApis, renderTestApp } from '@backstage/frontend-test-utils';
import { screen } from '@testing-library/react';
import { navModule } from '../nav';
import { AGENT_SHELL_FLAG } from './predicates';
import { PLATFORM_SECTION_FLAG } from './platformSection';
import { SOFTWARE_SECTION_FLAG } from './softwareSection';
import { agentShellModule } from './index';

jest.mock('@giantswarm/backstage-plugin-agent-platform', () => {
  const { createRouteRef } = jest.requireActual(
    '@backstage/frontend-plugin-api',
  );
  return {
    AGENT_SHELL_FLAG: 'agent-platform-shell',
    agentPlatformPlugin: {
      routes: {
        sessions: createRouteRef(),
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
    SessionPanelGate: () => null,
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
  ClusterAccessStatusSidebarItem: () => null,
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

jest.mock('./PlatformPage', () => ({
  PlatformPage: () => <div data-testid="platform-page" />,
}));

jest.mock('./SoftwarePage', () => ({
  SoftwarePage: () => <div data-testid="software-page" />,
}));

function renderAt(
  path: string,
  { section, platform = false }: { section: boolean; platform?: boolean },
) {
  return renderTestApp({
    features: [navModule, agentShellModule],
    initialRouteEntries: [path],
    // The test app's own config is replaced, so it carries what the nav reads.
    config: {
      app: { baseUrl: 'http://localhost:3000' },
      backend: { baseUrl: 'http://localhost:7007' },
      gs: {
        features: {
          softwareSection: { enabled: section },
          platformSection: { enabled: platform },
        },
      },
    },
    apis: [
      mockApis.featureFlags({
        initialStates: {
          [AGENT_SHELL_FLAG]: FeatureFlagState.Active,
          ...(section && {
            [SOFTWARE_SECTION_FLAG]: FeatureFlagState.Active,
          }),
          ...(platform && {
            [PLATFORM_SECTION_FLAG]: FeatureFlagState.Active,
          }),
        },
      }),
    ],
  });
}

describe('the Software section', () => {
  it('is the Software page at /software, in the shell, where the deployment turned it on', async () => {
    renderAt('/software/apps', { section: true });

    expect(await screen.findByTestId('software-page')).toBeInTheDocument();
    expect(screen.getByRole('main')).toContainElement(
      screen.getByTestId('software-page'),
    );
    expect(screen.getByRole('link', { name: 'Software' })).toHaveAttribute(
      'href',
      '/software',
    );
  });

  it('puts its rail item, with the code icon, right below Platform', async () => {
    renderAt('/software/apps', { section: true, platform: true });

    const software = await screen.findByRole('link', { name: 'Software' });
    const platform = screen.getByRole('link', { name: 'Platform' });
    // Platform comes first, Software right after it.
    expect(
      platform.compareDocumentPosition(software) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const links = screen
      .getAllByRole('link')
      .map(link => link.getAttribute('href'));
    expect(links.indexOf('/software')).toBe(links.indexOf('/platform') + 1);
    // `@material-ui/icons/Code`, which draws `</>`.
    expect(software.querySelector('svg path')?.getAttribute('d')).toBe(
      'M9.4 16.6L4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0l4.6-4.6-4.6-4.6L16 6l6 6-6 6-1.4-1.4z',
    );
  });

  it('has neither a route nor a rail item while it is off', async () => {
    renderAt('/software/apps', { section: false });

    expect(await screen.findByText(/page not found/i)).toBeInTheDocument();
    expect(screen.queryByTestId('software-page')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Software' }),
    ).not.toBeInTheDocument();
  });

  it('leaves the rail as it was while it is off', async () => {
    renderAt('/customize', { section: false });

    expect(
      await screen.findByRole('link', { name: 'Customize' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Software' }),
    ).not.toBeInTheDocument();
  });
});
