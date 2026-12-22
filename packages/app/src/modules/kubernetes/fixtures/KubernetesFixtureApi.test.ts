// eslint-disable-next-line no-restricted-imports
import { resolve } from 'path';
import { ConfigReader } from '@backstage/config';
import { loadConfig } from '@backstage/config-loader';
import {
  FOREIGN_PUBLIC_AGENT,
  OWN_PUBLIC_AGENT,
  portalSkillRepositories,
  portalSkillSourceOf,
} from '@giantswarm/backstage-plugin-agent-platform/fixtures';
import { FIXTURE_INSTALLATIONS } from '@giantswarm/backstage-plugin-gs-common';
import {
  baseDataSet,
  inInstallation,
  setFixtureScenarioForTests,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
import { MCPServer } from '@giantswarm/backstage-plugin-muster-react';

import { FIXTURE_STAFF_GROUP } from './KubernetesAuthProvidersFixtureApi';
import {
  KubernetesFixtureApi,
  kubernetesFixtureApi,
} from './KubernetesFixtureApi';

describe('KubernetesFixtureApi', () => {
  const api = new KubernetesFixtureApi();
  const get = (path: string, clusterName = 'meadow') =>
    api.proxy({ clusterName, path });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('serves the Agent Platform and Cluster API groups, not model hosting', async () => {
    const response = await get('/apis');
    const names = (await response.json()).groups.map(
      (group: { name: string }) => group.name,
    );

    expect(names).toEqual(
      expect.arrayContaining(['api.kagent.dev', 'muster.giantswarm.io']),
    );
    expect(names).toContain('cluster.x-k8s.io');
    expect(names).not.toContain('serving.kserve.io');
  });

  it("lists each installation's clusters from the data set", async () => {
    const response = await get('/apis/cluster.x-k8s.io/v1beta2/clusters');
    const names = (await response.json()).items.map(
      (item: { metadata: { name: string } }) => item.metadata.name,
    );
    expect(names.sort()).toEqual(
      inInstallation(baseDataSet().clusters, 'meadow')
        .map(cluster => cluster.name)
        .sort(),
    );
  });

  it('lists only the objects a label selector matches', async () => {
    const cluster = inInstallation(baseDataSet().clusters, 'meadow').find(
      c => c.provider === 'aws' && c.pools.length > 0,
    )!;
    const namespace =
      cluster.kind === 'management'
        ? 'org-giantswarm'
        : `org-${cluster.organization}`;
    const response = await get(
      `/apis/cluster.x-k8s.io/v1beta2/namespaces/${namespace}/machinepools?labelSelector=${encodeURIComponent(
        `cluster.x-k8s.io/cluster-name=${cluster.name}`,
      )}`,
    );
    const names = (await response.json()).items.map(
      (item: { metadata: { name: string } }) => item.metadata.name,
    );
    expect(names.sort()).toEqual(cluster.pools.map(p => p.name).sort());
  });

  it('discovers the versions and resources the resource classes read', async () => {
    const group = await (await get('/apis/muster.giantswarm.io')).json();
    expect(group.versions).toEqual([
      { groupVersion: 'muster.giantswarm.io/v1alpha1', version: 'v1alpha1' },
    ]);

    const resources = await (
      await get('/apis/muster.giantswarm.io/v1alpha1')
    ).json();
    expect(resources.resources.map((r: { name: string }) => r.name)).toEqual(
      expect.arrayContaining(['mcpservers', 'workflows']),
    );
  });

  it('prefers the newest version of a group, as an API server does', async () => {
    const group = await (await get('/apis/source.toolkit.fluxcd.io')).json();

    expect(group.preferredVersion).toEqual({
      groupVersion: 'source.toolkit.fluxcd.io/v1',
      version: 'v1',
    });
    expect(group.versions[0]).toEqual(group.preferredVersion);
  });

  it('answers the server version', async () => {
    const response = await get('/version');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(
      expect.objectContaining({ gitVersion: expect.stringMatching(/^v1\./) }),
    );
  });

  it('lists muster’s MCP servers and workflows of the installation', async () => {
    const data = baseDataSet();
    const list = await get(
      '/apis/muster.giantswarm.io/v1alpha1/mcpservers?limit=500',
      'fennel',
    );
    expect(list.status).toBe(200);
    const servers = (await list.json()).items.map(
      (item: object) => new MCPServer(item as any, 'fennel'),
    );
    // muster's own connectors, then one in each ready organization's namespace.
    expect(
      servers.map((s: MCPServer) => [
        s.getNamespace(),
        s.getName(),
        s.getState(),
      ]),
    ).toEqual(
      [
        ...inInstallation(data.connectors, 'fennel'),
        ...inInstallation(data.organizationConnectors, 'fennel'),
      ].map(c => [c.namespace ?? 'agent-platform', c.name, c.state]),
    );

    const workflows = await (
      await get(
        '/apis/muster.giantswarm.io/v1alpha1/namespaces/agent-platform/workflows',
      )
    ).json();
    expect(workflows.items.map((w: { kind: string }) => w.kind)).toEqual(
      inInstallation(data.workflows, 'meadow').map(() => 'Workflow'),
    );

    const [first] = servers;
    const one = await get(
      `/apis/muster.giantswarm.io/v1alpha1/namespaces/agent-platform/mcpservers/${first.getName()}`,
      'fennel',
    );
    expect((await one.json()).metadata.name).toBe(first.getName());
  });

  it('lists the agents of the installation, each with its carrier', async () => {
    const data = baseDataSet();
    const agents = (
      await (await get('/apis/api.kagent.dev/v1alpha3/agents')).json()
    ).items.map((item: { metadata: { name: string } }) => item.metadata.name);
    // An agent whose release failed renders no Agent. Beside the data set's,
    // the public agents agent-manager's fixture shares (docs/fixtures.md,
    // "agent-manager").
    expect(agents.sort()).toEqual(
      [
        ...inInstallation(data.agents, 'meadow')
          .filter(agent => agent.release === 'ready')
          .map(agent => agent.name),
        OWN_PUBLIC_AGENT,
        FOREIGN_PUBLIC_AGENT,
      ].sort(),
    );
    const carriers = (
      await (await get('/apis/api.kagent.dev/v1alpha3/remotemcpservers')).json()
    ).items.map((item: { metadata: { name: string } }) => item.metadata.name);
    expect(carriers.sort()).toEqual(agents);
  });

  it('lists what a source answers once it answers another list', async () => {
    const agent = (name: string) => ({
      apiVersion: 'api.kagent.dev/v1alpha3',
      kind: 'Agent',
      metadata: { name, namespace: 'agents' },
    });
    let objects = [agent('first')];
    const written = new KubernetesFixtureApi([() => objects]);
    const names = async () =>
      (
        await (
          await written.proxy({
            clusterName: 'meadow',
            path: '/apis/api.kagent.dev/v1alpha3/agents',
          })
        ).json()
      ).items.map((item: { metadata: { name: string } }) => item.metadata.name);

    expect(await names()).toEqual(['first']);
    objects = [...objects, agent('second')];
    expect(await names()).toEqual(['first', 'second']);
  });

  it('finds nothing a source does not hold', async () => {
    const empty = new KubernetesFixtureApi([]);
    const list = await empty.proxy({
      clusterName: 'meadow',
      path: '/apis/muster.giantswarm.io/v1alpha1/mcpservers',
    });
    expect((await list.json()).items).toEqual([]);

    const elsewhere = await get(
      '/apis/muster.giantswarm.io/v1alpha1/namespaces/muster/mcpservers',
    );
    expect((await elsewhere.json()).items).toEqual([]);

    const one = await get(
      '/apis/muster.giantswarm.io/v1alpha1/namespaces/agent-platform/mcpservers/gadgets',
    );
    expect(one.status).toBe(404);

    expect((await (await get('/api/v1/namespaces')).json()).items).toEqual([]);

    const otherVersion = await get(
      '/apis/muster.giantswarm.io/v9/mcpservers',
      'fennel',
    );
    expect(otherVersion.status).toBe(404);
  });

  it('allows what an access review asks about', async () => {
    const response = await api.proxy({
      clusterName: 'meadow',
      path: '/apis/authorization.k8s.io/v1/selfsubjectaccessreviews',
      init: {
        method: 'POST',
        body: JSON.stringify({
          spec: { resourceAttributes: { verb: 'list' } },
        }),
      },
    });

    expect((await response.json()).status).toEqual({ allowed: true });
  });

  it('lets only an organization’s admins create its models', async () => {
    const review = async (namespace: string) => {
      const response = await api.proxy({
        clusterName: 'meadow',
        path: '/apis/authorization.k8s.io/v1/selfsubjectaccessreviews',
        init: {
          method: 'POST',
          body: JSON.stringify({
            spec: {
              resourceAttributes: {
                verb: 'create',
                group: 'api.kagent.dev',
                resource: 'modelconfigs',
                namespace,
              },
            },
          }),
        },
      });
      return (await response.json()).status.allowed;
    };
    const namespaceOf = (role: string) =>
      inInstallation(baseDataSet().organizations, 'meadow').find(
        organization =>
          organization.state === 'ready' && organization.role === role,
      )!.namespace!;

    expect(await review(namespaceOf('admin'))).toBe(true);
    expect(await review(namespaceOf('editor'))).toBe(false);
    expect(await review(namespaceOf('user'))).toBe(false);
    expect(await review('kagent')).toBe(true);
  });

  it('fails a request it does not answer, loudly', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    const write = await api.proxy({
      clusterName: 'meadow',
      path: '/apis/muster.giantswarm.io/v1alpha1/namespaces/muster/mcpservers',
      init: { method: 'POST', body: '{}' },
    });
    const unknown = await get('/healthz');

    expect(write.status).toBe(501);
    expect(unknown.status).toBe(501);
    expect(consoleError).toHaveBeenCalledTimes(2);
  });

  it('knows the fixture installations only', async () => {
    await expect(api.getClusters()).resolves.toEqual([
      { name: 'meadow', authProvider: 'serviceAccount' },
      { name: 'fennel', authProvider: 'serviceAccount' },
      { name: 'tarragon', authProvider: 'serviceAccount' },
    ]);
    await expect(api.getCluster('fennel')).resolves.toEqual({
      name: 'fennel',
      authProvider: 'serviceAccount',
    });
    expect((await get('/apis', 'tarragon')).status).toBe(200);
    await expect(api.getCluster('elsewhere')).resolves.toBeUndefined();
    expect((await get('/apis', 'elsewhere')).status).toBe(404);
  });

  it('in mixed-fleet, serves fennel no muster and fails to list tarragon’s API groups', async () => {
    setFixtureScenarioForTests('mixed-fleet');
    try {
      const mixed = kubernetesFixtureApi();
      const getMixed = (path: string, clusterName: string) =>
        mixed.proxy({ clusterName, path });
      const groupsOf = async (clusterName: string) =>
        (await (await getMixed('/apis', clusterName)).json()).groups.map(
          (group: { name: string }) => group.name,
        );

      expect(await groupsOf('meadow')).toContain('muster.giantswarm.io');
      const fennel = await groupsOf('fennel');
      expect(fennel).toContain('api.kagent.dev');
      expect(fennel).not.toContain('muster.giantswarm.io');
      expect(
        (
          await getMixed(
            '/apis/muster.giantswarm.io/v1alpha1/mcpservers',
            'fennel',
          )
        ).status,
      ).toBe(404);
      expect((await getMixed('/apis', 'tarragon')).status).toBe(503);
    } finally {
      setFixtureScenarioForTests(undefined);
    }
  });

  it.each([
    ['kubernetes-error', { meadow: 500, tarragon: 500 }],
    ['kubernetes-partial', { meadow: 200, tarragon: 500 }],
  ] as const)(
    'in %s, fails the reads of objects it names while discovery answers',
    async (scenario, statuses) => {
      setFixtureScenarioForTests(scenario);
      try {
        const scoped = kubernetesFixtureApi();
        const read = (clusterName: string) =>
          scoped.proxy({
            clusterName,
            path: '/apis/application.giantswarm.io/v1alpha1/apps',
          });
        for (const [installation, status] of Object.entries(statuses)) {
          expect((await read(installation)).status).toBe(status);
          expect(
            (await scoped.proxy({ clusterName: installation, path: '/apis' }))
              .status,
          ).toBe(200);
        }
      } finally {
        setFixtureScenarioForTests(undefined);
      }
    },
  );
});

