import { useState } from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { analyticsApiRef } from '@backstage/frontend-plugin-api';
import {
  mockApis,
  renderInTestApp,
  TestApiProvider,
} from '@backstage/frontend-test-utils';
import {
  musterApiRef,
  MCPServer,
  type MCPServerState,
} from '@giantswarm/backstage-plugin-muster-react';
import { MusterInstanceContext } from '../MusterInstanceProvider';
import { makeTestMusterInstance } from '../MusterInstanceProvider/testInstance';
import type { ConnectorWriter } from '../../hooks/useConnectorWriter';
import {
  ConfirmActionDialog,
  LiveAction,
  OAUTH_SIGN_IN_GATE,
  serverLiveActions,
} from './serverActions';

/** connector-manager writing the connector at `location`. */
function managerWriter(
  location: { name: string; organization?: string; public?: true },
  kustomization?: string,
): ConnectorWriter {
  return {
    kind: 'connector-manager',
    location,
    updateConnector: true,
    deleteConnector: true,
    connectorReadPending: false,
    kustomization,
    etag: undefined,
  };
}

const analyticsApi = mockApis.analytics.mock();

beforeEach(() => jest.mocked(analyticsApi.captureEvent).mockClear());

function makeServer(options: {
  state?: MCPServerState;
  authType?: 'oauth' | 'none' | 'sigv4';
  suspended?: boolean;
}): MCPServer {
  return new MCPServer(
    {
      apiVersion: 'muster.giantswarm.io/v1alpha1',
      kind: 'MCPServer',
      metadata: { name: 'miro' },
      spec: {
        type: 'streamable-http',
        url: 'https://mcp.miro.com/',
        ...(options.suspended !== undefined
          ? { suspended: options.suspended }
          : {}),
        ...(options.authType ? { auth: { type: options.authType } } : {}),
      },
      ...(options.state ? { status: { state: options.state } } : {}),
    } as never,
    'gazelle',
  );
}

describe('serverLiveActions', () => {
  it('offers Deactivate and Reconnect, never Activate, for an active server', () => {
    const live = serverLiveActions(makeServer({ state: 'Connected' }));
    expect(live.deactivate?.tool).toBe('core_service_stop');
    expect(live.reconnect?.tool).toBe('core_service_restart');
    expect(live.activate).toBeUndefined();
    expect(live.remove).toMatchObject({
      tool: 'core_mcpserver_delete',
      args: { name: 'miro' },
      destructive: true,
    });
  });

  it('offers only Activate for a suspended server', () => {
    const live = serverLiveActions(
      makeServer({ state: 'Disconnected', suspended: true }),
    );
    expect(live.activate?.tool).toBe('core_service_start');
    expect(live.deactivate).toBeUndefined();
    expect(live.reconnect).toBeUndefined();
  });

  it('gates Reconnect for an OAuth server waiting on a sign-in', () => {
    expect(
      serverLiveActions(
        makeServer({ state: 'Auth Required', authType: 'oauth' }),
      ).reconnectGate,
    ).toBe(OAUTH_SIGN_IN_GATE);
  });

  it.each([
    ['a failed OAuth server (the retry path)', 'Failed', 'oauth'],
    ['a non-OAuth server in Auth Required', 'Auth Required', 'none'],
    ['a sigv4 server, where reconnecting is the remedy', 'Failed', 'sigv4'],
  ] as const)('keeps Reconnect for %s', (_, state, authType) => {
    expect(
      serverLiveActions(makeServer({ state, authType })).reconnectGate,
    ).toBeUndefined();
  });
});

