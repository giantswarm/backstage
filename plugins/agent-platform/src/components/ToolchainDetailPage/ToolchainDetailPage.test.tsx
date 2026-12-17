import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { analyticsApiRef } from '@backstage/frontend-plugin-api';
import { mockApis } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import type { ToolchainDescribeResult } from '../../lib/toolchainManager';
import { toolchainsRouteRef } from '../../routes';
import { ToolchainDetailPage } from './ToolchainDetailPage';

const mockDescribe = jest.fn();
const mockUsage = jest.fn();
const mockDeprecate = jest.fn();
const mockDescribeTool = jest.fn();
const analyticsApi = mockApis.analytics.mock();
jest.mock('@giantswarm/backstage-plugin-muster-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-muster-react'),
  useMusterPluginApi: () => ({ describeTool: mockDescribeTool }),
}));
jest.mock('../../hooks/useAgentManager', () => ({
  useAgentManagerClient: () => ({ getToolchainUsage: mockUsage }),
}));
jest.mock('../../hooks/useToolchainManager', () => ({
  useToolchainManagerClient: () => ({ deprecateToolchain: mockDeprecate }),
  useToolchainManagerAvailability: () => ({
    isAvailable: true,
    isLoading: false,
  }),
  useToolchainDescription: (
    _installation: string,
    _name: string,
    options: { source?: string; version?: string },
  ) => mockDescribe(options.version, options.source),
  useToolchainSources: () => ({
    data: {
      status: 'ok',
      sources: [
        {
          name: 'agent-toolchains',
          repository: 'giantswarm/agent-toolchains',
          url: 'https://github.com/giantswarm/agent-toolchains',
        },
      ],
    },
  }),
}));
jest.mock('@giantswarm/backstage-plugin-ui-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-ui-react'),
  FileView: (props: { content: string }) => <pre>{props.content}</pre>,
}));

function described(version: string): ToolchainDescribeResult {
  return {
    toolchain: {
      name: 'go',
      source: 'agent-toolchains',
      repository: 'giantswarm/agent-toolchains',
      version,
      image: `gsoci.azurecr.io/giantswarm/agent-toolchains/go:${version.slice(1)}`,
      versions: ['v0.2.0', 'v0.1.0'],
      harnesses: ['claude', 'codex'],
      tools: [
        { name: 'gofmt', version: 'gofmt -h' },
        { name: 'go', version: 'go version' },
      ],
      packages: { go: version === 'v0.2.0' ? '1.25.3-r0' : '1.24.9-r0' },
      egress: ['https://proxy.golang.org'],
      written: true,
      dockerfile: `# go ${version}`,
    },
  };
}

beforeEach(() => {
  jest.mocked(analyticsApi.captureEvent).mockClear();
  mockUsage.mockReset();
  mockDeprecate.mockReset();
  mockDescribeTool.mockReset().mockResolvedValue({});
  mockDescribe.mockReset();
  mockDescribe.mockImplementation((version?: string) => ({
    isPending: false,
    error: null,
    data: described(version ? `v${version}` : 'v0.2.0'),
  }));
});

function renderPage(path?: string) {
  return renderInTestApp(
    <QueryClientProvider client={new QueryClient()}>
      <ToolchainDetailPage installation="gazelle" name="go" />
    </QueryClientProvider>,
    {
      apis: [[analyticsApiRef, analyticsApi]],
      mountedRoutes: { '/customize/toolchains': toolchainsRouteRef },
      ...(path ? { initialRouteEntries: [path] } : {}),
    },
  );
}

