import { createFixtureDataSet } from '@giantswarm/backstage-plugin-gs-common/fixtures';

// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- the fixture cluster-manager answers its tools.
import {
  CLUSTER_MANAGER_TOOLS,
  ClusterManagerError,
  mountedClaimOf,
  offersCommit,
  offersTool,
} from '@giantswarm/backstage-plugin-cluster-manager';
import { musterApiOf } from '../../../lib/__testUtils__/musterApiOf';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- the fixture cluster-manager answers its tools.
import { ClusterManagerClient } from '@giantswarm/backstage-plugin-cluster-manager';
import { ModelManagerApiClient } from '../../ModelManagerApiClient';
import { ModelManagerToolsClient } from '../../ModelManagerToolsClient';
import { SETTLE_MS } from '../agentManagerFixtureState';
import { ModelHostingFixtureState } from '../modelHostingFixtureState';
import { clusterManagerFixtureServer } from './clusterManager';
import { AppDeploymentFixtureState } from '../appDeploymentFixtureState';
import { modelManagerFixtureServer } from './modelManager';

const NOW = Date.parse('2026-11-14T12:00:00Z');
const INSTALLATION = 'meadow';

function setup() {
  const data = createFixtureDataSet({ now: NOW });
  let now = NOW;
  const state = new ModelHostingFixtureState(data, () => now);
  const server = clusterManagerFixtureServer(() => state);
  const models = new ModelManagerApiClient({
    musterApi: musterApiOf(modelManagerFixtureServer(() => state)),
    discoveryApi: {} as never,
    fetchApi: {} as never,
    kubernetesApi: {} as never,
    kubernetesAuthProvidersApi: {} as never,
  });
  return {
    data,
    server,
    client: new ClusterManagerClient(musterApiOf(server), INSTALLATION),
    models,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

async function failureOf(call: Promise<unknown>): Promise<ClusterManagerError> {
  const error = await call.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ClusterManagerError);
  return error as ClusterManagerError;
}

describe('the fixture cluster-manager', () => {
  it('has a handler for every tool the pool and cache pages call', () => {
    const { server } = setup();
    expect(Object.keys(server.tools).sort()).toEqual(
      Object.values(CLUSTER_MANAGER_TOOLS).sort(),
    );
  });

  it('offers the pool and cache writes live, Create cluster and Delete in both modes', async () => {
    const { client } = setup();
    const info = await client.getInfo();
    expect(info.modes).toEqual({
      apply: true,
      commit: true,
      commitTools: [
        CLUSTER_MANAGER_TOOLS.createCluster,
        CLUSTER_MANAGER_TOOLS.deleteCluster,
        CLUSTER_MANAGER_TOOLS.deployApp,
        CLUSTER_MANAGER_TOOLS.checkAppDeployment,
      ],
    });
    for (const tool of [
      CLUSTER_MANAGER_TOOLS.listNodePools,
      CLUSTER_MANAGER_TOOLS.createNodePool,
      CLUSTER_MANAGER_TOOLS.deleteNodePool,
      CLUSTER_MANAGER_TOOLS.removeModelCache,
    ]) {
      expect(offersTool(info, tool)).toBe(true);
    }
    expect(offersTool(info, CLUSTER_MANAGER_TOOLS.createCluster)).toBe(true);
    expect(offersCommit(info, CLUSTER_MANAGER_TOOLS.createCluster)).toBe(true);
    expect(offersCommit(info, CLUSTER_MANAGER_TOOLS.createNodePool)).toBe(
      false,
    );
    expect(offersTool(info, CLUSTER_MANAGER_TOOLS.deleteCluster)).toBe(true);
    expect(offersCommit(info, CLUSTER_MANAGER_TOOLS.deleteCluster)).toBe(true);
  });

  it('describes create_node_pool with its accelerators, zones and cache', async () => {
    const { client } = setup();
    const schema = await client.createNodePoolSchema();
    expect(schema.accelerators).toEqual([
      'nvidia-l4',
      'nvidia-a10g',
      'nvidia-t4',
      'nvidia-l40s',
    ]);
    expect(schema.arguments).toEqual(
      expect.arrayContaining(['zones', 'cache']),
    );
  });

  it("lists the GPU cluster of the KServe backend with its pools' releases and cache", async () => {
    const { client, data } = setup();
    const { clusters, clusterApi } = await client.listClusters();
    expect(clusterApi?.state).toBe('served');
    const expected = data.gpuClusters.filter(
      c => c.installation === INSTALLATION,
    );
    expect(clusters.map(c => c.name)).toEqual(expected.map(c => c.name));
    const [cluster] = clusters;
    expect(cluster.poolReleases.length).toBeGreaterThan(0);
    expect(cluster.serving.readiness?.backend.registered).toBe(true);
    expect(expected[0].cache).toBe(true);
    expect(mountedClaimOf(cluster)).toEqual(
      expect.objectContaining({ mounted: true, price: expect.any(Object) }),
    );
  });

  it('lists the pools of a cluster in their phases, owned by their release', async () => {
    const { client } = setup();
    const [cluster] = (await client.listClusters()).clusters;
    const { nodePools } = await client.listNodePools(
      cluster.name,
      cluster.namespace,
    );
    expect(nodePools.length).toBe(cluster.poolReleases.length);
    for (const pool of nodePools) {
      expect(pool.ownerRelease).not.toBeNull();
      expect(pool.name.startsWith(`${cluster.name}-`)).toBe(true);
      expect(pool.steps?.map(s => s.name)).toEqual([
        'release',
        'machinePool',
        'nodes',
      ]);
    }
    const missing = await failureOf(client.listNodePools('nothing'));
    expect(missing.message).toBe(
      'cluster nothing not found: list_clusters names the clusters you may see',
    );
  });

  it('prices a pool in a dry run and creates it, which comes up after a while', async () => {
    const { client, advance } = setup();
    const [cluster] = (await client.listClusters()).clusters;
    const input = {
      cluster: cluster.name,
      namespace: cluster.namespace,
      name: 'gpu-l40s',
      accelerator: 'nvidia-l40s',
    };
    const dry = await client.createNodePool(input, { dryRun: true });
    expect(dry.dryRun).toBe(true);
    expect(dry.sizes?.map(s => s.instanceType)).toEqual([
      'g6e.xlarge',
      'g6e.2xlarge',
      'g6e.4xlarge',
    ]);
    expect(dry.sizes?.every(s => s.pricePerHourUSD! > 0)).toBe(true);
    expect(dry.presetFit?.presets?.length).toBeGreaterThan(0);
    expect(dry.objects.map(o => o.action)).toContain('would-create');
    const before = (await client.listNodePools(cluster.name)).nodePools.length;
    const applied = await client.createNodePool(input);
    expect(applied.dryRun).toBe(false);
    const pools = (await client.listNodePools(cluster.name)).nodePools;
    expect(pools).toHaveLength(before + 1);
    expect(pools.find(p => p.name === `${cluster.name}-gpu-l40s`)?.phase).toBe(
      'creating',
    );
    advance(2 * SETTLE_MS);
    expect(
      (await client.listNodePools(cluster.name)).nodePools.find(
        p => p.name === `${cluster.name}-gpu-l40s`,
      )?.phase,
    ).toBe('ready');
    const badName = await failureOf(
      client.createNodePool({ ...input, name: 'X' }),
    );
    expect(badName.message).toContain('five to twenty lowercase characters');
  });

  it('refuses to delete a pool that serves a model, naming it, and deletes it forced', async () => {
    const { client, models, data, advance } = setup();
    const [cluster] = (await client.listClusters()).clusters;
    const loaded = await models.listLoaded(INSTALLATION, { backend: 'kserve' });
    const node = loaded.find(m => m.node)?.node;
    const pool = data.gpuPools.find(p => node && p.nodes.includes(node))!;
    const name = pool.name.slice(cluster.name.length + 1);
    const refused = await failureOf(
      client.deleteNodePool({ cluster: cluster.name, name }),
    );
    expect(refused.message).toMatch(
      /^node pool .* still runs \d+ busy node\(s\)/,
    );
    expect(refused.refused?.nodes).toContain(node);
    expect(refused.refused?.models.length).toBeGreaterThan(0);
    const deleted = await client.deleteNodePool(
      { cluster: cluster.name, name },
      { force: true },
    );
    expect(deleted.objects.map(o => o.action)).toContain('deleted');
    expect(
      (await client.listNodePools(cluster.name)).nodePools.find(
        p => p.name === pool.name,
      )?.phase,
    ).toBe('removing');
    advance(2 * SETTLE_MS);
    expect(
      (await client.listNodePools(cluster.name)).nodePools.map(p => p.name),
    ).not.toContain(pool.name);
  });

  it('refuses to remove a model cache a served model reads, naming the models', async () => {
    const { client, models, data } = setup();
    const [cluster] = data.gpuClusters.filter(
      c => c.installation === INSTALLATION,
    );
    expect(cluster.cache).toBe(true);
    const loaded = await models.listLoaded(INSTALLATION, { backend: 'kserve' });
    expect(loaded.length).toBeGreaterThan(0);
    const refused = await failureOf(
      client.removeModelCache({ cluster: cluster.name }),
    );
    expect(refused.message).toMatch(
      new RegExp(`^the model cache of ${cluster.name} is in use — `),
    );
    expect(refused.refused?.models).toHaveLength(loaded.length);
  });

  it('removes the cache of a cluster that serves nothing, pricing what goes', async () => {
    const data = createFixtureDataSet({
      now: NOW,
      hostedModels: { states: ['downloaded'] },
    });
    const state = new ModelHostingFixtureState(data, () => NOW);
    const withCache = data.gpuClusters.find(c => c.cache)!;
    const client = new ClusterManagerClient(
      musterApiOf(clusterManagerFixtureServer(() => state)),
      withCache.installation,
    );
    const dry = await client.removeModelCache(
      { cluster: withCache.name },
      { dryRun: true },
    );
    expect(dry.removedClaims?.every(c => c.price!.monthlyUSD > 0)).toBe(true);
    await client.removeModelCache({ cluster: withCache.name });
    const cluster = (await client.listClusters()).clusters.find(
      c => c.name === withCache.name,
    )!;
    expect(cluster.serving.readiness?.cacheClaims).toEqual([]);
    expect(cluster.serving.readiness?.cache?.enabled).toBe(false);
  });

  it('seats no model on a pool being removed, and gives a new pool a node once it is up', async () => {
    const { client, models, advance, data } = setup();
    const removing = data.gpuPools.filter(p => p.state === 'removing');
    expect(removing.length).toBeGreaterThan(0);
    for (const installation of ['meadow', 'fennel']) {
      const nodes = (
        await models.listNodes(installation, { backend: 'kserve' })
      ).map(n => n.name);
      for (const pool of removing.filter(
        p => p.installation === installation,
      )) {
        for (const node of pool.nodes) {
          expect(nodes).not.toContain(node);
        }
      }
    }
    const [cluster] = (await client.listClusters()).clusters;
    await client.createNodePool({
      cluster: cluster.name,
      name: 'gpu-new',
      accelerator: 'nvidia-l40s',
    });
    advance(2 * SETTLE_MS);
    const pool = (await client.listNodePools(cluster.name)).nodePools.find(
      p => p.name === `${cluster.name}-gpu-new`,
    )!;
    expect(pool).toEqual(
      expect.objectContaining({ phase: 'ready', readyReplicas: 1 }),
    );
    const nodes = await models.listNodes(INSTALLATION, { backend: 'kserve' });
    expect(nodes.some(n => n.name.startsWith(`${cluster.name}-gpu-new-`))).toBe(
      true,
    );
  });

  it('keeps a pool written again before its removal settled, and counts only pools that stay for lastPool', async () => {
    const data = createFixtureDataSet({
      now: NOW,
      hostedModels: { states: ['downloaded'] },
    });
    let now = NOW;
    const state = new ModelHostingFixtureState(data, () => now);
    const client = new ClusterManagerClient(
      musterApiOf(clusterManagerFixtureServer(() => state)),
      INSTALLATION,
    );
    const [cluster] = (await client.listClusters()).clusters;
    const pools = (await client.listNodePools(cluster.name)).nodePools.filter(
      p => p.phase !== 'removing',
    );
    const names = pools.map(p => p.name.slice(cluster.name.length + 1));
    const results = [];
    for (const name of names) {
      results.push(
        await client.deleteNodePool(
          { cluster: cluster.name, name },
          { force: true },
        ),
      );
    }
    expect(results.map(r => r.lastPool)).toEqual(
      names.map((_, i) => i === names.length - 1),
    );
    await client.createNodePool({ cluster: cluster.name, name: names[0] });
    now += 2 * SETTLE_MS;
    expect(
      (await client.listNodePools(cluster.name)).nodePools.map(p => p.name),
    ).toContain(`${cluster.name}-${names[0]}`);
  });

  it('refuses an accelerator it does not know, prototype names included', async () => {
    const { client } = setup();
    const [cluster] = (await client.listClusters()).clusters;
    const error = await failureOf(
      client.createNodePool(
        { cluster: cluster.name, name: 'gpu-odd', accelerator: 'constructor' },
        { dryRun: true },
      ),
    );
    expect(error.message).toBe(
      'accelerator "constructor": one of nvidia-l4, nvidia-a10g, nvidia-t4, nvidia-l40s',
    );
  });

  it("links a KServe backend added for a GPU cluster, so the cluster's next pool keeps it", async () => {
    const { data } = setup();
    const state = new ModelHostingFixtureState(data, () => NOW);
    const clusters = new ClusterManagerClient(
      musterApiOf(clusterManagerFixtureServer(() => state)),
      INSTALLATION,
    );
    const tools = new ModelManagerToolsClient(
      musterApiOf(modelManagerFixtureServer(() => state)),
      INSTALLATION,
    );
    const [cluster] = (await clusters.listClusters()).clusters;
    await tools.removeBackend('kserve');
    expect(
      (await clusters.listClusters()).clusters[0].serving.readiness?.backend
        .registered,
    ).toBe(false);
    await tools.addBackend({
      kind: 'kserve',
      cluster: cluster.name,
      servingNamespace: 'model-serving',
    });
    expect(
      (await clusters.listClusters()).clusters[0].serving.readiness?.backend
        .registered,
    ).toBe(true);
    const pool = await clusters.createNodePool({
      cluster: cluster.name,
      name: 'gpu-again',
    });
    expect(pool.backend?.name).toBe('model-backend-kserve');
  });
});

describe('the fixture cluster-manager’s app deployments', () => {
  const CHART = 'oci://gsoci.azurecr.io/charts/giantswarm/metrics-exporter';
  const NO_DELAY = { releases: 0, dryRun: 0, write: 0 };

  function appSetup(installation = INSTALLATION) {
    const data = createFixtureDataSet({ now: NOW });
    const state = new ModelHostingFixtureState(data, () => NOW);
    const apps = new AppDeploymentFixtureState(data);
    const server = clusterManagerFixtureServer(
      () => state,
      undefined,
      NO_DELAY,
      undefined,
      () => apps,
    );
    const workload = data.clusters.filter(
      c => c.installation === installation && c.kind === 'workload',
    );
    return {
      apps,
      client: new ClusterManagerClient(musterApiOf(server), installation),
      gitOps: workload.find(c => c.gitOpsRepository)!,
      plain: workload.find(c => !c.gitOpsRepository)!,
    };
  }

  it('lists the stable versions, and the release candidates when asked', async () => {
    const { client } = appSetup();
    const stable = await client.listChartVersions(CHART);
    expect(stable.latestStable).toBe('2.4.0');
    expect(stable.versions.some(v => v.includes('-'))).toBe(false);
    const all = await client.listChartVersions(CHART, true);
    expect(all.versions[0]).toBe('2.5.0-rc.2');
  });

  it('refuses a chart whose registry is not on the allow list', async () => {
    const { client } = appSetup();
    const error = await failureOf(
      client.listChartVersions('oci://charts.example.org/tools/unlisted-tool'),
    );
    expect(error.message).toMatch(/allow list/);
  });

  it('has no app tools on fennel', async () => {
    const { client } = appSetup('fennel');
    const info = await client.getInfo();
    expect(offersTool(info, CLUSTER_MANAGER_TOOLS.deployApp)).toBe(false);
    expect(offersTool(info, CLUSTER_MANAGER_TOOLS.listChartVersions)).toBe(
      false,
    );
  });

  it('checks a deployment in both modes, and commits it as a pull request', async () => {
    const { client, gitOps } = appSetup();
    const input = {
      cluster: gitOps.name,
      // Ships no schema: takes any value.
      chart: 'oci://gsoci.azurecr.io/charts/giantswarm/ingress-nginx',
      version: '2.4.0',
      upgradePolicy: 'minor' as const,
      targetNamespace: 'monitoring',
      // As written: cluster-manager reads it as YAML 1.1, as Helm does.
      values: [
        'defaultMode: 0644',
        'enabled: no',
        'base: &base { cpu: 1 }',
        'worker:',
        '  <<: *base',
        '  memory: 2',
      ].join('\n'),
    };
    const check = await client.checkAppDeployment(input, 'apply', {
      checkTool: true,
    });
    expect(check.dryRun).toBe(true);
    expect(check.app?.semver).toBe('>=2.4.0 <3.0.0');
    expect(check.objects.map(o => o.kind)).toEqual([
      'OCIRepository',
      'HelmRelease',
    ]);
    const release = check.manifests?.find(m => m.kind === 'HelmRelease');
    expect((release?.spec as { values?: unknown }).values).toEqual({
      defaultMode: 420,
      enabled: false,
      base: { cpu: 1 },
      worker: { cpu: 1, memory: 2 },
    });
    const committed = await client.deployApp(input, 'commit');
    expect(committed.commit?.pullRequest).toMatch(/\/pull\/501$/);
    // The name is taken now.
    const taken = await failureOf(client.deployApp(input, 'apply'));
    expect(taken.message).toMatch(/already exists/);
  });

  it('resolves a range to a version the chart has, where it has pre-releases only', async () => {
    const { client, gitOps } = appSetup();
    const check = await client.checkAppDeployment(
      {
        cluster: gitOps.name,
        chart: 'oci://gsoci.azurecr.io/charts/giantswarm/preview-tool',
        upgradePolicy: 'custom',
        range: '>=2.5.0-0',
        targetNamespace: 'monitoring',
      },
      'apply',
      { checkTool: true },
    );
    expect(check.app?.resolves).toBe('2.5.0-rc.2');
  });

  it('refuses the commit where no repository owns the cluster, and failing values in both', async () => {
    const { client, plain } = appSetup();
    const input = {
      cluster: plain.name,
      chart: CHART,
      version: '2.4.0',
      upgradePolicy: 'none' as const,
      targetNamespace: 'monitoring',
    };
    const commit = await failureOf(
      client.checkAppDeployment(input, 'commit', { checkTool: true }),
    );
    expect(commit.message).toMatch(/commit mode needs the repository/);
    const values = await failureOf(
      client.checkAppDeployment({ ...input, values: 'fail: true' }, 'apply', {
        checkTool: true,
      }),
    );
    expect(values.message).toMatch(/schema/);
  });

  it('applies a deployment and serves its HelmRelease to the Kubernetes fixture', async () => {
    const { client, apps, plain } = appSetup();
    const result = await client.deployApp(
      {
        cluster: plain.name,
        chart: 'oci://registry.example/charts/private-dashboard',
        version: '2.4.0',
        targetNamespace: 'dashboards',
        registryUsername: 'robot',
        registryPassword: 'secret',
      },
      'apply',
    );
    expect(result.app?.pullSecret).toBe('written');
    const objects = apps.kubernetesObjectsOf(INSTALLATION);
    expect(objects.map(o => o.kind)).toEqual(['OCIRepository', 'HelmRelease']);
  });

  it('refuses a private chart without registry credentials', async () => {
    const { client, plain } = appSetup();
    const error = await failureOf(
      client.checkAppDeployment(
        {
          cluster: plain.name,
          chart: 'oci://registry.example/charts/private-dashboard',
          version: '2.4.0',
          targetNamespace: 'dashboards',
        },
        'apply',
        { checkTool: true },
      ),
    );
    expect(error.message).toMatch(/401 unauthorized/);
  });

  it('keeps secret values in a Secret, shown by its keys only', async () => {
    const { client, gitOps } = appSetup();
    const input = {
      cluster: gitOps.name,
      chart: CHART,
      version: '2.4.0',
      targetNamespace: 'monitoring',
      secretValues: 'auth: { password: hunter2 }',
    };
    const check = await client.checkAppDeployment(input, 'commit', {
      checkTool: true,
    });
    expect(check.app?.valuesSecret).toBe('pull-request');
    expect(check.manifests?.map(m => m.kind)).toContain('Secret');
    expect(JSON.stringify(check)).not.toContain('hunter2');
    const refused = await failureOf(
      client.checkAppDeployment(
        { ...input, secretValues: 'replicaCount: hunter2' },
        'apply',
        { checkTool: true },
      ),
    );
    expect(refused.message).toMatch(/\/replicaCount: a secret value/);
    expect(refused.message).not.toContain('hunter2');
  });

  it.each([
    ['metrics-exporter', { hasValues: true, hasSchema: true, compiles: true }],
    ['ingress-nginx', { hasValues: true, hasSchema: false, compiles: false }],
    ['toolbox-agent', { hasValues: false, hasSchema: true, compiles: true }],
    [
      'prometheus-blackbox-exporter',
      { hasValues: true, hasSchema: true, compiles: false },
    ],
  ])('answers the files of %s', async (name, expected) => {
    const { client } = appSetup();
    const chart = `oci://gsoci.azurecr.io/charts/giantswarm/${name}`;
    const { hasValues } = await client.getChartDefaultValues(chart, '2.4.0');
    const schema = await client.getChartValuesSchema(chart, '2.4.0');
    expect({
      hasValues,
      hasSchema: schema.hasSchema,
      compiles: schema.compiles,
    }).toEqual(expected);
  });

  it('fails the first read of each file of grafana-agent, and reads it after', async () => {
    const { client } = appSetup();
    const chart = 'oci://gsoci.azurecr.io/charts/giantswarm/grafana-agent';
    const error = await failureOf(client.getChartDefaultValues(chart, '2.4.0'));
    expect(error.message).toMatch(/503/);
    expect((await client.getChartDefaultValues(chart, '2.4.0')).hasValues).toBe(
      true,
    );
  });
});