describe('serverLiveActions where connector-manager writes', () => {
  it.each([
    ["one of the platform's Public connectors", { name: 'miro' }],
    ["an organization's connector", { name: 'miro', organization: 'acme' }],
    [
      "an organization's public connector",
      { name: 'miro', organization: 'acme', public: true as const },
    ],
  ])(
    'acts on %s at its location through connector-manager',
    (_case, location) => {
      const live = serverLiveActions(
        makeServer({ state: 'Connected' }),
        managerWriter(location),
      );
      expect(live.deactivate).toMatchObject({
        tool: 'x_connector-manager_suspend_connector',
        args: { ...location, suspended: true },
      });
      expect(live.reconnect).toMatchObject({
        tool: 'x_connector-manager_restart_connector',
        args: location,
      });
      expect(live.remove).toMatchObject({
        tool: 'x_connector-manager_delete_connector',
        args: location,
        destructive: true,
      });
      expect(
        serverLiveActions(
          makeServer({ state: 'Disconnected', suspended: true }),
          managerWriter(location),
        ).activate,
      ).toMatchObject({
        tool: 'x_connector-manager_suspend_connector',
        args: { ...location, suspended: false },
      });
    },
  );

  it('opens pull requests for a connector managed in git, without Reconnect', () => {
    const live = serverLiveActions(
      makeServer({ state: 'Connected' }),
      managerWriter({ name: 'miro' }, 'flux-system/connectors'),
    );
    expect(live.deactivate).toMatchObject({
      args: { name: 'miro', mode: 'commit', suspended: true },
      commit: true,
    });
    expect(live.remove).toMatchObject({
      args: { name: 'miro', mode: 'commit' },
      commit: true,
    });
    expect(live.reconnect).toBeUndefined();
  });

  it('offers nothing for a Platform server, which connector-manager does not write', () => {
    expect(
      serverLiveActions(makeServer({ state: 'Connected' }), {
        kind: 'platform-server',
      }),
    ).toEqual({});
  });
});

/** Two buttons standing in for the header's menu, one dialog. */
function Harness({
  server,
  onDone,
  writer,
}: {
  server: MCPServer;
  onDone?: (action: LiveAction) => void;
  writer?: ConnectorWriter;
}) {
  const live = serverLiveActions(server, writer);
  const [action, setAction] = useState<LiveAction | undefined>();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setAction(live.deactivate);
          setOpen(true);
        }}
      >
        open deactivate
      </button>
      <button
        type="button"
        onClick={() => {
          setAction(live.reconnect);
          setOpen(true);
        }}
      >
        open reconnect
      </button>
      <ConfirmActionDialog
        server={server}
        action={action}
        open={open}
        onClose={() => setOpen(false)}
        onDone={onDone}
      />
    </>
  );
}

async function renderDialog(
  options: {
    callTool?: jest.Mock;
    onDone?: (action: LiveAction) => void;
    writer?: ConnectorWriter;
  } = {},
) {
  const retry = jest.fn();
  const callTool = options.callTool ?? jest.fn(async () => ({}));
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const invalidateQueries = jest.spyOn(queryClient, 'invalidateQueries');
  await renderInTestApp(
    <TestApiProvider
      apis={[
        [musterApiRef, { callTool }],
        [analyticsApiRef, analyticsApi],
      ]}
    >
      <QueryClientProvider client={queryClient}>
        <MusterInstanceContext.Provider
          value={makeTestMusterInstance({ retry })}
        >
          <Harness
            server={makeServer({ state: 'Connected' })}
            onDone={options.onDone}
            writer={options.writer}
          />
        </MusterInstanceContext.Provider>
      </QueryClientProvider>
    </TestApiProvider>,
  );
  return { retry, callTool, invalidateQueries };
}

/**
 * A muster mutation writes the CR synchronously, so the UI must refetch the
 * CRD reads right after a successful call instead of waiting for the next
 * background poll (up to 30s, longer in an unfocused tab where react-query
 * pauses `refetchInterval`).
 */
