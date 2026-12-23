import {
  MusterInputNotAcceptedError,
  MusterUnauthorizedError,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';

import { ClusterManagerNotConnectedError } from '../lib/clusterManager';
import {
  PORTAL_SESSION_ENDED_MESSAGE,
  PortalSessionEndedError,
} from '@giantswarm/backstage-plugin-muster-react';
import { ClusterManagerClient } from './ClusterManagerClient';

/**
 * The portal's backend refusing the session token before muster-backend runs:
 * Backstage's `AuthenticationError`, which muster's client keeps as
 * `errorName`.
 */
const portalRefusal = () =>
  new MusterUnauthorizedError(
    'Failed user token verification',
    undefined,
    undefined,
    'gazelle',
    'AuthenticationError',
  );

function makeMusterApi(answer: unknown = {}) {
  const callTool = jest.fn(
    async (_name: string, _args: Record<string, unknown>) => answer,
  );
  const describeTool = jest.fn(async (): Promise<unknown> => ({
    inputSchema: {
      properties: { accelerator: { enum: ['nvidia-l4', 'nvidia-t4'] } },
    },
  }));
  return {
    api: { callTool, describeTool } as unknown as MusterApi,
    callTool,
    describeTool,
  };
}

describe('ClusterManagerClient', () => {
  it('calls create_node_pool with dryRun and only what the person set', async () => {
    const { api, callTool } = makeMusterApi({ cluster: 'wc1', pool: 'gpu-l4' });
    const client = new ClusterManagerClient(api, 'inst-1');
    await client.createNodePool(
      {
        cluster: 'wc1',
        namespace: 'org-acme',
        name: 'gpu-l4',
        accelerator: 'nvidia-l4',
        maxGpus: 4,
        sizes: [],
      },
      { dryRun: true },
    );
    expect(callTool).toHaveBeenCalledWith(
      'x_cluster-manager_create_node_pool',
      {
        cluster: 'wc1',
        namespace: 'org-acme',
        name: 'gpu-l4',
        accelerator: 'nvidia-l4',
        maxGpus: 4,
        dryRun: true,
        mode: 'apply',
      },
      'inst-1',
    );
  });

  it('deploys with mode apply and commits with mode commit', async () => {
    const { api, callTool } = makeMusterApi();
    const client = new ClusterManagerClient(api, 'inst-1');
    await client.createNodePool(
      { cluster: 'wc1', name: 'gpu-l4' },
      { mode: 'apply' },
    );
    await client.createNodePool(
      { cluster: 'wc1', name: 'gpu-l4' },
      { mode: 'commit' },
    );
    expect(
      callTool.mock.calls.map(
        call => (call[1] as Record<string, unknown>).mode,
      ),
    ).toEqual(['apply', 'commit']);
    expect(callTool.mock.calls[0][1]).not.toHaveProperty('dryRun');
  });

  it('passes force to delete_node_pool only when asked', async () => {
    const { api, callTool } = makeMusterApi();
    const client = new ClusterManagerClient(api, 'inst-1');
    await client.deleteNodePool(
      { cluster: 'wc1', name: 'gpu-l4' },
      { mode: 'apply' },
    );
    await client.deleteNodePool(
      { cluster: 'wc1', name: 'gpu-l4' },
      { mode: 'apply', force: true },
    );
    expect(callTool.mock.calls[0][0]).toBe(
      'x_cluster-manager_delete_node_pool',
    );
    expect(callTool.mock.calls[0][1]).not.toHaveProperty('force');
    expect(callTool.mock.calls[1][1]).toMatchObject({ force: true });
  });

  it('unwraps list_clusters and tolerates a null list', async () => {
    const { api } = makeMusterApi({ clusters: null });
    const client = new ClusterManagerClient(api, 'inst-1');
    await expect(client.listClusters()).resolves.toEqual({
      clusters: [],
      clusterApi: undefined,
    });
  });

  it("classifies muster's tool-not-found as not connected", async () => {
    const callTool = jest.fn(async () => {
      throw new Error('tool not found: x_cluster-manager_get_info');
    });
    const client = new ClusterManagerClient(
      { callTool } as unknown as MusterApi,
      'inst-1',
    );
    await expect(client.getInfo()).rejects.toBeInstanceOf(
      ClusterManagerNotConnectedError,
    );
  });

  it("reads the accelerators and the arguments from the create tool's schema, with a fallback", async () => {
    const { api, describeTool } = makeMusterApi();
    describeTool.mockResolvedValueOnce({
      inputSchema: {
        properties: {
          accelerator: { enum: ['nvidia-l4', 'nvidia-t4'] },
          zones: { type: 'array' },
          cache: { type: 'boolean' },
        },
      },
    });
    await expect(
      new ClusterManagerClient(api, 'inst-1').createNodePoolSchema(),
    ).resolves.toEqual({
      accelerators: ['nvidia-l4', 'nvidia-t4'],
      arguments: ['accelerator', 'zones', 'cache'],
    });
    const broken = {
      describeTool: jest.fn(async () => {
        throw new Error('nope');
      }),
    } as unknown as MusterApi;
    const fallback = await new ClusterManagerClient(
      broken,
      'inst-1',
    ).createNodePoolSchema();
    expect(fallback.accelerators).toContain('nvidia-l4');
    expect(fallback.arguments).toEqual([]);
  });

  it('sends zones only when named and the cache as chosen', async () => {
    const { api, callTool } = makeMusterApi({ cluster: 'wc1', pool: 'gpu-l4' });
    const client = new ClusterManagerClient(api, 'inst-1');
    await client.createNodePool(
      { cluster: 'wc1', name: 'gpu-l4', zones: [], cache: false },
      { dryRun: true },
    );
    expect(callTool.mock.calls[0][1]).not.toHaveProperty('zones');
    expect(callTool.mock.calls[0][1]).toMatchObject({ cache: false });
    await client.createNodePool(
      {
        cluster: 'wc1',
        name: 'gpu-l4',
        zones: ['eu-central-1a', 'eu-central-1c'],
        cache: true,
      },
      { mode: 'apply' },
    );
    expect(callTool.mock.calls[1][1]).toMatchObject({
      zones: ['eu-central-1a', 'eu-central-1c'],
      cache: true,
      mode: 'apply',
    });
  });

  it('says the portal session ended when the portal refuses the session token', async () => {
    const { api, callTool } = makeMusterApi();
    callTool.mockRejectedValue(portalRefusal());

    const error = await new ClusterManagerClient(api, 'gazelle')
      .listClusters()
      .catch(e => e);

    expect(error).toBeInstanceOf(PortalSessionEndedError);
    expect(error.message).toBe(PORTAL_SESSION_ENDED_MESSAGE);
  });

  it("keeps muster's own sign-in refusal as cluster-manager's", async () => {
    const { api, callTool } = makeMusterApi();
    callTool.mockRejectedValue(
      new MusterUnauthorizedError(
        "auth_required: server 'cluster-manager' requires authentication",
        'server_sign_in_required',
        'cluster-manager',
        'gazelle',
        'MusterUnauthorizedError',
      ),
    );

    await expect(
      new ClusterManagerClient(api, 'gazelle').listClusters(),
    ).rejects.toBeInstanceOf(ClusterManagerNotConnectedError);
  });
});

describe('ClusterManagerClient app deployments', () => {
  const INPUT = {
    cluster: 'wc1',
    chart: 'oci://gsoci.azurecr.io/charts/giantswarm/x',
    version: '1.2.3',
    targetNamespace: 'x',
    name: undefined,
  };

  it('checks a deployment with the check tool, which muster does not ask for', async () => {
    const { api, callTool } = makeMusterApi({ dryRun: true });
    await new ClusterManagerClient(api, 'gazelle').checkAppDeployment(
      INPUT,
      'commit',
      { checkTool: true },
    );
    expect(callTool.mock.calls[0][0]).toBe(
      'x_cluster-manager_check_app_deployment',
    );
    expect(callTool.mock.calls[0][1]).toEqual({
      cluster: 'wc1',
      chart: INPUT.chart,
      version: '1.2.3',
      targetNamespace: 'x',
      mode: 'commit',
    });
    // No elicitation options: a read-only call.
    expect(callTool.mock.calls[0]).toHaveLength(3);
  });

  it('falls back to deploy_app with dryRun where cluster-manager has no check tool', async () => {
    const { api, callTool } = makeMusterApi({ dryRun: true });
    const approvalPage = jest.fn();
    await new ClusterManagerClient(api, 'gazelle').checkAppDeployment(
      INPUT,
      'apply',
      { checkTool: false, approvalPage },
    );
    expect(callTool.mock.calls[0][0]).toBe('x_cluster-manager_deploy_app');
    expect(callTool.mock.calls[0][1]).toMatchObject({
      dryRun: true,
      mode: 'apply',
    });
    expect(callTool.mock.calls[0]).toContainEqual({
      urlElicitation: true,
      approvalPage,
    });
  });

  it('deploys with the approval page, so muster asks on the page', async () => {
    const { api, callTool } = makeMusterApi({ dryRun: false });
    const approvalPage = jest.fn();
    await new ClusterManagerClient(api, 'gazelle').deployApp(
      INPUT,
      'apply',
      approvalPage,
    );
    expect(callTool.mock.calls[0][1]).not.toHaveProperty('dryRun');
    expect(callTool.mock.calls[0]).toContainEqual({
      urlElicitation: true,
      approvalPage,
    });
  });

  it('passes on an approval the person withheld, not muster’s answer', async () => {
    const { api, callTool } = makeMusterApi();
    const withheld = new MusterInputNotAcceptedError('decline');
    callTool.mockRejectedValueOnce(withheld);
    await expect(
      new ClusterManagerClient(api, 'gazelle').deployApp(
        INPUT,
        'apply',
        jest.fn(),
      ),
    ).rejects.toBe(withheld);
  });

  it('lists a chart’s versions, pre-releases only when asked', async () => {
    const { api, callTool } = makeMusterApi({ versions: ['1.0.0'] });
    const client = new ClusterManagerClient(api, 'gazelle');
    const versions = await client.listChartVersions(INPUT.chart);
    expect(versions).toEqual({
      chart: INPUT.chart,
      versions: ['1.0.0'],
      prereleases: false,
    });
    await client.listChartVersions(INPUT.chart, true);
    expect(callTool.mock.calls[0][1]).toEqual({ chart: INPUT.chart });
    expect(callTool.mock.calls[1][1]).toEqual({
      chart: INPUT.chart,
      includePrereleases: true,
    });
  });

  it('sends the values and the secret values as the text written', async () => {
    const { api, callTool } = makeMusterApi({ dryRun: true });
    const values = '# why\nmode: 0644\non: no\n';
    const secretValues = 'password: 0123\n';
    const input = { ...INPUT, values, secretValues };
    const client = new ClusterManagerClient(api, 'gazelle');
    await client.checkAppDeployment(input, 'apply', { checkTool: true });
    await client.deployApp(input, 'commit');
    for (const [, args] of callTool.mock.calls) {
      expect(args).toMatchObject({ values, secretValues });
    }
  });

  it('reads a chart version’s defaults and its schema with the files it references', async () => {
    const answer = {
      version: '1.0.0',
      hasSchema: true,
      schema: { $ref: 'a.json' },
      refs: { 'a.json': {} },
      compiles: true,
    };
    const { api, callTool } = makeMusterApi(answer);
    const client = new ClusterManagerClient(api, 'gazelle');
    await expect(
      client.getChartValuesSchema(INPUT.chart, '1.0.0'),
    ).resolves.toEqual({ chart: INPUT.chart, ...answer });
    await expect(
      client.getChartDefaultValues(INPUT.chart, '1.0.0'),
    ).resolves.toEqual({
      chart: INPUT.chart,
      version: '1.0.0',
      hasValues: false,
      values: '',
    });
    expect(callTool.mock.calls.map(([name, args]) => [name, args])).toEqual([
      [
        'x_cluster-manager_get_chart_values_schema',
        { chart: INPUT.chart, version: '1.0.0' },
      ],
      [
        'x_cluster-manager_get_chart_default_values',
        { chart: INPUT.chart, version: '1.0.0' },
      ],
    ]);
  });
});
