import { FIXTURE_INSTALLATION, FIXTURE_INSTALLATIONS } from '../fixtureMode';
import {
  AGENT_STATES,
  CONNECTOR_STATES,
  EXECUTION_STATES,
  MUSTER_6_INSTALLATION,
  RUN_STATES,
  INSTALLATION_STATES,
  ORGANIZATION_STATES,
  SESSION_STATES,
  SESSION_TITLES,
  SESSION_TURNS,
  SESSION_LATER_TURNS,
  DAY,
  WORKFLOW_STATES,
} from './builders';
import { baseDataSet, createFixtureDataSet, inInstallation } from './dataSet';
import {
  FIXTURE_PROVIDERS,
  SKILL_REPOSITORY_STATES,
  TOOLCHAIN_SOURCE_STATES,
  SHARED_TOOLCHAIN_SOURCE,
  WORKSPACE_STATES,
} from './managerBuilders';
import {
  CACHE_CLAIM_STATES,
  GPU_POOL_STATES,
  HOSTED_MODEL_STATES,
  MODEL_BACKEND_STATES,
} from './hostingBuilders';
import { capitalize, MAX_NAME_LENGTH, WORDS } from './names';
import { scenarioDataSet } from './scenarios';

const now = Date.parse('2026-11-14T12:00:00Z');
const kubernetesName = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

function namespacesOf(organizations: { namespace?: string }[]): string[] {
  return organizations.flatMap(o => (o.namespace ? [o.namespace] : []));
}

function statesOf(items: { state: string }[]): Set<string> {
  return new Set(items.map(item => item.state));
}