describe('ConfirmActionDialog', () => {
  it('says what muster will do, runs the tool and refetches the reads', async () => {
    const onDone = jest.fn();
    const { retry, callTool, invalidateQueries } = await renderDialog({
      onDone,
    });

    await userEvent.click(
      screen.getByRole('button', { name: 'open deactivate' }),
    );
    expect(
      await screen.findByText(/Muster disconnects it/),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(
      await screen.findByText(/Done\. The connection status may take/),
    ).toBeInTheDocument();
    expect(callTool).toHaveBeenCalledWith(
      'core_service_stop',
      { name: 'miro' },
      'gazelle',
    );
    expect(retry).toHaveBeenCalled();
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['muster', 'servers', 'gazelle'],
    });
    expect(onDone).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'core_service_stop' }),
    );
    expect(analyticsApi.captureEvent).toHaveBeenCalledTimes(1);
    expect(analyticsApi.captureEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'Muster.mcpServerConnectionChanged',
        attributes: { change: 'deactivated' },
      }),
    );
  });

  it("opens the next action fresh, not on the last one's result", async () => {
    await renderDialog();

    await userEvent.click(
      screen.getByRole('button', { name: 'open deactivate' }),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Confirm' }),
    );
    await screen.findByText(/Done\. The connection status may take/);
    const closes = screen.getAllByRole('button', { name: 'Close' });
    await userEvent.click(closes[closes.length - 1]);

    await userEvent.click(
      screen.getByRole('button', { name: 'open reconnect' }),
    );

    expect(
      await screen.findByRole('button', { name: 'Confirm' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Done\. The connection status may take/),
    ).not.toBeInTheDocument();
  });

  it('neither refetches nor reports done when the mutation fails', async () => {
    const onDone = jest.fn();
    const { retry } = await renderDialog({
      callTool: jest.fn(() => Promise.reject(new Error('boom'))),
      onDone,
    });

    await userEvent.click(
      screen.getByRole('button', { name: 'open deactivate' }),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Confirm' }),
    );

    expect(await screen.findByText('boom')).toBeInTheDocument();
    expect(retry).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
  });

  it("runs connector-manager's tool and shows the pull request a commit opened", async () => {
    const onDone = jest.fn();
    const callTool = jest.fn(async () =>
      JSON.stringify({
        mode: 'commit',
        dryRun: false,
        commit: {
          repository: 'example/platform-config',
          base: 'main',
          pullRequest: 'https://github.com/example/platform-config/pull/7',
          number: 7,
          author: 'jane',
        },
        next: 'Flux applies the change once the pull request merges.',
      }),
    );
    await renderDialog({
      callTool,
      onDone,
      writer: managerWriter({ name: 'miro' }, 'flux-system/connectors'),
    });

    await userEvent.click(
      screen.getByRole('button', { name: 'open deactivate' }),
    );
    expect(
      await screen.findByText(/Opens a pull request that turns it off/),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(
      await screen.findByText('Pull request #7 opened as jane'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Review pull request/ }),
    ).toHaveAttribute(
      'href',
      'https://github.com/example/platform-config/pull/7',
    );
    expect(
      screen.getByText(/Flux applies the change once the pull request merges/),
    ).toBeInTheDocument();
    expect(callTool).toHaveBeenCalledWith(
      'x_connector-manager_suspend_connector',
      { name: 'miro', mode: 'commit', suspended: true },
      'gazelle',
      { urlElicitation: true },
    );
    expect(onDone).toHaveBeenCalledWith(
      expect.objectContaining({ commit: true }),
    );
  });

  it("shows connector-manager's own refusal", async () => {
    await renderDialog({
      callTool: jest.fn(() =>
        Promise.reject(
          new Error(
            'forbidden: you may not update connectors (mcpservers.muster.giantswarm.io) in namespace org-acme',
          ),
        ),
      ),
      writer: managerWriter({ name: 'miro', organization: 'acme' }),
    });

    await userEvent.click(
      screen.getByRole('button', { name: 'open deactivate' }),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Confirm' }),
    );

    expect(
      await screen.findByText(
        'forbidden: you may not update connectors (mcpservers.muster.giantswarm.io) in namespace org-acme',
      ),
    ).toBeInTheDocument();
  });
});
