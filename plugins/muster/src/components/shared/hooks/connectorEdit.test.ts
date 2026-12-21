import { QueryClient } from '@tanstack/react-query';
import {
  baseDataSet,
  inInstallation,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
import {
  type MusterApi,
  MCPServer,
} from '@giantswarm/backstage-plugin-muster-react';
import { musterKubernetesObjectsOf } from '../../../apis/fixtures';
import { musterFixtureApi } from '../../../apis/fixtures/MusterFixtureApi';
import { toMcpServerDefinition } from '../../../lib/gitops';
import { writeConnectorEdit } from './connectorEdit';

const INSTALLATION = 'meadow';

function storedConnector(): MCPServer {
  const connector = inInstallation(baseDataSet().connectors, INSTALLATION).find(
    c => c.state === 'Connected',
  )!;
  const object = musterKubernetesObjectsOf(INSTALLATION).find(
    o => o.kind === 'MCPServer' && o.metadata.name === connector.name,
  )!;
  return new MCPServer(object as MCPServer['jsonData'], INSTALLATION);
}

describe('writeConnectorEdit', () => {
  const queryClient = () =>
    new QueryClient({ defaultOptions: { queries: { retry: false } } });

  it("saves the JSON edit of a stored connector through connector-manager's update_connector at its location, with the version it was opened at", async () => {
    const api = musterFixtureApi([]);
    const location = { name: storedConnector().getName() };
    const { etag } = (await api.callTool(
      'x_connector-manager_get_connector',
      location,
      INSTALLATION,
    )) as { etag: string };
    const calls = jest.spyOn(api, 'callTool');
    const edited = {
      ...toMcpServerDefinition(storedConnector()),
      url: 'https://json.example.com/mcp',
      description: 'Edited as JSON.',
    };

    await writeConnectorEdit(queryClient(), api, edited, INSTALLATION, {
      location,
      etag,
    });
    expect(calls).toHaveBeenCalledWith(
      'x_connector-manager_update_connector',
      expect.objectContaining({ ...location, etag }),
      INSTALLATION,
      { urlElicitation: true },
    );

    expect(storedConnector().getUrl()).toBe('https://json.example.com/mcp');
    expect(storedConnector().getDescription()).toBe('Edited as JSON.');
    const tools = calls.mock.calls.map(([tool]) => tool);
    expect(tools).toContain('x_connector-manager_update_connector');
    expect(tools.filter(tool => tool.startsWith('core_'))).toEqual([]);
  });

  it('says which part was saved when the second write fails', async () => {
    const callTool = jest.fn((tool: string) =>
      tool === 'core_mcpserver_update'
        ? Promise.reject(new Error('Permission denied: your user may not'))
        : Promise.resolve({}),
    );
    const api = {
      callTool,
      describeTool: (name: string) =>
        Promise.resolve({
          name,
          inputSchema: { properties: { name: {}, url: {} } },
        }),
    } as unknown as MusterApi;

    await expect(
      writeConnectorEdit(
        queryClient(),
        api,
        { name: 'jira', url: 'https://x/mcp', description: 'D' },
        INSTALLATION,
      ),
    ).rejects.toThrow(
      'The connection settings were saved, but the rest of the edit (description) was not: Permission denied: your user may not',
    );
    expect(callTool.mock.calls.map(([tool]) => tool)).toEqual([
      'core_mcpserver_connect',
      'core_mcpserver_update',
    ]);
  });
});