describe('app-config.fixtures.yaml', () => {
  async function fixturesConfig() {
    const root = resolve(__dirname, '../../../../../..');
    const { appConfigs } = await loadConfig({
      configRoot: root,
      configTargets: [{ path: resolve(root, 'app-config.fixtures.yaml') }],
    });
    return ConfigReader.fromConfigs(appConfigs);
  }

  it('lists the group of the guest’s token as staff', async () => {
    const config = await fixturesConfig();

    expect(config.getStringArray('gs.adminGroups')).toContain(
      FIXTURE_STAFF_GROUP,
    );
  });

  it('names the installations every fixture API serves, and only those', async () => {
    const config = await fixturesConfig();

    expect(config.getConfig('gs.installations').keys()).toEqual([
      ...FIXTURE_INSTALLATIONS,
    ]);
  });

  it('configures the skill repositories the fixture SkillDiscoveryApi serves, as it serves them', async () => {
    const config = await fixturesConfig();
    const entries = config.get<
      Array<string | { url: string; path?: string; readOnly?: boolean }>
    >('agentPlatform.skills.repositories');

    expect(
      entries.map(entry =>
        typeof entry === 'string'
          ? { url: entry, path: '', readOnly: false }
          : {
              url: entry.url,
              path: entry.path ?? '',
              readOnly: entry.readOnly ?? false,
            },
      ),
    ).toEqual(portalSkillRepositories().map(portalSkillSourceOf));
  });
});