describe('ToolchainDetailPage', () => {
  it('previews usage and only deprecates the selected version after confirmation', async () => {
    mockUsage.mockResolvedValue({
      agents: [
        { namespace: 'org-example', name: 'reviewer', toolchain: 'go@v0.2.0' },
      ],
      sessions: [
        { id: 'existing-session', namespace: 'org-example', agent: 'reviewer' },
      ],
    });
    mockDeprecate.mockResolvedValue({ deprecated: true, changed: true });

    await renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Deprecate' }),
    );
    const dialog = screen.getByRole('dialog');
    expect(
      await within(dialog).findByText(/existing-session/),
    ).toBeInTheDocument();
    expect(mockUsage).toHaveBeenCalledWith('go');
    expect(mockDeprecate).not.toHaveBeenCalled();
    expect(analyticsApi.captureEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AgentPlatform.toolchainDeprecated' }),
    );

    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Deprecate version' }),
    );
    expect(
      await within(dialog).findByText('v0.2.0 deprecated'),
    ).toBeInTheDocument();
    expect(mockDeprecate).toHaveBeenCalledWith({
      name: 'go',
      source: 'giantswarm/agent-toolchains',
      version: 'v0.2.0',
      reason: undefined,
    });
    expect(analyticsApi.captureEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'AgentPlatform.toolchainDeprecated',
        attributes: {},
      }),
    );
  });

  it('blocks confirmation when the usage preview fails', async () => {
    mockUsage.mockRejectedValue(new Error('Usage is unavailable'));
    await renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Deprecate' }),
    );
    const dialog = screen.getByRole('dialog');
    expect(
      await within(dialog).findByText('Usage is unavailable'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Deprecate version' }),
    ).toBeDisabled();
    expect(mockDeprecate).not.toHaveBeenCalled();
  });

  it('hides deprecation when the server does not expose the write', async () => {
    mockDescribeTool.mockImplementation((name: string) =>
      name.endsWith('_deprecate_toolchain')
        ? Promise.reject(new Error('Tool not found'))
        : Promise.resolve({}),
    );
    await renderPage();
    expect(mockDescribeTool).toHaveBeenCalledWith(
      'x_toolchain-manager_deprecate_toolchain',
      'gazelle',
    );
    expect(screen.queryByRole('button', { name: 'Deprecate' })).toBeNull();
  });

  it("shows the newest version's tools, Harnesses, pins and egress", async () => {
    await renderPage();

    expect(screen.getByRole('heading', { name: 'go' })).toBeInTheDocument();
    const tools = screen.getAllByRole('row').map(row => row.textContent);
    expect(tools.some(text => text?.startsWith('go'))).toBe(true);
    expect(screen.getByText('go version')).toBeInTheDocument();
    expect(screen.getByText('claude, codex')).toBeInTheDocument();
    expect(screen.getByText('go 1.25.3-r0')).toBeInTheDocument();
    expect(screen.getByText('https://proxy.golang.org')).toBeInTheDocument();
    expect(screen.getByText('# go v0.2.0')).toBeInTheDocument();
    // The source repository is on GitHub: a new tab, and it says so.
    const source = screen.getByRole('link', {
      name: 'giantswarm/agent-toolchains (opens in a new tab)',
    });
    expect(source).toHaveAttribute(
      'href',
      'https://github.com/giantswarm/agent-toolchains',
    );
    expect(source).toHaveAttribute('target', '_blank');
    expect(source).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('describes the source named in the address', async () => {
    await renderPage('/?source=acme');

    expect(mockDescribe).toHaveBeenLastCalledWith(undefined, 'acme');
  });

  it('switches to an older version', async () => {
    await renderPage();

    await userEvent.click(screen.getByRole('button', { name: /Version/ }));
    await userEvent.click(
      within(screen.getByRole('listbox')).getByRole('option', {
        name: '0.1.0',
      }),
    );

    expect(mockDescribe).toHaveBeenLastCalledWith('0.1.0', undefined);
    expect(await screen.findByText('go 1.24.9-r0')).toBeInTheDocument();
  });

  it('says why it cannot read the toolchain', async () => {
    mockDescribe.mockReturnValue({
      isPending: false,
      error: new Error('toolchain go has no published version v9.9.9'),
      data: undefined,
    });
    await renderPage();

    expect(screen.getByText('go could not be read')).toBeInTheDocument();
    expect(
      screen.getByText('toolchain go has no published version v9.9.9'),
    ).toBeInTheDocument();
  });
});
