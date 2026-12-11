import { mockServices } from '@backstage/backend-test-utils';
import type { MCPClient } from '@ai-sdk/mcp';
import {
  MusterMcpClient,
  MusterToolError,
  readMusterInstallationsFromConfig,
  readMusterServerFromConfig,
} from './MusterMcpClient';

describe('readMusterServerFromConfig', () => {
  const logger = mockServices.logger.mock();

  it('returns undefined without aiChat.mcp config', () => {
    const config = mockServices.rootConfig({ data: {} });
    expect(readMusterServerFromConfig(config, logger)).toBeUndefined();
  });

  it('selects the entry named muster by default', () => {
    const config = mockServices.rootConfig({
      data: {
        aiChat: {
          mcp: [
            { name: 'other', url: 'http://other/mcp' },
            {
              name: 'muster',
              url: 'http://muster:8090/mcp',
              headers: { 'X-Custom': 'value' },
            },
          ],
        },
      },
    });

    expect(readMusterServerFromConfig(config, logger)).toEqual({
      url: 'http://muster:8090/mcp',
      headers: { 'X-Custom': 'value' },
      authProvider: undefined,
    });
  });

  it('honors the muster.serverName override', () => {
    const config = mockServices.rootConfig({
      data: {
        muster: { serverName: 'muster-prod' },
        aiChat: {
          mcp: [{ name: 'muster-prod', url: 'http://muster-prod/mcp' }],
        },
      },
    });

    expect(readMusterServerFromConfig(config, logger)).toEqual({
      url: 'http://muster-prod/mcp',
      headers: undefined,
      authProvider: undefined,
    });
  });

  it('tolerates entries without a name', () => {
    const config = mockServices.rootConfig({
      data: {
        aiChat: {
          mcp: [
            { url: 'http://anonymous/mcp' },
            { name: 'muster', url: 'http://muster/mcp' },
          ],
        },
      },
    });

    expect(readMusterServerFromConfig(config, logger)).toEqual({
      url: 'http://muster/mcp',
      headers: undefined,
      authProvider: undefined,
    });
  });

  it('passes through the authProvider for per-user auth', () => {
    const config = mockServices.rootConfig({
      data: {
        aiChat: {
          mcp: [
            {
              name: 'muster',
              url: 'http://muster/mcp',
              authProvider: 'mcp-muster',
            },
          ],
        },
      },
    });

    expect(readMusterServerFromConfig(config, logger)).toEqual({
      url: 'http://muster/mcp',
      headers: undefined,
      authProvider: 'mcp-muster',
    });
  });

  it('rejects entries with useBackstageUserToken', () => {
    const config = mockServices.rootConfig({
      data: {
        aiChat: {
          mcp: [
            {
              name: 'muster',
              url: 'http://muster/mcp',
              useBackstageUserToken: true,
            },
          ],
        },
      },
    });

    expect(readMusterServerFromConfig(config, logger)).toBeUndefined();
  });
});

describe('readMusterInstallationsFromConfig', () => {
  const logger = mockServices.logger.mock();

  it('returns an empty map without any config', () => {
    const config = mockServices.rootConfig({ data: {} });
    expect(readMusterInstallationsFromConfig(config, logger).size).toBe(0);
  });

  it('reads explicit installations', () => {
    const config = mockServices.rootConfig({
      data: {
        muster: {
          installations: [
            { name: 'gazelle', url: 'https://muster.gazelle/mcp' },
            {
              name: 'graveler',
              url: 'https://muster.graveler/mcp',
              authProvider: 'mcp-muster',
            },
          ],
        },
      },
    });

    const installations = readMusterInstallationsFromConfig(config, logger);
    expect([...installations.keys()]).toEqual(['gazelle', 'graveler']);
    expect(installations.get('gazelle')).toEqual({
      name: 'gazelle',
      url: 'https://muster.gazelle/mcp',
      authProvider: undefined,
      headers: undefined,
    });
    expect(installations.get('graveler')).toMatchObject({
      authProvider: 'mcp-muster',
    });
  });

  it('falls back to the legacy aiChat.mcp entry', () => {
    const config = mockServices.rootConfig({
      data: {
        aiChat: { mcp: [{ name: 'muster', url: 'http://muster/mcp' }] },
      },
    });

    const installations = readMusterInstallationsFromConfig(config, logger);
    expect([...installations.keys()]).toEqual(['muster']);
    expect(installations.get('muster')).toMatchObject({
      name: 'muster',
      url: 'http://muster/mcp',
    });
  });
});

