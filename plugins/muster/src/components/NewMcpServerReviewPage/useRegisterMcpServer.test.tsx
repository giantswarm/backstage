import { PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { analyticsApiRef } from '@backstage/core-plugin-api';
import { mockApis, TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import {
  baseDataSet,
  inInstallation,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
import {
  musterApiRef,
  type MusterApi,
  MCPServer,
} from '@giantswarm/backstage-plugin-muster-react';
import { musterKubernetesObjectsOf } from '../../apis/fixtures';
import { musterFixtureApi } from '../../apis/fixtures/MusterFixtureApi';
import type { McpServerDefinition } from '../../lib/mcpServerDefinition';
import {
  OneTimeClientCredentials,
  useRegisterMcpServer,
  type McpServerRegistration,
} from './useRegisterMcpServer';

const callTool = jest.fn();
const describeTool = jest.fn();
/**
 * A muster from before the split connector writes unless a test says
 * otherwise: no `core_mcpserver_connect`, one update that takes everything,
 * and no connector-manager. The split is tested against the fixture muster,
 * which declares and refuses as muster does (`against muster with split
 * connector writes`), on its installation without connector-manager.
 */
const ABSENT_TOOLS = new Set([
  'core_mcpserver_connect',
  'x_connector-manager_get_connector',
]);
const musterApi = {
  callTool,
  describeTool: (name: string, installation?: string) =>
    ABSENT_TOOLS.has(name)
      ? Promise.reject(new Error(`tool not found: ${name}`))
      : describeTool(name, installation),
} as unknown as MusterApi;
const analyticsApi = mockApis.analytics.mock();

const definition: McpServerDefinition = {
  name: 'github',
  type: 'streamable-http',
  url: 'https://mcp.example.com/mcp',
  autoStart: true,
};

const registration: McpServerRegistration = {
  definition,
  installation: 'example',
  authMode: 'own-account',
  isEdit: false,
  startedFromEdit: false,
};

/** `api` on an installation whose muster serves no connector-manager. */
function withoutConnectorManager(api: MusterApi): MusterApi {
  return new Proxy(api, {
    get(target, property) {
      if (property === 'describeTool') {
        return (name: string, installation?: string) =>
          name === 'x_connector-manager_get_connector'
            ? Promise.reject(new Error(`tool not found: ${name}`))
            : target.describeTool(name, installation);
      }
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

function renderRegister(api: MusterApi = musterApi) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  const invalidateQueries = jest.spyOn(queryClient, 'invalidateQueries');
  const wrapper = ({ children }: PropsWithChildren<{}>) => (
    <TestApiProvider
      apis={[
        [musterApiRef, api],
        [analyticsApiRef, analyticsApi],
      ]}
    >
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </TestApiProvider>
  );
  return {
    ...renderHook(() => useRegisterMcpServer(), { wrapper }),
    invalidateQueries,
    /** What React Query keeps of every mutation after it settled. */
    keptVariables: () =>
      queryClient
        .getMutationCache()
        .getAll()
        .map(
          mutation =>
            mutation.state.variables as McpServerRegistration | undefined,
        ),
  };
}

/**
 * `describe_tool` of a muster whose tools take a display name or not, and
 * whose writes take a client to store unless `client` is false.
 */
function schemaWith(
  displayName: boolean,
  { client = true }: { client?: boolean } = {},
) {
  return (name: string) =>
    Promise.resolve({
      name,
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          ...(displayName ? { displayName: { type: 'string' } } : {}),
          ...(client && name !== 'core_mcpserver_validate'
            ? { clientCredentials: { type: 'object' } }
            : {}),
        },
      },
    });
}

beforeEach(() => {
  callTool.mockReset();
  callTool.mockResolvedValue({});
  describeTool.mockReset();
  describeTool.mockImplementation(schemaWith(true));
  jest.mocked(analyticsApi.captureEvent).mockClear();
});

describe('useRegisterMcpServer', () => {
  describe('with client credentials', () => {
    const SECRET = 'hubspot-s3cret';
    const withClient: McpServerDefinition = {
      ...definition,
      auth: {
        type: 'oauth',
        authorizationServer: {
          issuer: 'https://app.hubspot.com',
          clientCredentialsSecretRef: {
            name: 'github-muster-client-ab12c3d4e5',
          },
        },
      },
    };
    const sentAuth = {
      type: 'oauth',
      authorizationServer: { issuer: 'https://app.hubspot.com' },
    };
    const clientCredentials = () =>
      new OneTimeClientCredentials({
        clientId: 'hubspot-client',
        clientSecret: SECRET,
      });

    // An older muster refuses the argument as unknown: the save says what
    // it cannot do instead, and nothing is written.
    it('writes nothing to a muster whose write takes no client, and says so', async () => {
      describeTool.mockImplementation(schemaWith(true, { client: false }));
      const { result } = renderRegister();

      let error: Error | undefined;
      await act(async () => {
        await result.current
          .mutateAsync({
            ...registration,
            definition: withClient,
            clientCredentials: clientCredentials(),
          })
          .catch(e => {
            error = e;
          });
      });

      expect(error?.message).toBe(
        'Muster on this installation cannot store a client yet. Nothing was saved; choose Existing Secret to name a Secret that holds the client instead.',
      );
      expect(error?.message).not.toContain(SECRET);
      expect(callTool).not.toHaveBeenCalled();
    });

    it.each([
      [false, 'core_mcpserver_create'],
      [true, 'core_mcpserver_update'],
    ])(
      'sends them to the write only, without the old reference (isEdit %s)',
      async (isEdit, tool) => {
        const { result } = renderRegister();

        let sent: McpServerDefinition | undefined;
        await act(async () => {
          sent = await result.current.mutateAsync({
            ...registration,
            definition: withClient,
            isEdit,
            clientCredentials: clientCredentials(),
          });
        });

        expect(callTool.mock.calls).toEqual([
          [
            'core_mcpserver_validate',
            { ...definition, auth: sentAuth },
            'example',
          ],
          [
            tool,
            {
              ...definition,
              auth: sentAuth,
              clientCredentials: {
                clientId: 'hubspot-client',
                clientSecret: SECRET,
              },
            },
            'example',
          ],
        ]);
        // What the caller keeps as the base of later saves has no values.
        expect(sent).toEqual({ ...definition, auth: sentAuth });
      },
    );

    it('keeps them out of the analytics event and the mutation state', async () => {
      const { result, keptVariables } = renderRegister();

      await act(() =>
        result.current.mutateAsync({
          ...registration,
          definition: withClient,
          clientCredentials: clientCredentials(),
        }),
      );

      expect(analyticsApi.captureEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'Muster.mcpServerAdded',
          attributes: { authMode: 'own-account' },
        }),
      );
      expect(
        JSON.stringify(jest.mocked(analyticsApi.captureEvent).mock.calls),
      ).not.toContain(SECRET);
      // React Query keeps the variables after the call; the holder in them
      // is empty by then.
      const [kept] = keptVariables();
      expect(kept?.clientCredentials).toBeInstanceOf(OneTimeClientCredentials);
      expect(JSON.stringify(kept)).not.toContain(SECRET);
      expect(kept?.clientCredentials?.take()).toBeUndefined();
    });

    it('keeps them out of the error of a refused write', async () => {
      callTool.mockImplementation((tool: string) =>
        tool === 'core_mcpserver_create'
          ? Promise.reject(
              new Error('Permission denied: may not create Secret'),
            )
          : Promise.resolve({}),
      );
      const { result, keptVariables } = renderRegister();

      await act(() =>
        result.current
          .mutateAsync({
            ...registration,
            definition: withClient,
            clientCredentials: clientCredentials(),
          })
          .catch(() => undefined),
      );

      await waitFor(() =>
        expect(result.current.error?.message).toBe(
          'Permission denied: may not create Secret',
        ),
      );
      expect(
        JSON.stringify(
          result.current.error,
          Object.getOwnPropertyNames(result.current.error),
        ),
      ).not.toContain(SECRET);
      const [kept] = keptVariables();
      expect(kept?.clientCredentials?.take()).toBeUndefined();
      expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
    });
  });

  it('validates, creates and reports the added server with its auth mode', async () => {
    const { result, invalidateQueries } = renderRegister();

    await act(() => result.current.mutateAsync(registration));

    expect(callTool.mock.calls).toEqual([
      ['core_mcpserver_validate', definition, 'example'],
      ['core_mcpserver_create', definition, 'example'],
    ]);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['muster'] });
    expect(analyticsApi.captureEvent).toHaveBeenCalledTimes(1);
    expect(analyticsApi.captureEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'Muster.mcpServerAdded',
        attributes: { authMode: 'own-account' },
      }),
    );
  });

  it('updates in place within an Add run and reports nothing more', async () => {
    const { result } = renderRegister();

    await act(() =>
      result.current.mutateAsync({ ...registration, isEdit: true }),
    );

    expect(callTool).toHaveBeenLastCalledWith(
      'core_mcpserver_update',
      definition,
      'example',
    );
    expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
  });

  it("reports an update in a run started from the server's Edit as an edit", async () => {
    const { result } = renderRegister();

    await act(() =>
      result.current.mutateAsync({
        ...registration,
        isEdit: true,
        startedFromEdit: true,
      }),
    );

    expect(callTool).toHaveBeenLastCalledWith(
      'core_mcpserver_update',
      definition,
      'example',
    );
    expect(analyticsApi.captureEvent).toHaveBeenCalledTimes(1);
    expect(analyticsApi.captureEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'Muster.mcpServerUpdated',
        attributes: {},
      }),
    );
  });

  it('sends the display name to a muster whose tool takes it', async () => {
    const named = { ...definition, displayName: 'GitHub' };
    const { result } = renderRegister();

    let sent: McpServerDefinition | undefined;
    await act(async () => {
      sent = await result.current.mutateAsync({
        ...registration,
        definition: named,
      });
    });

    expect(describeTool).toHaveBeenCalledWith(
      'core_mcpserver_create',
      'example',
    );
    expect(callTool.mock.calls).toEqual([
      ['core_mcpserver_validate', named, 'example'],
      ['core_mcpserver_create', named, 'example'],
    ]);
    expect(sent).toEqual(named);
  });

  it('leaves the display name out where the tool does not declare it', async () => {
    describeTool.mockImplementation(schemaWith(false));
    const { result } = renderRegister();

    let sent: McpServerDefinition | undefined;
    await act(async () => {
      sent = await result.current.mutateAsync({
        ...registration,
        definition: { ...definition, displayName: '' },
        isEdit: true,
      });
    });

    expect(describeTool).toHaveBeenCalledWith(
      'core_mcpserver_update',
      'example',
    );
    expect(callTool.mock.calls).toEqual([
      ['core_mcpserver_validate', definition, 'example'],
      ['core_mcpserver_update', definition, 'example'],
    ]);
    expect(sent).toEqual(definition);
  });

  it('checks each tool it calls on its own', async () => {
    // A muster whose validate does not declare the field refuses it there.
    describeTool.mockImplementation((name: string) =>
      schemaWith(name !== 'core_mcpserver_validate')(name),
    );
    const named = { ...definition, displayName: 'GitHub' };
    const { result } = renderRegister();

    await act(() =>
      result.current.mutateAsync({ ...registration, definition: named }),
    );

    expect(callTool.mock.calls).toEqual([
      ['core_mcpserver_validate', definition, 'example'],
      ['core_mcpserver_create', named, 'example'],
    ]);
  });

  it('saves nothing when a schema cannot be read, and says why, at once', async () => {
    describeTool.mockRejectedValue(new Error('upstream 502'));
    const { result } = renderRegister();

    let error: Error | undefined;
    await act(async () => {
      error = await result.current
        .mutateAsync({
          ...registration,
          definition: { ...definition, displayName: 'GitHub' },
        })
        .then(
          () => undefined,
          (e: Error) => e,
        );
    });

    expect(error?.message).toBe(
      "Muster could not be asked whether it keeps the connector's name (upstream 502). Nothing was saved; try again.",
    );
    expect(callTool).not.toHaveBeenCalled();
    // Not retried: one read per tool.
    expect(describeTool).toHaveBeenCalledTimes(2);
    expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
  });

  it('sends tags to a muster whose tool takes them, and drops them elsewhere', async () => {
    describeTool.mockImplementation((name: string) =>
      Promise.resolve({
        name,
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            ...(name === 'core_mcpserver_create'
              ? { tags: { type: 'array' } }
              : {}),
          },
        },
      }),
    );
    const tagged = { ...definition, tags: ['ops'] };
    const { result } = renderRegister();

    await act(() =>
      result.current.mutateAsync({ ...registration, definition: tagged }),
    );

    expect(callTool.mock.calls).toEqual([
      ['core_mcpserver_validate', definition, 'example'],
      ['core_mcpserver_create', tagged, 'example'],
    ]);
  });

  it('saves nothing when it cannot learn whether muster keeps tags', async () => {
    describeTool.mockRejectedValue(new Error('upstream 502'));
    const { result } = renderRegister();

    let error: Error | undefined;
    await act(async () => {
      error = await result.current
        .mutateAsync({
          ...registration,
          definition: { ...definition, tags: ['ops'] },
        })
        .then(
          () => undefined,
          (e: Error) => e,
        );
    });

    expect(error?.message).toBe(
      "Muster could not be asked whether it keeps the connector's tags (upstream 502). Nothing was saved; try again.",
    );
    expect(callTool).not.toHaveBeenCalled();
  });

  it('asks for no schema but which edit writes muster has when there is no display name to send', async () => {
    const { result } = renderRegister();

    await act(() =>
      result.current.mutateAsync({ ...registration, isEdit: true }),
    );

    // Only core_mcpserver_connect, which this muster does not have.
    expect(describeTool).not.toHaveBeenCalled();
  });

  describe('against muster with split connector writes', () => {
    const INSTALLATION = 'meadow';
    const fixtureApi = musterFixtureApi([]);
    // muster's writes are tested where it serves no connector-manager.
    const musterWrites = withoutConnectorManager(fixtureApi);
    const stored = () => {
      const connector = inInstallation(
        baseDataSet().connectors,
        INSTALLATION,
      ).find(c => c.state === 'Connected')!;
      const object = musterKubernetesObjectsOf(INSTALLATION).find(
        o => o.kind === 'MCPServer' && o.metadata.name === connector.name,
      )!;
      return new MCPServer(object as MCPServer['jsonData'], INSTALLATION);
    };

    it('writes an edit of the address and the description through connect and update', async () => {
      const server = stored();
      const calls = jest.spyOn(fixtureApi, 'callTool');
      const { result } = renderRegister(musterWrites);

      await act(() =>
        result.current.mutateAsync({
          ...registration,
          installation: INSTALLATION,
          isEdit: true,
          startedFromEdit: true,
          definition: {
            name: server.getName(),
            type: 'streamable-http',
            url: 'https://moved.example.com/mcp',
            description: 'Moved.',
            autoStart: true,
          },
        }),
      );

      expect(calls.mock.calls.map(([tool, args]) => [tool, args])).toEqual([
        ['core_mcpserver_validate', expect.anything()],
        [
          'core_mcpserver_connect',
          {
            name: server.getName(),
            type: 'streamable-http',
            url: 'https://moved.example.com/mcp',
          },
        ],
        [
          'core_mcpserver_update',
          { name: server.getName(), description: 'Moved.', autoStart: true },
        ],
      ]);
      expect(stored().getUrl()).toBe('https://moved.example.com/mcp');
      expect(stored().getDescription()).toBe('Moved.');
      calls.mockRestore();
    });

    it('stores a client through connect', async () => {
      const server = stored();
      const calls = jest.spyOn(fixtureApi, 'callTool');
      const { result } = renderRegister(musterWrites);

      await act(() =>
        result.current.mutateAsync({
          ...registration,
          installation: INSTALLATION,
          isEdit: true,
          definition: {
            name: server.getName(),
            type: 'streamable-http',
            url: server.getUrl() ?? 'https://x.example.com/mcp',
            autoStart: true,
            auth: {
              type: 'oauth',
              authorizationServer: { issuer: 'https://idp.example.com' },
            },
          },
          clientCredentials: new OneTimeClientCredentials({
            clientId: 'id',
            clientSecret: 'secret',
          }),
        }),
      );

      const connectCall = calls.mock.calls.find(
        ([tool]) => tool === 'core_mcpserver_connect',
      );
      expect(connectCall?.[1]).toHaveProperty('clientCredentials');
      const updateCall = calls.mock.calls.find(
        ([tool]) => tool === 'core_mcpserver_update',
      );
      expect(updateCall?.[1]).toEqual({
        name: server.getName(),
        autoStart: true,
      });
      calls.mockRestore();
    });
  });

  describe('where connector-manager writes the connectors', () => {
    const INSTALLATION = 'meadow';
    let fixtureApi: MusterApi;
    beforeEach(() => {
      fixtureApi = musterFixtureApi([]);
    });
    const managedCalls = (calls: jest.SpyInstance) =>
      calls.mock.calls.map(([tool, args]) => [tool, args]);

    it("creates one of the platform's Public connectors through create_connector, with the governance mode's preset (trusted: Allow all)", async () => {
      const calls = jest.spyOn(fixtureApi, 'callTool');
      const { result } = renderRegister(fixtureApi);

      let written: McpServerDefinition | undefined;
      await act(async () => {
        written = await result.current.mutateAsync({
          ...registration,
          installation: INSTALLATION,
          definition: {
            ...definition,
            name: 'cm-created',
            displayName: 'Created through connector-manager',
            tags: ['ops'],
          },
        });
      });

      const spec = {
        type: 'streamable-http',
        url: 'https://mcp.example.com/mcp',
        autoStart: true,
      };
      expect(
        managedCalls(calls).filter(
          ([tool]) => tool !== 'x_connector-manager_get_connector',
        ),
      ).toEqual([
        [
          'x_connector-manager_create_connector',
          { name: 'cm-created', spec, preset: 'allow-all' },
        ],
      ]);
      expect(written).toMatchObject({ name: 'cm-created', ...spec });
      await expect(
        fixtureApi.callTool(
          'x_connector-manager_get_connector',
          { name: 'cm-created' },
          INSTALLATION,
        ),
      ).resolves.toMatchObject({ name: 'cm-created', spec });
      expect(analyticsApi.captureEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'Muster.mcpServerAdded' }),
      );
      calls.mockRestore();
    });

    it.each([
      { location: undefined, namespace: 'public-agents' },
      { location: { organization: 'acme' }, namespace: 'agents-acme' },
      {
        location: { organization: 'acme', public: true as const },
        namespace: 'public-agents-acme',
      },
    ])(
      'creates at the selected location, once, asking in the consent dialog, and keeps the namespace $namespace',
      async ({ location, namespace }) => {
        const fixtureCall = fixtureApi.callTool.bind(fixtureApi);
        const calls = jest
          .spyOn(fixtureApi, 'callTool')
          .mockImplementation(async (tool, args, installation) =>
            tool === 'x_connector-manager_create_connector'
              ? {
                  connector: { name: definition.name, namespace, etag: 'v1' },
                }
              : fixtureCall(tool, args, installation),
          );
        const { result } = renderRegister(fixtureApi);

        await act(async () => {
          await expect(
            result.current.mutateAsync({
              ...registration,
              installation: INSTALLATION,
              definition,
              location,
            }),
          ).resolves.toMatchObject({
            name: definition.name,
            namespace,
            etag: 'v1',
          });
        });

        const creates = calls.mock.calls.filter(
          ([tool]) => tool === 'x_connector-manager_create_connector',
        );
        expect(creates).toEqual([
          [
            'x_connector-manager_create_connector',
            expect.objectContaining({ name: definition.name, ...location }),
            INSTALLATION,
            { urlElicitation: true },
          ],
        ]);
        expect(creates[0][1]).not.toHaveProperty('dryRun');
      },
    );

    it("keeps no namespace for muster's own", async () => {
      const fixtureCall = fixtureApi.callTool.bind(fixtureApi);
      jest
        .spyOn(fixtureApi, 'callTool')
        .mockImplementation(async (tool, args, installation) =>
          tool === 'x_connector-manager_create_connector'
            ? {
                connector: {
                  name: definition.name,
                  namespace: 'agent-platform',
                },
              }
            : fixtureCall(tool, args, installation),
        );
      const { result } = renderRegister(fixtureApi);

      await act(async () => {
        const written = await result.current.mutateAsync({
          ...registration,
          installation: INSTALLATION,
          definition,
        });
        expect(written).not.toHaveProperty('namespace');
      });
    });

    it('updates a connector through update_connector with the etag the edit started from, once', async () => {
      const name = inInstallation(baseDataSet().connectors, INSTALLATION).find(
        c => c.state === 'Connected' && !c.namespace,
      )!.name;
      const { etag } = (await fixtureApi.callTool(
        'x_connector-manager_get_connector',
        { name },
        INSTALLATION,
      )) as { etag: string };
      const calls = jest.spyOn(fixtureApi, 'callTool');
      const { result } = renderRegister(fixtureApi);

      let written: { etag?: string } | undefined;
      await act(async () => {
        written = await result.current.mutateAsync({
          ...registration,
          installation: INSTALLATION,
          isEdit: true,
          startedFromEdit: true,
          etag,
          definition: {
            name,
            type: 'streamable-http',
            url: 'https://moved.example.com/mcp',
            description: 'Moved.',
            autoStart: true,
          },
        });
      });

      const spec = {
        type: 'streamable-http',
        url: 'https://moved.example.com/mcp',
        description: 'Moved.',
        autoStart: true,
      };
      expect(calls.mock.calls).toEqual([
        [
          'x_connector-manager_update_connector',
          { name, spec, etag },
          INSTALLATION,
          { urlElicitation: true },
        ],
      ]);
      const read = (await fixtureApi.callTool(
        'x_connector-manager_get_connector',
        { name },
        INSTALLATION,
      )) as { spec: Record<string, unknown>; etag: string };
      expect(read.spec).toMatchObject({
        url: 'https://moved.example.com/mcp',
        description: 'Moved.',
      });
      // The next save of the run starts from the version just written.
      expect(written?.etag).toBe(read.etag);
      calls.mockRestore();
    });

    it('refuses an update of a connector changed since the edit started, writing nothing', async () => {
      const name = inInstallation(baseDataSet().connectors, INSTALLATION).find(
        c => c.state === 'Connected' && !c.namespace,
      )!.name;
      const { etag } = (await fixtureApi.callTool(
        'x_connector-manager_get_connector',
        { name },
        INSTALLATION,
      )) as { etag: string };
      await fixtureApi.callTool(
        'x_connector-manager_update_connector',
        { name, spec: { description: 'Changed by someone else.' }, etag },
        INSTALLATION,
      );
      const { result } = renderRegister(fixtureApi);

      await expect(
        act(() =>
          result.current.mutateAsync({
            ...registration,
            installation: INSTALLATION,
            isEdit: true,
            startedFromEdit: true,
            etag,
            definition: {
              name,
              type: 'streamable-http',
              url: 'https://moved.example.com/mcp',
              autoStart: true,
            },
          }),
        ),
      ).rejects.toThrow(/^conflict: /);
      const read = (await fixtureApi.callTool(
        'x_connector-manager_get_connector',
        { name },
        INSTALLATION,
      )) as { spec: Record<string, unknown> };
      expect(read.spec.description).toBe('Changed by someone else.');
    });

    it('sends no client secret: nothing is written, and the person is told to name a Secret', async () => {
      const calls = jest.spyOn(fixtureApi, 'callTool');
      const { result } = renderRegister(fixtureApi);

      await expect(
        act(() =>
          result.current.mutateAsync({
            ...registration,
            installation: INSTALLATION,
            definition: { ...definition, name: 'cm-with-client' },
            clientCredentials: new OneTimeClientCredentials({
              clientId: 'id',
              clientSecret: 'secret',
            }),
          }),
        ),
      ).rejects.toThrow(/choose Existing Secret/);
      expect(calls).not.toHaveBeenCalled();
      calls.mockRestore();
    });

    it("shows connector-manager's own refusal", async () => {
      const { result } = renderRegister(fixtureApi);

      await expect(
        act(() =>
          result.current.mutateAsync({
            ...registration,
            installation: INSTALLATION,
            isEdit: true,
            definition: { ...definition, name: 'no-such-connector' },
          }),
        ),
      ).rejects.toThrow(/^not_found: connector no-such-connector not found/);
    });
  });

  describe('tool approval preset on create', () => {
    /** A muster whose create takes `preset` (tool approval). */
    const withPreset = (name: string) =>
      Promise.resolve({
        name,
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            ...(name === 'core_mcpserver_create'
              ? { preset: { type: 'string' } }
              : {}),
          },
        },
      });

    /**
     * muster-backend's `/servers` (core_mcpserver_list, which reports the
     * mode) for the test, and `/server-info` as production serves it (no
     * mode); restored after it.
     */
    const serving = (list: () => Promise<unknown>) => {
      const api = musterApi as {
        listServers?: unknown;
        getServerInfo?: unknown;
      };
      api.listServers = jest.fn(list);
      api.getServerInfo = jest.fn(() => Promise.resolve({}));
    };
    const listing = (governance?: string) => () =>
      Promise.resolve({ mcpServers: [], ...(governance && { governance }) });
    afterEach(() => {
      const api = musterApi as {
        listServers?: unknown;
        getServerInfo?: unknown;
      };
      delete api.listServers;
      delete api.getServerInfo;
    });

    it("sends the trusted mode's Allow all to a create that takes a preset, and only there", async () => {
      describeTool.mockImplementation(withPreset);
      serving(listing('trusted'));
      const { result } = renderRegister();

      let sent: McpServerDefinition | undefined;
      await act(async () => {
        sent = await result.current.mutateAsync(registration);
      });

      expect(callTool.mock.calls).toEqual([
        ['core_mcpserver_validate', definition, 'example'],
        [
          'core_mcpserver_create',
          { ...definition, preset: 'allow-all' },
          'example',
        ],
      ]);
      // Later saves (updates) take no preset.
      expect(sent).toEqual(definition);
    });

    it.each([
      ['on a governed platform', listing('governed')],
      ['when muster reports no mode (an older muster)', listing()],
      [
        'when the mode cannot be read',
        () => Promise.reject(new Error('upstream 502')),
      ],
    ])('sends Recommended %s, never Allow all', async (_, answer) => {
      describeTool.mockImplementation(withPreset);
      serving(answer);
      const { result } = renderRegister();

      await act(() => result.current.mutateAsync(registration));

      expect(callTool).toHaveBeenLastCalledWith(
        'core_mcpserver_create',
        { ...definition, preset: 'recommended' },
        'example',
      );
    });

    it('asks for the preset once more after a transient failure, and creates', async () => {
      let failed = false;
      describeTool.mockImplementation((name: string) => {
        if (name === 'core_mcpserver_create' && !failed) {
          failed = true;
          return Promise.reject(new Error('upstream 502'));
        }
        return withPreset(name);
      });
      serving(listing('trusted'));
      const { result } = renderRegister();

      await act(() => result.current.mutateAsync(registration));

      expect(callTool).toHaveBeenLastCalledWith(
        'core_mcpserver_create',
        { ...definition, preset: 'allow-all' },
        'example',
      );
    });

    it('sends no preset to a muster whose create does not take one', async () => {
      const { result } = renderRegister();

      await act(() => result.current.mutateAsync(registration));

      expect(describeTool).toHaveBeenCalledWith(
        'core_mcpserver_create',
        'example',
      );
      expect(callTool).toHaveBeenLastCalledWith(
        'core_mcpserver_create',
        definition,
        'example',
      );
    });
  });

  it('writes nothing and reports nothing when validation refuses', async () => {
    callTool.mockRejectedValueOnce(new Error('url: must be https'));
    const { result } = renderRegister();

    await act(() =>
      result.current.mutateAsync(registration).catch(() => undefined),
    );

    expect(callTool).toHaveBeenCalledTimes(1);
    expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
  });
});