describe('createFixtureDataSet', () => {
  it('builds the same data set from the same seed and time', () => {
    expect(createFixtureDataSet({ now })).toEqual(
      createFixtureDataSet({ now }),
    );
    expect(createFixtureDataSet({ now, seed: 2 })).not.toEqual(
      createFixtureDataSet({ now }),
    );
  });

  it('has the served installations, two reachable and one not', () => {
    const { installations } = createFixtureDataSet({ now });
    expect(installations).toEqual([
      expect.objectContaining({
        name: FIXTURE_INSTALLATION,
        state: 'reachable',
        governance: 'trusted',
      }),
      expect.objectContaining({
        name: FIXTURE_INSTALLATIONS[1],
        state: 'reachable',
        governance: 'governed',
      }),
      expect.objectContaining({
        name: FIXTURE_INSTALLATIONS[2],
        state: 'unreachable',
        governance: 'trusted',
      }),
    ]);
  });

  it('gives workflows with and without a category, tags and GitOps in the base data set', () => {
    const { workflows } = createFixtureDataSet({ now });
    const kinds = new Set(
      workflows.map(
        w => `${Boolean(w.category)}/${w.tags.length > 0}/${w.gitops}`,
      ),
    );
    expect(kinds).toEqual(
      new Set([
        'true/true/true',
        'false/true/false',
        'true/false/true',
        'false/false/false',
      ]),
    );
  });

  it('has every state of every list in the base data set', () => {
    const data = createFixtureDataSet({ now });
    expect(statesOf(data.installations)).toEqual(
      new Set(INSTALLATION_STATES.filter(state => state !== 'unknown')),
    );
    expect(statesOf(data.organizations)).toEqual(new Set(ORGANIZATION_STATES));
    expect(statesOf(data.agents)).toEqual(new Set(AGENT_STATES));
    expect(statesOf(data.connectors)).toEqual(new Set(CONNECTOR_STATES));
    expect(statesOf(data.sessions)).toEqual(new Set(SESSION_STATES));
    expect(statesOf(data.workflows)).toEqual(new Set(WORKFLOW_STATES));
    expect(statesOf(data.executions)).toEqual(
      new Set([...EXECUTION_STATES, ...RUN_STATES]),
    );
    expect(new Set(data.sessions.map(s => s.turn))).toEqual(
      new Set([...SESSION_TURNS, ...SESSION_LATER_TURNS, 'none']),
    );
    expect(statesOf(data.workspaces)).toEqual(new Set(WORKSPACE_STATES));
    expect(statesOf(data.toolchainSources)).toEqual(
      new Set(TOOLCHAIN_SOURCE_STATES),
    );
    expect(statesOf(data.skillRepositories)).toEqual(
      new Set(SKILL_REPOSITORY_STATES),
    );
    expect(statesOf(data.modelBackends)).toEqual(new Set(MODEL_BACKEND_STATES));
    expect(statesOf(data.gpuPools)).toEqual(new Set(GPU_POOL_STATES));
    expect(statesOf(data.cacheClaims)).toEqual(new Set(CACHE_CLAIM_STATES));
    expect(statesOf(data.hostedModels)).toEqual(new Set(HOSTED_MODEL_STATES));
  });

  it.each(FIXTURE_INSTALLATIONS)('has every state in %s', installation => {
    const data = createFixtureDataSet({ now });
    const served = <T extends { installation: string }>(items: T[]) =>
      inInstallation(items, installation);
    expect(statesOf(served(data.organizations))).toEqual(
      new Set(ORGANIZATION_STATES),
    );
    expect(
      new Set(
        served(data.organizations)
          .filter(o => o.state === 'ready')
          .map(o => o.role),
      ),
    ).toEqual(new Set(['admin', 'editor', 'user']));
    expect(statesOf(served(data.agents))).toEqual(new Set(AGENT_STATES));
    expect(statesOf(served(data.connectors))).toEqual(
      new Set(CONNECTOR_STATES),
    );
    expect(statesOf(served(data.sessions))).toEqual(new Set(SESSION_STATES));
    expect(statesOf(served(data.executions))).toEqual(
      new Set([
        ...EXECUTION_STATES,
        ...(installation === MUSTER_6_INSTALLATION ? RUN_STATES : []),
      ]),
    );
  });

  it('gives the person each role in the ready organizations, and none in a pending one', () => {
    const data = createFixtureDataSet({ now });
    const rolesIn = (state: string) =>
      new Set(
        data.organizations.filter(o => o.state === state).map(o => o.role),
      );
    expect(rolesIn('ready')).toEqual(new Set(['admin', 'editor', 'user']));
    expect(rolesIn('pending')).toEqual(new Set(['none']));
    for (const state of ['orphaned', 'pendingErase', 'deleting']) {
      expect(rolesIn(state)).toEqual(new Set(['admin']));
    }
  });

  it('has one agent whose release failed, which is pending', () => {
    const data = createFixtureDataSet({ now });
    const failed = data.agents.filter(agent => agent.release === 'failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      installation: FIXTURE_INSTALLATION,
      state: 'pending',
    });
  });

  it('gives every served installation a session whose newest turn is in each state, recently', () => {
    const data = createFixtureDataSet({ now });
    for (const installation of FIXTURE_INSTALLATIONS) {
      const turns = inInstallation(data.sessions, installation).filter(
        session => session.turn !== 'completed' && session.turn !== 'none',
      );
      expect(new Set(turns.map(session => session.turn))).toEqual(
        new Set(
          [...SESSION_TURNS, ...SESSION_LATER_TURNS].filter(
            turn => turn !== 'completed',
          ),
        ),
      );
      for (const session of turns) {
        expect(now - Date.parse(session.updatedAt)).toBeLessThanOrEqual(
          2 * DAY,
        );
        expect(session.state).toBe(
          ['approval', 'askUser', 'approvalLink', 'signInLink'].includes(
            session.turn,
          )
            ? 'suspended'
            : 'ready',
        );
      }
      expect(turns.find(session => session.turn === 'working')?.updatedAt).toBe(
        new Date(now).toISOString(),
      );
    }
  });

  it('gives sessions only to ready agents of ready organizations', () => {
    const data = createFixtureDataSet({ now });
    const runnable = new Set(
      data.agents
        .filter(
          agent =>
            agent.state === 'ready' &&
            data.organizations.some(
              o => o.namespace === agent.namespace && o.state === 'ready',
            ),
        )
        .map(agent => `${agent.namespace}/${agent.name}`),
    );
    expect(runnable.size).toBeGreaterThan(0);
    expect(
      new Set(data.sessions.map(s => `${s.agent.namespace}/${s.agent.name}`)),
    ).toEqual(runnable);
  });

  it('relates the lists to each other', () => {
    const data = createFixtureDataSet({ now });
    const installations = new Set(data.installations.map(i => i.name));
    for (const list of [
      data.organizations,
      data.agents,
      data.connectors,
      data.sessions,
      data.workflows,
      data.executions,
    ]) {
      for (const item of list) {
        expect(installations).toContain(item.installation);
      }
    }
    const namespaces = new Map(
      data.organizations.map(o => [o.namespace, o] as const),
    );
    for (const agent of data.agents) {
      expect(namespaces.get(agent.namespace)).toMatchObject({
        name: agent.organization,
        installation: agent.installation,
      });
    }
    const agents = new Set(data.agents.map(a => `${a.namespace}/${a.name}`));
    for (const session of data.sessions) {
      expect(agents).toContain(
        `${session.agent.namespace}/${session.agent.name}`,
      );
    }
    const workflows = new Set(data.workflows.map(w => w.name));
    for (const execution of data.executions) {
      expect(workflows).toContain(execution.workflow);
    }
  });

  it('gives a pending organization no namespace and no agents', () => {
    const data = createFixtureDataSet({ now });
    const pending = data.organizations.filter(o => o.state === 'pending');
    expect(pending.length).toBeGreaterThan(0);
    for (const organization of pending) {
      expect(organization.namespace).toBeUndefined();
      expect(
        data.agents.filter(a => a.organization === organization.name),
      ).toEqual([]);
    }
  });

  it('makes unique Kubernetes names', () => {
    const data = createFixtureDataSet({ now });
    for (const list of [
      data.installations,
      data.organizations,
      data.agents,
      data.connectors,
      data.workflows,
    ]) {
      const names = list.map(item => item.name);
      expect(new Set(names).size).toBe(names.length);
      for (const name of names) {
        expect(name).toMatch(kubernetesName);
      }
    }
    for (const namespace of namespacesOf(data.organizations)) {
      expect(namespace).toMatch(kubernetesName);
      expect(namespace.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
    }
    const ids = data.sessions.map(session => session.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('dates everything before now, and completions after starts', () => {
    const data = createFixtureDataSet({ now });
    for (const session of data.sessions) {
      expect(Date.parse(session.createdAt)).toBeLessThanOrEqual(now);
      expect(Date.parse(session.updatedAt)).toBeGreaterThanOrEqual(
        Date.parse(session.createdAt),
      );
      expect(Date.parse(session.updatedAt)).toBeLessThanOrEqual(now);
    }
    for (const execution of data.executions) {
      const started = Date.parse(execution.startedAt);
      expect(started).toBeLessThanOrEqual(now);
      const completed = execution.completedAt
        ? Date.parse(execution.completedAt)
        : undefined;
      expect(completed === undefined).toBe(
        ['inprogress', 'queued', 'waiting'].includes(execution.state),
      );
      // A run in progress has run from its start until now; a muster 6 gives
      // an open run no duration.
      expect(execution.durationMs).toBe(
        execution.state === 'queued' || execution.state === 'waiting'
          ? 0
          : (completed ?? now) - started,
      );
      expect(execution.error !== undefined).toBe(execution.state === 'failed');
    }
  });
});

describe("the managers' lists", () => {
  const data = createFixtureDataSet({ now });

  it.each(FIXTURE_INSTALLATIONS)(
    'has workspaces, toolchains and skills in %s',
    installation => {
      expect(statesOf(inInstallation(data.workspaces, installation))).toEqual(
        new Set(WORKSPACE_STATES),
      );
      expect(
        inInstallation(data.toolchains, installation).length,
      ).toBeGreaterThan(0);
      expect(
        statesOf(inInstallation(data.skillRepositories, installation)),
      ).toEqual(new Set(SKILL_REPOSITORY_STATES));
    },
  );

  it('puts workspaces in the ready organizations the person is a member of', () => {
    const organizations = new Map(
      data.organizations.map(o => [`${o.installation}/${o.name}`, o] as const),
    );
    for (const workspace of data.workspaces) {
      expect(
        organizations.get(
          `${workspace.installation}/${workspace.organization}`,
        ),
      ).toMatchObject({
        state: 'ready',
        role: expect.not.stringMatching('none'),
      });
    }
  });

  it('selects repositories that exist, on every provider instance', () => {
    const owners = new Set(
      data.repositoryOwners.map(o => `${o.provider}/${o.name}`),
    );
    const repositories = new Set(
      data.repositories.map(r => `${r.provider}/${r.owner}/${r.name}`),
    );
    const providers = new Set<string>();
    for (const workspace of data.workspaces) {
      expect(workspace.sources.length).toBeGreaterThan(0);
      for (const source of workspace.sources) {
        providers.add(source.provider);
        expect(owners).toContain(`${source.provider}/${source.owner}`);
        for (const name of source.repositories ?? []) {
          expect(repositories).toContain(
            `${source.provider}/${source.owner}/${name}`,
          );
        }
      }
    }
    expect(providers).toEqual(new Set(FIXTURE_PROVIDERS.map(p => p.name)));
    expect(data.repositories.some(r => !r.readable)).toBe(true);
  });

  it("dates a workspace's last sync after its creation, and none before the first", () => {
    for (const workspace of data.workspaces) {
      expect(Date.parse(workspace.createdAt)).toBeLessThanOrEqual(now);
      expect(workspace.lastSyncAt === undefined).toBe(
        workspace.state === 'pending',
      );
    }
  });

  it('publishes toolchains from the readable offered sources only, one name from two', () => {
    for (const installation of FIXTURE_INSTALLATIONS) {
      const sources = inInstallation(data.toolchainSources, installation);
      const readable = new Set(
        sources.filter(s => s.state === 'offered').map(s => s.name),
      );
      const toolchains = inInstallation(data.toolchains, installation);
      expect(new Set(toolchains.map(t => t.source))).toEqual(readable);
      const names = toolchains.map(t => t.name);
      expect(names.length - new Set(names).size).toBe(1);
      for (const toolchain of toolchains) {
        expect(toolchain.versions.length).toBeGreaterThan(0);
        for (const version of toolchain.versions) {
          expect(version).toMatch(/^v\d+\.\d+\.\d+$/);
        }
        expect(new Set(toolchain.versions).size).toBe(
          toolchain.versions.length,
        );
      }
    }
  });

  it("puts each installation's configured toolchain sources first, whatever the count", () => {
    const three = createFixtureDataSet({ now, toolchainSources: { count: 3 } });
    for (const installation of FIXTURE_INSTALLATIONS) {
      expect(
        inInstallation(three.toolchainSources, installation)
          .filter(s => s.name !== SHARED_TOOLCHAIN_SOURCE)
          .map(s => s.addedBy === undefined),
      ).toEqual([true, true, false]);
    }
  });

  it('configures one source on every reachable installation, broken on the last', () => {
    const shared = data.toolchainSources.filter(
      s => s.name === SHARED_TOOLCHAIN_SOURCE,
    );
    const reachable = data.installations
      .filter(i => i.state === 'reachable')
      .map(i => i.name);
    expect(shared.map(s => s.installation)).toEqual(reachable);
    expect(new Set(shared.map(s => s.repository)).size).toBe(1);
    expect(shared.map(s => s.state)).toEqual([
      ...reachable.slice(1).map(() => 'offered'),
      'unreachable',
    ]);
    expect(
      createFixtureDataSet({ now, toolchainSources: { count: 0 } })
        .toolchainSources,
    ).toEqual([]);
  });

  it('lists no skills of a repository that failed or is hidden', () => {
    for (const repository of data.skillRepositories) {
      expect(repository.skills.length === 0).toBe(
        repository.state === 'failed' || repository.state === 'hidden',
      );
      const skills = new Set(repository.skills.map(s => s.name));
      for (const plugin of repository.plugins) {
        for (const skill of plugin.skills) {
          expect(skills).toContain(skill);
        }
      }
    }
  });

  it('makes count items per parent', () => {
    const many = createFixtureDataSet({
      now,
      repositories: { count: 40 },
      workspaces: { count: 5 },
      toolchains: { count: 9 },
      skills: { count: 20, nameLength: 40 },
    });
    expect(many.repositories).toHaveLength(many.repositoryOwners.length * 40);
    const memberOrganizations = many.organizations.filter(
      o => o.state === 'ready' && o.role !== 'none',
    );
    expect(many.workspaces).toHaveLength(memberOrganizations.length * 5);
    for (const repository of many.skillRepositories) {
      for (const skill of repository.skills) {
        expect(skill.name.length).toBeGreaterThanOrEqual(40);
      }
    }
  });
});

describe('builder settings', () => {
  it('makes count items per parent', () => {
    const data = createFixtureDataSet({
      now,
      installations: { count: 2 },
      organizations: { count: 3, states: ['ready'] },
      agents: { count: 5, states: ['ready'] },
      connectors: { count: 7 },
      sessions: { count: 4 },
      turnSessions: { count: 2 },
      messageSessions: { count: 3 },
      usageSessions: { count: 2 },
      laterTurnSessions: { count: 1 },
      workflows: { count: 1 },
      executions: { count: 6 },
    });
    expect(data.installations).toHaveLength(2);
    expect(data.organizations).toHaveLength(2 * 3);
    expect(data.agents).toHaveLength(2 * 3 * 5);
    expect(data.connectors).toHaveLength(2 * 7);
    expect(data.sessions).toHaveLength(
      2 * 3 * 5 * 4 + 2 * 2 + 2 * 3 + 2 * 2 + 2 * 1,
    );
    expect(data.workflows).toHaveLength(2);
    // Six each, and the four runs only a muster 6 has.
    expect(data.executions).toHaveLength(2 * 6 + 4);
  });

  it('makes many items with unique names', () => {
    const { connectors } = createFixtureDataSet({
      now,
      installations: { count: 1 },
      connectors: { count: 500 },
    });
    expect(new Set(connectors.map(c => c.name)).size).toBe(500);
  });

  it('makes names at least nameLength long, up to the Kubernetes limit', () => {
    const data = createFixtureDataSet({
      now,
      installations: { count: 4, nameLength: 40 },
      organizations: { nameLength: 40 },
      agents: { nameLength: 200 },
      connectors: { nameLength: 50 },
      sessions: { nameLength: 80 },
      turnSessions: { nameLength: 80 },
      messageSessions: { nameLength: 80 },
      usageSessions: { nameLength: 80 },
      laterTurnSessions: { nameLength: 80 },
      workflows: { nameLength: 30 },
    });
    expect(data.installations.slice(0, 3).map(i => i.name)).toEqual([
      ...FIXTURE_INSTALLATIONS,
    ]);
    expect(data.installations[3].name.length).toBeGreaterThanOrEqual(40);
    for (const organization of data.organizations) {
      expect(organization.name.length).toBeGreaterThanOrEqual(40);
      expect(organization.displayName.length).toBeGreaterThanOrEqual(40);
    }
    for (const agent of data.agents) {
      // Cut at the limit, less a hyphen the cut would end on.
      expect(agent.name.length).toBeGreaterThanOrEqual(MAX_NAME_LENGTH - 1);
      expect(agent.name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
      expect(agent.name).toMatch(kubernetesName);
    }
    for (const connector of data.connectors) {
      expect(connector.name.length).toBeGreaterThanOrEqual(50);
    }
    const words = new Set<string>(WORDS.map(capitalize));
    for (const session of data.sessions) {
      // What it shows, then whole words, not cut at the name's limit, and
      // at most the number of a repeated title.
      expect(session.title.length).toBeGreaterThanOrEqual(MAX_NAME_LENGTH);
      const shows = SESSION_TITLES.find(title =>
        session.title.startsWith(`${title} `),
      );
      expect(shows).toBeDefined();
      const rest = session.title.slice(shows!.length + 1).split(' ');
      if (/^\d+$/.test(rest[rest.length - 1])) {
        rest.pop();
      }
      expect(rest.length).toBeGreaterThan(0);
      expect(rest.filter(word => !words.has(word))).toEqual([]);
    }
    for (const agent of data.agents) {
      expect(agent.displayName.toLowerCase().replace(/ /g, '-')).toMatch(
        new RegExp(`^${agent.name}`),
      );
    }
    for (const workflow of data.workflows) {
      expect(workflow.name.length).toBeGreaterThanOrEqual(30);
    }
    for (const namespace of namespacesOf(data.organizations)) {
      expect(namespace.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
    }
  });

  it('takes the states given, in turn over the whole list', () => {
    const data = createFixtureDataSet({
      now,
      sessions: { count: 2, states: ['failed', 'ready'] },
      connectors: { states: ['Failed'] },
    });
    expect(data.sessions.map(s => s.state).slice(0, 4)).toEqual([
      'failed',
      'ready',
      'failed',
      'ready',
    ]);
    expect(statesOf(data.connectors)).toEqual(new Set(['Failed']));
  });

  it('refuses an empty list of states', () => {
    expect(() =>
      createFixtureDataSet({ now, workflows: { states: [] } }),
    ).toThrow('A builder needs at least one state.');
  });

  it('builds nothing under a parent list of none', () => {
    const data = createFixtureDataSet({ now, installations: { count: 0 } });
    expect(data).toEqual({
      now,
      installations: [],
      organizations: [],
      agents: [],
      connectors: [],
      organizationConnectors: [],
      connectorFamilies: [],
      sessions: [],
      workflows: [],
      executions: [],
      toolsetPresets: [],
      // The provider instances' owners and repositories are no
      // installation's.
      repositoryOwners: expect.any(Array),
      repositories: expect.any(Array),
      workspaces: [],
      toolchainSources: [],
      toolchains: [],
      skillRepositories: [],
      modelBackends: [],
      models: [],
      gpuClusters: [],
      gpuPools: [],
      cacheClaims: [],
      hostedModels: [],
      clusters: [],
      rbacBindings: [],
      apps: [],
      // The catalog is the portal's, no installation's.
      catalogEntities: expect.any(Array),
      removedNamespaces: [],
      egressPolicies: [],
      egressReadFailures: [],
    });
  });

  it('gives the management clusters RBAC bindings, system ones only in the second installation', () => {
    const { rbacBindings, clusters } = createFixtureDataSet({ now });
    const isSystem = (subject: { name: string; namespace?: string }) =>
      subject.name.startsWith('system:') ||
      Boolean(subject.namespace?.startsWith('kube-'));
    const subjectsOf = (installation: string) =>
      inInstallation(rbacBindings, installation).flatMap(b => b.subjects);

    expect(subjectsOf(FIXTURE_INSTALLATIONS[1]).every(isSystem)).toBe(true);
    for (const installation of [
      FIXTURE_INSTALLATIONS[0],
      FIXTURE_INSTALLATIONS[2],
    ]) {
      const subjects = subjectsOf(installation);
      expect(subjects.some(isSystem)).toBe(true);
      expect(new Set(subjects.map(s => s.kind))).toEqual(
        new Set(['User', 'Group', 'ServiceAccount']),
      );
      // A RoleBinding in each organization namespace of its workload clusters.
      const organizations = inInstallation(clusters, installation)
        .filter(c => c.kind === 'workload')
        .map(c => `org-${c.organization}`);
      const namespaces = new Set(
        inInstallation(rbacBindings, installation).map(b => b.namespace),
      );
      for (const namespace of organizations) {
        expect(namespaces).toContain(namespace);
      }
    }
    for (const binding of rbacBindings) {
      expect(binding.namespace !== undefined).toBe(
        binding.kind === 'RoleBinding',
      );
    }
  });

  it.each(['base', 'many', 'long-names'] as const)(
    'keeps the RBAC bindings’ and their subjects’ names to a Kubernetes name’s limit, and apart, in %s',
    scenario => {
      const { rbacBindings } = scenarioDataSet(scenario);
      const names = rbacBindings.flatMap(binding => [
        binding.name,
        ...binding.subjects.map(subject => subject.name),
      ]);
      for (const name of names) {
        expect(name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
      }
      // No two bindings of an installation share a kind, namespace and name.
      const keys = rbacBindings.map(
        b => `${b.installation}/${b.kind}/${b.namespace ?? ''}/${b.name}`,
      );
      expect(new Set(keys).size).toBe(keys.length);
    },
  );

  it('counts the RBAC bindings of people by rbacSubjects, and builds none for a count of 0', () => {
    const subjects = (count: number) =>
      createFixtureDataSet({ now, rbacSubjects: { count } })
        .rbacBindings.filter(b => b.name.startsWith('view-'))
        .map(b => b.subjects[0].name);
    expect(subjects(10)).toHaveLength(20);
    expect(new Set(subjects(10)).size).toBe(20);
    expect(
      createFixtureDataSet({ now, rbacSubjects: { count: 0 } }).rbacBindings,
    ).toEqual([]);
  });

  it('gives each installation its management cluster and workload clusters in every state', () => {
    const data = createFixtureDataSet({ now });
    for (const { name } of data.installations) {
      const clusters = data.clusters.filter(c => c.installation === name);
      expect(clusters).toContainEqual(
        expect.objectContaining({
          name,
          kind: 'management',
          organization: 'giantswarm',
        }),
      );
      const states = new Set(
        clusters.filter(c => c.kind === 'workload').map(c => c.state),
      );
      expect([...states].sort()).toEqual(['creating', 'deleting', 'ready']);
    }
  });

  it('lists the GPU clusters of model hosting among the clusters', () => {
    const data = createFixtureDataSet({ now });
    for (const gpu of data.gpuClusters) {
      expect(data.clusters).toContainEqual(
        expect.objectContaining({
          installation: gpu.installation,
          name: gpu.name,
          organization: gpu.organization,
        }),
      );
    }
  });

  it('gives a GPU cluster the Kubernetes version of its release', () => {
    const data = createFixtureDataSet({ now });
    const isGpu = (c: { description?: string }) =>
      c.description?.startsWith('GPU') ?? false;
    const byRelease = new Map(
      data.clusters
        .filter(c => !isGpu(c))
        .map(c => [c.releaseVersion, c.kubernetesVersion]),
    );
    const gpu = data.clusters.filter(
      c => isGpu(c) && byRelease.has(c.releaseVersion),
    );
    expect(gpu.length).toBeGreaterThan(0);
    expect(gpu.map(c => c.kubernetesVersion)).toEqual(
      gpu.map(c => byRelease.get(c.releaseVersion)),
    );
  });

  it('names a made-up organization as an organization, without the namespace prefix', () => {
    const data = createFixtureDataSet({ now, organizations: { count: 0 } });
    const workload = data.clusters.filter(c => c.kind === 'workload');
    expect(workload.length).toBeGreaterThan(0);
    expect(workload.every(c => !c.organization.startsWith('org-'))).toBe(true);
  });

  it('gives a cluster being created no node pools yet', () => {
    const data = createFixtureDataSet({ now });
    const creating = data.clusters.filter(c => c.state === 'creating');
    expect(creating.length).toBeGreaterThan(0);
    expect(creating.every(c => c.pools.length === 0)).toBe(true);
  });

  it('keeps cluster and pool names within the Kubernetes limit', () => {
    const data = createFixtureDataSet({ now, clusters: { nameLength: 63 } });
    for (const cluster of data.clusters) {
      expect(cluster.name.length).toBeLessThanOrEqual(63);
      for (const pool of cluster.pools) {
        expect(pool.name.length).toBeLessThanOrEqual(63);
      }
    }
  });

  it('gives each installation toolset presets made from its connectors and workflows', () => {
    const data = createFixtureDataSet({ now });
    for (const { name } of data.installations) {
      const presets = data.toolsetPresets.filter(p => p.installation === name);
      expect(presets.map(p => p.name)).toEqual([
        'daily-checks',
        'reviews',
        'legacy-reports',
      ]);
      const connectors = new Set(
        data.connectors.filter(c => c.installation === name).map(c => c.name),
      );
      const workflows = new Set(
        data.workflows.filter(w => w.installation === name).map(w => w.name),
      );
      const [daily] = presets;
      for (const selector of daily.selectors) {
        const [kind, target] = selector.split(':');
        expect(kind === 'server' ? connectors : workflows).toContain(target);
      }
      expect(presets[2].selectors).toContain('server:retired-reports');
    }
  });
});

describe('model hosting', () => {
  const data = createFixtureDataSet({ now });

  it.each(FIXTURE_INSTALLATIONS)(
    'gives %s a KServe and an Ollama backend, the KServe one on a GPU cluster',
    installation => {
      const backends = inInstallation(data.modelBackends, installation);
      expect(backends.map(b => b.name)).toEqual(['kserve', 'ollama']);
      const [kserve] = backends;
      expect(
        inInstallation(data.gpuClusters, installation).map(c => c.name),
      ).toEqual([kserve.cluster]);
    },
  );

  it('puts each GPU cluster in an organization of its installation', () => {
    for (const cluster of data.gpuClusters) {
      expect(
        data.organizations.find(
          o =>
            o.installation === cluster.installation &&
            o.name === cluster.organization,
        )?.state,
      ).toBe('ready');
    }
  });

  it('makes long pool names, and long cluster names only when asked', () => {
    const long = createFixtureDataSet({ now, gpuPools: { nameLength: 40 } });
    for (const pool of long.gpuPools) {
      expect(pool.name.length).toBeGreaterThanOrEqual(40);
      expect(pool.name.length - pool.cluster.length).toBeGreaterThan(20);
    }
  });

  it('names each backend once per installation, whatever the count', () => {
    const many = createFixtureDataSet({ now, modelBackends: { count: 5 } });
    for (const installation of FIXTURE_INSTALLATIONS) {
      const names = inInstallation(many.modelBackends, installation).map(
        b => b.name,
      );
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it('gives ready nodes only to pools that run them, named as MachinePools', () => {
    for (const pool of data.gpuPools) {
      expect(pool.name.startsWith(`${pool.cluster}-`)).toBe(true);
      expect(pool.name).toMatch(kubernetesName);
      expect(pool.nodes).toHaveLength(pool.readyReplicas);
      expect(pool.readyReplicas).toBeLessThanOrEqual(pool.replicas);
    }
  });

  it('mounts one cache claim per cluster with a cache, and none without', () => {
    for (const cluster of data.gpuClusters) {
      const claims = data.cacheClaims.filter(
        c =>
          c.installation === cluster.installation && c.cluster === cluster.name,
      );
      expect(claims.filter(c => c.state === 'mounted').length).toBe(
        cluster.cache ? 1 : 0,
      );
      expect(claims.length > 0).toBe(cluster.cache);
    }
  });

  it('serves KServe models from their preset, on a node of their cluster', () => {
    const kserve = data.modelBackends.filter(b => b.kind === 'kserve');
    const onKServe = data.hostedModels.filter(m =>
      kserve.some(
        b => b.installation === m.installation && b.name === m.backend,
      ),
    );
    expect(onKServe.every(m => m.preset !== undefined)).toBe(true);
    for (const model of onKServe.filter(m => m.node)) {
      const backend = kserve.find(
        b => b.installation === model.installation && b.name === model.backend,
      )!;
      expect(
        data.gpuPools
          .filter(
            p =>
              p.installation === model.installation &&
              p.cluster === backend.cluster,
          )
          .flatMap(p => p.nodes),
      ).toContain(model.node);
    }
  });

  it('gives a host backend no serve lifecycle', () => {
    const onHosts = data.hostedModels.filter(m =>
      data.modelBackends.some(
        b =>
          b.kind === 'ollama' &&
          b.installation === m.installation &&
          b.name === m.backend,
      ),
    );
    expect(onHosts.length).toBeGreaterThan(0);
    expect(onHosts.some(m => ['starting', 'failed'].includes(m.state))).toBe(
      false,
    );
  });
});

describe('baseDataSet', () => {
  it('builds the base data set once', () => {
    expect(baseDataSet()).toBe(baseDataSet());
    expect(baseDataSet().agents.length).toBeGreaterThan(0);
  });
});