describe('MusterMcpClient', () => {
  const logger = mockServices.logger.mock();

  function buildMcpClient(
    execute: jest.Mock | undefined,
    readResource?: jest.Mock,
  ) {
    return {
      toolsFromDefinitions: jest.fn(
        ({ tools }: { tools: { name: string }[] }) =>
          Object.fromEntries(tools.map(tool => [tool.name, { execute }])),
      ),
      readResource,
      close: jest.fn(),
    } as unknown as MCPClient;
  }

  function buildClient(
    execute: jest.Mock | undefined,
    readResource?: jest.Mock,
  ) {
    const factory = jest.fn((_headers: Record<string, string> | undefined) =>
      Promise.resolve(buildMcpClient(execute, readResource)),
    );
    const client = new MusterMcpClient(
      { name: 'muster', url: 'http://muster/mcp' },
      logger,
      factory,
    );
    return { client, factory };
  }

  /**
   * Wrap a target tool's MCP result the way muster's call_tool meta-tool
   * returns it: as a JSON string inside the meta-tool's text content block,
   * with the wrapped tool's isError mirrored onto the envelope (muster
   * propagates it so clients inspecting only the top level get an accurate
   * signal).
   */
  function callToolEnvelope(inner: {
    content: { type: string; text: string }[];
    isError?: boolean;
    structuredContent?: unknown;
  }) {
    return {
      content: [{ type: 'text', text: JSON.stringify(inner) }],
      isError: inner.isError ?? false,
    };
  }

  it("logs how long opening a caller's session took, once per session", async () => {
    const info = jest.spyOn(logger, 'info');
    const execute = jest
      .fn()
      .mockResolvedValue(
        callToolEnvelope({ content: [{ type: 'text', text: '{}' }] }),
      );
    const { client } = buildClient(execute);

    await client.callTool('core_mcpserver_list', {}, { authToken: 'token-a' });
    await client.callTool('core_mcpserver_list', {}, { authToken: 'token-a' });

    const opened = info.mock.calls.filter(
      ([message]) => message === 'Muster MCP session opened',
    );
    expect(opened).toEqual([
      [
        'Muster MCP session opened',
        { installation: 'muster', durationMs: expect.any(Number) },
      ],
    ]);
    info.mockRestore();
  });

  it('invokes workflow tools through the call_tool meta-tool', async () => {
    const execute = jest.fn().mockResolvedValue(
      callToolEnvelope({
        content: [{ type: 'text', text: '{"workflows":[{"name":"wf-a"}]}' }],
        isError: false,
      }),
    );
    const { client } = buildClient(execute);

    const result = await client.callTool('core_workflow_list', {});

    expect(result).toEqual({ workflows: [{ name: 'wf-a' }] });
    expect(execute).toHaveBeenCalledWith(
      { name: 'core_workflow_list', arguments: {} },
      expect.objectContaining({ toolCallId: expect.any(String) }),
    );
  });

  it('answers structuredContent where the text block is prose', async () => {
    const execute = jest.fn().mockResolvedValue(
      callToolEnvelope({
        content: [{ type: 'text', text: '1 workspaces' }],
        structuredContent: { workspaces: [{ name: 'platform' }] },
      }),
    );
    const { client } = buildClient(execute);

    await expect(
      client.callTool('x_workspace-manager_list_workspaces', {}),
    ).resolves.toEqual({ workspaces: [{ name: 'platform' }] });
  });

  it('answers structuredContent over a JSON text block', async () => {
    const execute = jest.fn().mockResolvedValue(
      callToolEnvelope({
        content: [{ type: 'text', text: '{"from":"text"}' }],
        structuredContent: { from: 'structuredContent' },
      }),
    );
    const { client } = buildClient(execute);

    await expect(client.callTool('x_some_tool', {})).resolves.toEqual({
      from: 'structuredContent',
    });
  });

  it('answers structuredContent over a text block that is a JSON scalar', async () => {
    const execute = jest.fn().mockResolvedValue(
      callToolEnvelope({
        content: [{ type: 'text', text: '3' }],
        structuredContent: { count: 3 },
      }),
    );
    const { client } = buildClient(execute);

    await expect(client.callTool('x_some_tool', {})).resolves.toEqual({
      count: 3,
    });
  });

  it('answers structuredContent where there is no text block', async () => {
    const execute = jest
      .fn()
      .mockResolvedValue(
        callToolEnvelope({ content: [], structuredContent: { count: 3 } }),
      );
    const { client } = buildClient(execute);

    await expect(client.callTool('x_some_tool', {})).resolves.toEqual({
      count: 3,
    });
  });

  it('answers the parsed JSON text where there is no structuredContent', async () => {
    const execute = jest
      .fn()
      .mockResolvedValue(
        callToolEnvelope({ content: [{ type: 'text', text: '{"a":1}' }] }),
      );
    const { client } = buildClient(execute);

    await expect(client.callTool('x_some_tool', {})).resolves.toEqual({ a: 1 });
  });

  it('answers the prose where there is no structuredContent', async () => {
    const execute = jest
      .fn()
      .mockResolvedValue(
        callToolEnvelope({ content: [{ type: 'text', text: 'done' }] }),
      );
    const { client } = buildClient(execute);

    await expect(client.callTool('x_some_tool', {})).resolves.toBe('done');
  });

  /**
   * auth://status lives on the aggregator's own MCP server, so it must be read
   * with a native resources/read. The `get_resource` meta-tool only aggregates
   * the *downstream* servers' resources and never sees it.
   */
  it('reads aggregator resources via a native resources/read', async () => {
    const readResource = jest.fn().mockResolvedValue({
      contents: [
        {
          uri: 'auth://status',
          mimeType: 'application/json',
          text: '{"servers":[{"name":"pro","status":"auth_required"}]}',
        },
      ],
    });
    const execute = jest.fn();
    const { client } = buildClient(execute, readResource);

    await expect(client.getResource('auth://status')).resolves.toEqual({
      servers: [{ name: 'pro', status: 'auth_required' }],
    });
    expect(readResource).toHaveBeenCalledWith({ uri: 'auth://status' });
    expect(execute).not.toHaveBeenCalled();
  });

  describe('serverIcon', () => {
    const SVG = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=';
    /** A script URL, built so the source carries no `javascript:` literal. */
    const SCRIPT_URL = ['javascript', 'alert(1)'].join(':');

    function buildWithServerInfo(serverInfo: unknown) {
      const factory = jest.fn(() =>
        Promise.resolve({
          serverInfo,
          close: jest.fn(),
        } as unknown as MCPClient),
      );
      const client = new MusterMcpClient(
        { name: 'muster', url: 'http://muster/mcp' },
        logger,
        factory,
      );
      return { client, factory };
    }

    it('reads the icon from the initialize result on the cached session', async () => {
      const { client, factory } = buildWithServerInfo({
        name: 'muster',
        version: '5.59.0',
        icons: [{ src: SVG, mimeType: 'image/svg+xml', sizes: ['any'] }],
      });

      await expect(client.serverIcon({ authToken: 't' })).resolves.toBe(SVG);
      await expect(client.serverIcon({ authToken: 't' })).resolves.toBe(SVG);
      // One session for the caller: no connection just for the icon.
      expect(factory).toHaveBeenCalledTimes(1);
    });

    it('answers none for a muster that announces no icon', async () => {
      const { client } = buildWithServerInfo({ name: 'muster', version: '1' });
      await expect(client.serverIcon()).resolves.toBeUndefined();
    });

    it('answers none for an icon it would not render', async () => {
      const { client } = buildWithServerInfo({
        name: 'muster',
        version: '5.59.0',
        icons: [{ src: SCRIPT_URL }],
      });
      await expect(client.serverIcon()).resolves.toBeUndefined();
    });
  });

  it('rejects a resource read that returns no text content', async () => {
    const readResource = jest.fn().mockResolvedValue({ contents: [] });
    const { client } = buildClient(jest.fn(), readResource);

    await expect(client.getResource('auth://status')).rejects.toThrow(
      'returned no text content',
    );
  });

  it('invokes discovery meta-tools directly with a single unwrap', async () => {
    // list_tools returns its payload as one JSON text block (no call_tool
    // envelope), so parseResult must stop after a single unwrap.
    const execute = jest.fn().mockResolvedValue({
      content: [
        {
          type: 'text',
          text: '{"tools":[{"name":"x_kubernetes_get"}],"servers_requiring_auth":[]}',
        },
      ],
      isError: false,
    });
    const { client } = buildClient(execute);

    await expect(client.listTools()).resolves.toEqual({
      tools: [{ name: 'x_kubernetes_get' }],
      servers_requiring_auth: [],
    });
    expect(execute).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toolCallId: 'muster-backend-list_tools' }),
    );
  });

  /**
   * muster's list_tools over a catalogue of `count` tools: one page per call,
   * by the call's limit and offset (50 without a limit), `truncated` while
   * more follow.
   */
  function pagedListTools(count: number) {
    const catalogue = Array.from({ length: count }, (_, i) => ({
      name: `x_srv_t${i}`,
    }));
    return jest.fn(async (args: { limit?: number; offset?: number }) => {
      const limit = args.limit ?? 50;
      const offset = args.offset ?? 0;
      const tools = catalogue.slice(offset, offset + limit);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              total: count,
              filtered_count: tools.length,
              truncated: offset + tools.length < count,
              tools,
              servers_requiring_auth: [{ name: 'pro' }],
            }),
          },
        ],
        isError: false,
      };
    });
  }

  it('lists every tool of a catalogue larger than one page', async () => {
    const { client } = buildClient(pagedListTools(2500));

    const result = (await client.listTools()) as {
      tools: { name: string }[];
      truncated: boolean;
      servers_requiring_auth: unknown[];
    };

    expect(result.tools).toHaveLength(2500);
    expect(new Set(result.tools.map(t => t.name)).size).toBe(2500);
    expect(result.truncated).toBe(false);
    expect(result.servers_requiring_auth).toEqual([{ name: 'pro' }]);
  });

  it('keeps connecting servers from every catalogue page', async () => {
    const paged = pagedListTools(2500);
    const execute = jest.fn(async (args: { offset?: number }) => {
      const answer = await paged(args);
      const page = JSON.parse(answer.content[0].text);
      page.connecting = args.offset ? ['org-example/wiki'] : ['kubernetes'];
      answer.content[0].text = JSON.stringify(page);
      return answer;
    });
    const { client } = buildClient(execute);
    await expect(client.listTools()).resolves.toMatchObject({
      connecting: ['kubernetes', 'org-example/wiki'],
    });
  });

  it('fails the listing when a later page fails', async () => {
    const paged = pagedListTools(2500);
    const execute = jest.fn(async (args: { offset?: number }) =>
      args.offset
        ? {
            content: [{ type: 'text', text: 'muster restarting' }],
            isError: true,
          }
        : paged(args),
    );
    const { client } = buildClient(execute);

    await expect(client.listTools()).rejects.toThrow('muster restarting');
  });

  it('stops with an error when muster never stops answering truncated', async () => {
    const execute = jest.fn(async (args: { offset?: number }) => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            truncated: true,
            tools: [{ name: `x_srv_t${args.offset ?? 0}` }],
          }),
        },
      ],
      isError: false,
    }));
    const { client } = buildClient(execute);

    await expect(client.listTools()).rejects.toThrow('still truncated');
    expect(execute.mock.calls.length).toBeLessThanOrEqual(20);
  });

  it('passes describe_tool the tool name', async () => {
    const execute = jest.fn().mockResolvedValue({
      content: [{ type: 'text', text: '{"name":"x_kubernetes_get"}' }],
      isError: false,
    });
    const { client } = buildClient(execute);

    await client.describeTool('x_kubernetes_get');

    expect(execute).toHaveBeenCalledWith(
      { name: 'x_kubernetes_get' },
      expect.objectContaining({ toolCallId: 'muster-backend-describe_tool' }),
    );
  });

  it('forwards tool arguments inside the call_tool payload', async () => {
    const execute = jest
      .fn()
      .mockResolvedValue(
        callToolEnvelope({ content: [{ type: 'text', text: '{}' }] }),
      );
    const { client } = buildClient(execute);

    await client.callTool('core_workflow_execution_list', {
      workflow_name: 'wf-a',
      limit: 5,
    });

    expect(execute).toHaveBeenCalledWith(
      {
        name: 'core_workflow_execution_list',
        arguments: { workflow_name: 'wf-a', limit: 5 },
      },
      expect.anything(),
    );
  });

  it('throws on meta-tool errors', async () => {
    const execute = jest.fn().mockResolvedValue({
      content: [{ type: 'text', text: "tool 'core_workflow_get' not found" }],
      isError: true,
    });
    const { client } = buildClient(execute);

    await expect(
      client.callTool('core_workflow_get', { name: 'missing' }),
    ).rejects.toThrow("tool 'core_workflow_get' not found");
  });

  it('throws on target tool errors inside the envelope', async () => {
    const execute = jest.fn().mockResolvedValue(
      callToolEnvelope({
        content: [{ type: 'text', text: 'workflow not found' }],
        isError: true,
      }),
    );
    const { client } = buildClient(execute);

    await expect(
      client.callTool('core_workflow_get', { name: 'missing' }),
    ).rejects.toThrow('workflow not found');
  });

  it('carries the further text blocks of a refused tool as details', async () => {
    const refused =
      '{"refused":{"nodes":["i-0abc"],"models":[],"hint":"unload first"}}';
    const execute = jest.fn().mockResolvedValue(
      callToolEnvelope({
        content: [
          { type: 'text', text: 'node pool gpu-l4 still runs 1 node(s)' },
          { type: 'text', text: refused },
        ],
        isError: true,
      }),
    );
    const { client } = buildClient(execute);

    const error: unknown = await client
      .callTool('x_cluster-manager_delete_node_pool', { name: 'gpu-l4' })
      .catch(e => e);
    expect(error).toBeInstanceOf(MusterToolError);
    expect((error as MusterToolError).message).toBe(
      'node pool gpu-l4 still runs 1 node(s)',
    );
    expect((error as MusterToolError).details).toEqual([refused]);
  });

  /**
   * The thrown message must be the wrapped tool's human-readable text, never
   * the serialized envelope: the UI renders these messages verbatim (the MCP
   * servers page showed the raw `{"isError":true,...}` blob for an OAuth
   * server's refused core_service_start before this was unwrapped).
   */
  it('surfaces the inner error text, not the serialized envelope', async () => {
    const refusal =
      "Service 'miro' requires OAuth authentication.\n\n" +
      'To connect to this server, use the core_auth_login tool:\n' +
      '  core_auth_login(server="miro")\n\n' +
      'The service start/restart command cannot be used for OAuth-protected ' +
      'servers because authentication is session-scoped.';
    const execute = jest.fn().mockResolvedValue(
      callToolEnvelope({
        content: [{ type: 'text', text: refusal }],
        isError: true,
      }),
    );
    const { client } = buildClient(execute);

    await expect(
      client.callTool('core_service_start', { name: 'miro' }),
    ).rejects.toThrow(refusal);
  });

  it('throws the inner error text for envelopes that do not mirror isError', async () => {
    // Older musters returned the envelope with isError=false even when the
    // wrapped tool failed; the error then surfaces on the second unwrap.
    const execute = jest.fn().mockResolvedValue({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            content: [{ type: 'text', text: 'workflow not found' }],
            isError: true,
          }),
        },
      ],
      isError: false,
    });
    const { client } = buildClient(execute);

    await expect(
      client.callTool('core_workflow_get', { name: 'missing' }),
    ).rejects.toThrow('workflow not found');
  });

  /**
   * `core_auth_login` puts the sign-in URL in the wrapped tool's MCP
   * structuredContent (muster#1025), which call_tool preserves inside its JSON
   * envelope. callToolWithStructured surfaces it next to the prose text.
   */
  it('preserves structuredContent alongside the text', async () => {
    const execute = jest.fn().mockResolvedValue(
      callToolEnvelope({
        content: [{ type: 'text', text: 'Authentication Required' }],
        isError: false,
        structuredContent: { authUrl: 'https://muster/oauth/start?state=abc' },
      }),
    );
    const { client } = buildClient(execute);

    await expect(
      client.callToolWithStructured('core_auth_login', { server: 'pro' }),
    ).resolves.toEqual({
      text: 'Authentication Required',
      structuredContent: { authUrl: 'https://muster/oauth/start?state=abc' },
    });
  });

  it('returns text-only results without structuredContent', async () => {
    const execute = jest.fn().mockResolvedValue(
      callToolEnvelope({
        content: [
          { type: 'text', text: "Server 'pro' is already authenticated." },
        ],
        isError: false,
      }),
    );
    const { client } = buildClient(execute);

    await expect(
      client.callToolWithStructured('core_auth_login', { server: 'pro' }),
    ).resolves.toEqual({
      text: "Server 'pro' is already authenticated.",
      structuredContent: undefined,
    });
  });

  it('throws tool-level errors from callToolWithStructured', async () => {
    const execute = jest.fn().mockResolvedValue(
      callToolEnvelope({
        content: [{ type: 'text', text: 'Rate limit exceeded.' }],
        isError: true,
      }),
    );
    const { client } = buildClient(execute);

    await expect(
      client.callToolWithStructured('core_auth_login', { server: 'pro' }),
    ).rejects.toThrow('Rate limit exceeded.');
  });

  it('returns raw text when the inner payload is not JSON', async () => {
    const execute = jest.fn().mockResolvedValue(
      callToolEnvelope({
        content: [{ type: 'text', text: 'plain text' }],
      }),
    );
    const { client } = buildClient(execute);

    await expect(client.callTool('core_workflow_list', {})).resolves.toBe(
      'plain text',
    );
  });

  it('supports servers that return the payload without an envelope', async () => {
    const execute = jest.fn().mockResolvedValue({
      content: [{ type: 'text', text: '{"workflows":[{"name":"wf-a"}]}' }],
      isError: false,
    });
    const { client } = buildClient(execute);

    await expect(client.callTool('core_workflow_list', {})).resolves.toEqual({
      workflows: [{ name: 'wf-a' }],
    });
  });

  it('reports a clean error when call_tool has no executor', async () => {
    const { client } = buildClient(undefined);

    await expect(client.callTool('core_workflow_list', {})).rejects.toThrow(
      'has no executor',
    );
  });

  it('passes an Authorization header for per-user tokens', async () => {
    const execute = jest
      .fn()
      .mockResolvedValue(
        callToolEnvelope({ content: [{ type: 'text', text: '{}' }] }),
      );
    const { client, factory } = buildClient(execute);

    await client.callTool('core_workflow_list', {}, { authToken: 'token-a' });

    expect(factory).toHaveBeenCalledWith({ Authorization: 'Bearer token-a' });
  });

  it('caches clients per user token', async () => {
    const execute = jest
      .fn()
      .mockResolvedValue(
        callToolEnvelope({ content: [{ type: 'text', text: '{}' }] }),
      );
    const { client, factory } = buildClient(execute);

    await client.callTool('core_workflow_list', {}, { authToken: 'token-a' });
    await client.callTool('core_workflow_list', {}, { authToken: 'token-a' });
    await client.callTool('core_workflow_list', {}, { authToken: 'token-b' });

    expect(factory).toHaveBeenCalledTimes(2);
  });
});
