import {
  createFixtureDataSet,
  fixtureDataSet,
  fixturePublicNamespaceOf,
  isUnreachableInstallation,
  setFixtureScenarioForTests,
  type FixtureOrganization,
  type OrganizationRole,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';

import { takesToolApproval } from '../agentApprovalFixtures';
import {
  AGENT_MANAGER_TOOLS,
  AgentManagerError,
  hasReachedWrittenRevision,
  type AgentSpec,
  type AgentToolEntry,
} from '../../../lib/agentManager';
import { hasModelOperations } from '../../../lib/organizations';
import { DEFAULT_MODEL_ANNOTATION } from '../../../lib/defaultModel';
import { AgentManagerClient } from '../../AgentManagerClient';
import { musterApiOf } from '../../../lib/__testUtils__/musterApiOf';
import { FIXTURE_PLATFORM_NAMESPACE } from '../agentPlatformFixtureData';
import {
  AgentManagerFixtureState,
  ERASURE_STEPS,
  FOREIGN_ORGANIZATION,
  FOREIGN_PUBLIC_AGENT,
  OWN_PUBLIC_AGENT,
  HELM_PLATFORM_MODEL,
  INCOMPLETE_MODEL,
  INCOMPLETE_MODEL_INSTALLATION,
  INCOMPLETE_ORGANIZATION_MODEL,
  ORGANIZATION_PULL_REQUEST_INSTALLATION,
  RELABEL_MS,
  SETTLE_MS,
  UNCONFIRMED_AGENT_INSTALLATION,
  UNUSED_VERTEX_MODEL,
  SHARED_KEY_MODEL,
  WITHOUT_AGENT_ETAG,
} from '../agentManagerFixtureState';
import {
  agentManagerFixtureServer,
  WITHOUT_MODEL_OPERATIONS,
} from './agentManager';

const NOW = Date.parse('2026-11-14T12:00:00Z');
const INSTALLATION = 'meadow';

function setup() {
  const data = createFixtureDataSet({ now: NOW });
  let now = NOW;
  const state = new AgentManagerFixtureState(data, () => now);
  const server = agentManagerFixtureServer(() => state);
  const musterApi = musterApiOf(server);
  const organizationWith = (role: OrganizationRole): FixtureOrganization =>
    data.organizations.find(
      organization =>
        organization.installation === INSTALLATION &&
        organization.state === 'ready' &&
        organization.role === role,
    )!;
  return {
    data,
    state,
    server,
    client: new AgentManagerClient(musterApi, INSTALLATION),
    organizationWith,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

function specIn(namespace: string, overrides: Partial<AgentSpec> = {}) {
  return {
    namespace,
    name: 'fixture-checker',
    displayName: 'Fixture Checker',
    description: 'Checks the fixtures.',
    modelConfig: 'default',
    toolset: ['preset:read-only'],
    tags: ['checks'],
    ...overrides,
  };
}

describe('the fixture agent-manager', () => {
  it('has a handler for every tool the client calls', () => {
    const { server } = setup();
    expect(Object.keys(server.tools).sort()).toEqual(
      Object.values(AGENT_MANAGER_TOOLS).sort(),
    );
  });

  it('takes an organization by its name, as agent-manager does, and refuses its namespace', async () => {
    const { server, organizationWith, client } = setup();
    const call = (tool: string, args: Record<string, unknown>) =>
      musterApiOf(server).callTool(
        `x_agent-manager_${tool}`,
        args,
        INSTALLATION,
      );
    const { name, namespace } = organizationWith('admin');

    await expect(
      call('list_organization_members', { namespace }),
    ).rejects.toThrow(/^invalid_request: unknown argument namespace/);
    await expect(call('list_model_configs', { namespace })).rejects.toThrow(
      `invalid_request: namespace ${namespace} is the namespace of organization ${name}: pass organization "${name}"`,
    );
    await expect(
      call('list_model_configs', { organization: name }),
    ).resolves.toMatchObject({ organization: name });

    await client.createOrganization({ name: 'newcomers' });
    await expect(
      call('list_organization_members', { organization: 'newcomers' }),
    ).rejects.toThrow(/^conflict: organization newcomers is not ready yet/);
    await expect(
      call('list_organization_members', { organization: 'nobody' }),
    ).rejects.toThrow(/^not_found: organization nobody not found/);
  });

  it('lists the public agents of every organization, and names only the public namespaces that share one', async () => {
    const { client, organizationWith } = setup();
    const { organizations } = await client.listOrganizations();
    const own = organizations.find(
      organization => organization.name === organizationWith('admin').name,
    )!;
    const empty = organizations.find(
      organization => organization.name === organizationWith('user').name,
    )!;

    const listing = await client.listPublicAgents();

    expect(
      listing.agents.map(agent => [agent.organization, agent.name]),
    ).toEqual(
      expect.arrayContaining([
        [own.name, OWN_PUBLIC_AGENT],
        [FOREIGN_ORGANIZATION.name, FOREIGN_PUBLIC_AGENT],
      ]),
    );
    const named = listing.publicNamespaces.map(entry => entry.namespace);
    expect(named).toContain(own.publicNamespace);
    // Every organization has a public namespace; an empty one is named
    // nowhere, and the person's listing names no organization they are not in.
    expect(empty.publicNamespace).toBeDefined();
    expect(named).not.toContain(empty.publicNamespace);
    expect(organizations.map(organization => organization.name)).not.toContain(
      FOREIGN_ORGANIZATION.name,
    );
  });

  it('reaches a public namespace by its organization and public, and refuses the namespace', async () => {
    const { client, server } = setup();
    const call = (tool: string, args: Record<string, unknown>) =>
      musterApiOf(server).callTool(
        `x_agent-manager_${tool}`,
        args,
        INSTALLATION,
      );
    const [guide] = (await client.listPublicAgents()).agents.filter(
      agent => agent.name === FOREIGN_PUBLIC_AGENT,
    );

    await expect(
      call('get_agent', {
        organization: FOREIGN_ORGANIZATION.name,
        public: true,
        name: FOREIGN_PUBLIC_AGENT,
      }),
    ).resolves.toMatchObject({
      organization: FOREIGN_ORGANIZATION.name,
      public: true,
      namespace: guide.namespace,
    });
    await expect(
      call('get_agent', { namespace: guide.namespace, name: guide.name }),
    ).rejects.toThrow(
      `invalid_request: namespace ${guide.namespace} is the public namespace of organization ${FOREIGN_ORGANIZATION.name}`,
    );
    // The client places the start where agent-manager takes it.
    const started = await client.startSession({
      namespace: guide.namespace,
      name: guide.name,
      requestId: 'request-public',
    });
    expect(started.sessionId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("lets an organization's admin change and delete its public agent, and nobody else write another organization's", async () => {
    const { client } = setup();
    const { agents } = await client.listPublicAgents();
    const own = agents.find(agent => agent.name === OWN_PUBLIC_AGENT)!;
    const foreign = agents.find(agent => agent.name === FOREIGN_PUBLIC_AGENT)!;

    await expect(
      client.updateAgent({
        namespace: own.namespace,
        name: own.name,
        description: 'Sorts every request.',
      }),
    ).resolves.toMatchObject({ changed: ['agent.description'] });
    await expect(
      client.deleteAgent(foreign.namespace, foreign.name),
    ).rejects.toMatchObject({
      code: 'forbidden',
      message: expect.stringContaining('only its admins do'),
    });
    await expect(
      client.deleteAgent(own.namespace, own.name),
    ).resolves.toBeDefined();
  });

  it('lists the organizations of the installation with what the person may do', async () => {
    const { client, data } = setup();
    const { organizations } = await client.listOrganizations();
    expect(organizations.map(organization => organization.name)).toEqual(
      data.organizations
        .filter(organization => organization.installation === INSTALLATION)
        .map(organization => organization.name),
    );
    expect(
      organizations.some(
        organization => organization.permissions.createAgents === false,
      ),
    ).toBe(true);
  });

  it('reads the agents of the data set back', async () => {
    const { client, data } = setup();
    const agent = data.agents.find(
      candidate =>
        candidate.installation === INSTALLATION && candidate.state === 'ready',
    )!;
    const answer = await client.getAgent(agent.namespace, agent.name);
    expect(answer).toMatchObject({
      name: agent.name,
      displayName: agent.displayName,
      modelConfig: 'default',
      toolset: ['preset:read-only'],
      ready: true,
    });
    expect(
      await client.getAgentStatus(agent.namespace, agent.name),
    ).toMatchObject({ verdict: 'ready' });
  });

  it('creates an agent that the Kubernetes API lists and that becomes ready', async () => {
    const { client, state, organizationWith, advance } = setup();
    const { namespace } = organizationWith('editor');

    const validation = await client.validateAgent(specIn(namespace!));
    expect(validation).toMatchObject({ valid: true, mode: 'create' });
    expect(validation.manifests.helmRelease).toContain('fixture-checker');

    const before = state.kubernetesObjectsOf(INSTALLATION);
    const created = await client.createAgent(specIn(namespace!));
    expect(created.status?.verdict).toBe('progressing');
    const objects = state.kubernetesObjectsOf(INSTALLATION);
    expect(objects).not.toBe(before);
    expect(
      objects
        .filter(object => object.metadata.name === 'fixture-checker')
        .map(object => object.kind)
        .sort(),
    ).toEqual(['Agent', 'RemoteMCPServer']);
    expect(state.kubernetesObjectsOf(INSTALLATION)).toBe(objects);

    advance(SETTLE_MS);
    expect(
      await client.getAgentStatus(namespace!, 'fixture-checker'),
    ).toMatchObject({ verdict: 'ready' });
    expect(state.kubernetesObjectsOf(INSTALLATION)).not.toBe(objects);
  });

  it('refuses a create the dry run finds wrong, in agent-manager’s words', async () => {
    const { client, organizationWith, data } = setup();
    const { namespace } = organizationWith('admin');
    const taken = data.agents.find(agent => agent.namespace === namespace)!;

    const validation = await client.validateAgent(
      specIn(namespace!, { name: taken.name, modelConfig: 'missing' }),
    );
    expect(validation.valid).toBe(false);
    expect(validation.errors).toEqual([
      expect.stringContaining('already exists'),
      expect.stringContaining('ModelConfig "missing" not found'),
    ]);
    await expect(
      client.createAgent(specIn(namespace!, { modelConfig: 'missing' })),
    ).rejects.toMatchObject({ code: 'invalid_request' });
    await expect(
      client.createAgent(specIn(namespace!, { name: taken.name })),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(client.commitAgent(specIn(namespace!))).rejects.toMatchObject({
      code: 'unsupported',
    });
  });

  it('refuses a create where the person only uses agents', async () => {
    const { client, organizationWith } = setup();
    const { namespace } = organizationWith('user');
    const error = await client
      .createAgent(specIn(namespace!))
      .catch(caught => caught);
    expect(error).toBeInstanceOf(AgentManagerError);
    expect(error.code).toBe('forbidden');
  });

  it('updates an agent: a new generation, the controller catching up later', async () => {
    const { client, data, advance } = setup();
    const agent = data.agents.find(
      candidate =>
        candidate.installation === INSTALLATION &&
        candidate.state === 'ready' &&
        data.organizations.some(
          organization =>
            organization.namespace === candidate.namespace &&
            organization.role !== 'user',
        ),
    )!;
    const before = await client.getAgent(agent.namespace, agent.name);

    const update = {
      namespace: agent.namespace,
      name: agent.name,
      description: 'Changed.',
      systemMessage: 'Answer briefly.',
    };
    expect(await client.validateUpdate(update)).toMatchObject({
      valid: true,
      mode: 'update',
    });
    const result = await client.updateAgent(update);
    expect(result.changed).toEqual([
      'agent.description',
      'agent.systemMessage',
    ]);
    expect(result.agent).toMatchObject({
      description: 'Changed.',
      systemMessage: 'Answer briefly.',
    });

    const fromGeneration = before.status?.generation;
    const progressing = await client.getAgentStatus(
      agent.namespace,
      agent.name,
    );
    expect(hasReachedWrittenRevision(progressing, fromGeneration)).toBe(false);
    advance(SETTLE_MS);
    const settled = await client.getAgentStatus(agent.namespace, agent.name);
    expect(hasReachedWrittenRevision(settled, fromGeneration)).toBe(true);
    expect(settled.verdict).toBe('ready');

    const again = await client.updateAgent(update);
    expect(again.changed).toEqual([]);
  });

  it('deletes an agent', async () => {
    const { client, organizationWith, data } = setup();
    const { namespace } = organizationWith('admin');
    const agent = data.agents.find(
      candidate => candidate.namespace === namespace,
    )!;
    expect(await client.deleteAgent(agent.namespace, agent.name)).toMatchObject(
      { helmReleaseDeleted: true },
    );
    await expect(
      client.getAgent(agent.namespace, agent.name),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('adds and removes members, and leaves the admins to the organization', async () => {
    const { client, organizationWith } = setup();
    const { name: organization } = organizationWith('admin');

    await client.addOrganizationMember({
      organization,
      group: 'reviewers',
      role: 'user',
    });
    expect(
      (await client.listOrganizationMembers(organization)).members,
    ).toContainEqual(expect.objectContaining({ name: 'reviewers' }));
    await client.removeOrganizationMember({
      organization,
      group: 'reviewers',
      role: 'user',
    });
    const { members } = await client.listOrganizationMembers(organization);
    expect(members).not.toContainEqual(
      expect.objectContaining({ name: 'reviewers' }),
    );

    // The admins come from spec.admins: the member tools neither give the
    // role nor take it.
    const admin = members.find(member => member.role === 'admin')!;
    expect(admin.from).toMatch(/spec\.admins/);
    await expect(
      client.addOrganizationMember({
        organization,
        group: 'leads',
        role: 'admin' as 'user',
      }),
    ).rejects.toMatchObject({ code: 'invalid_request' });
    await expect(
      client.removeOrganizationMember({
        organization,
        group: admin.name,
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('answers a create in mode commit with a pull request where it reports commit, and creates nothing', async () => {
    const { data, server, client } = setup();
    // The portal reaches it, so the Create organization dialog offers it.
    expect(
      isUnreachableInstallation(data, ORGANIZATION_PULL_REQUEST_INSTALLATION),
    ).toBe(false);
    const withPullRequests = new AgentManagerClient(
      musterApiOf(server),
      ORGANIZATION_PULL_REQUEST_INSTALLATION,
    );

    expect((await withPullRequests.getInfo()).capabilities?.commit).toBe(true);
    const opened = await withPullRequests.createOrganization({
      name: 'newcomers',
      mode: 'commit',
    });
    expect(opened).toMatchObject({
      created: false,
      commit: { pullRequest: expect.stringMatching(/^https:\/\//) },
    });
    expect(
      (await withPullRequests.listOrganizations()).organizations.map(
        o => o.name,
      ),
    ).not.toContain('newcomers');

    // Where agent-manager reports no commit, it refuses as it words it.
    expect((await client.getInfo()).capabilities?.commit).toBe(false);
    await expect(
      client.createOrganization({ name: 'newcomers', mode: 'commit' }),
    ).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('reports one organization whose Flux labels it cannot confirm, and answers its delete, admins and default model key in mode commit with pull requests', async () => {
    const { data, server } = setup();
    const withPullRequests = new AgentManagerClient(
      musterApiOf(server),
      ORGANIZATION_PULL_REQUEST_INSTALLATION,
    );
    const seeded = data.organizations.filter(organization =>
      organization.seeded?.includes('gitOpsUnconfirmed'),
    );
    // One, ready and the person's to manage, where pull requests are offered.
    expect(seeded).toEqual([
      expect.objectContaining({
        installation: ORGANIZATION_PULL_REQUEST_INSTALLATION,
        state: 'ready',
        role: 'admin',
      }),
    ]);
    const [{ name, namespace }] = seeded;
    const unconfirmed = expect.stringMatching(
      /^agent-manager cannot confirm that the Flux Kustomization .*: Flux may apply it, so mode apply refuses a change of it$/,
    );
    const { organization } = await withPullRequests.getOrganization(name);
    expect(organization).toMatchObject({ gitOpsUnconfirmed: unconfirmed });
    expect(organization).not.toHaveProperty('gitops');
    const listed = (await withPullRequests.listOrganizations()).organizations;
    expect(
      listed.find(candidate => candidate.name === name)?.organization,
    ).toMatchObject({ gitOpsUnconfirmed: unconfirmed });
    // No other organization is so.
    expect(
      listed.filter(candidate => candidate.organization?.gitOpsUnconfirmed),
    ).toHaveLength(1);

    const opened = { pullRequest: expect.stringMatching(/^https:\/\//) };
    expect(
      await withPullRequests.deleteOrganization({ name, mode: 'commit' }),
    ).toMatchObject({ deleted: false, commit: opened });
    const before = organization.admins;
    expect(
      await withPullRequests.updateOrganizationAdmins({
        name,
        adminUsers: [],
        mode: 'commit',
      }),
    ).toMatchObject({ commit: opened });
    // The pull requests are never merged: nothing changed live.
    expect(
      (await withPullRequests.getOrganization(name)).organization,
    ).toMatchObject({ admins: before });
    expect(
      (await withPullRequests.getOrganization(name)).organization.deleting,
    ).toBeUndefined();

    expect(
      await withPullRequests.replaceOrganizationCredential({
        namespace: namespace!,
        secret: 'default-model-key',
        key: 'OPENAI_API_KEY',
        requestId: 'request-unconfirmed',
        mode: 'commit',
      }),
    ).toMatchObject({
      commit: opened,
      credentials: [
        {
          secret: 'default-model-key',
          key: 'OPENAI_API_KEY',
          state: 'committed',
        },
      ],
    });
  });

  it('answers the agent writes in mode commit with a pull request where it reports commit, and writes nothing', async () => {
    const { data, server } = setup();
    const withPullRequests = new AgentManagerClient(
      musterApiOf(server),
      ORGANIZATION_PULL_REQUEST_INSTALLATION,
    );
    const agent = data.agents.find(
      candidate =>
        candidate.installation === ORGANIZATION_PULL_REQUEST_INSTALLATION &&
        data.organizations.some(
          organization =>
            organization.namespace === candidate.namespace &&
            organization.role !== 'user',
        ),
    )!;
    const before = await withPullRequests.getAgent(agent.namespace, agent.name);
    const update = {
      namespace: agent.namespace,
      name: agent.name,
      description: 'Changed.',
    };
    const opened = { pullRequest: expect.stringMatching(/^https:\/\//) };

    // What Edit agent asks before it offers Commit for an agent applied
    // from git: it passes.
    expect(
      await withPullRequests.dryRunCommitUpdateAgent(update),
    ).toMatchObject({ changed: ['agent.description'] });
    expect(await withPullRequests.commitUpdateAgent(update)).toMatchObject({
      commit: opened,
    });
    expect(
      await withPullRequests.commitDeleteAgent(agent.namespace, agent.name),
    ).toMatchObject({ commit: opened });
    expect(
      await withPullRequests.commitAgent(
        specIn(agent.namespace, { name: 'fixture-checker' }),
      ),
    ).toMatchObject({ commit: opened });

    expect(
      await withPullRequests.getAgent(agent.namespace, agent.name),
    ).toEqual(before);
    await expect(
      withPullRequests.getAgent(agent.namespace, 'fixture-checker'),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('reports one agent whose Flux labels it cannot confirm, with its reason, and refuses its writes as agent-manager does', async () => {
    const { server, state } = setup();
    const client = new AgentManagerClient(
      musterApiOf(server),
      UNCONFIRMED_AGENT_INSTALLATION,
    );
    const answers = await Promise.all(
      state
        .agentRefs(UNCONFIRMED_AGENT_INSTALLATION)
        .map(ref => client.getAgent(ref.namespace, ref.name)),
    );
    const unconfirmed = answers.filter(
      answer => answer.managed === 'unconfirmed',
    );
    expect(unconfirmed).toHaveLength(1);
    const [agent] = unconfirmed;
    expect(agent.helmRelease).toMatchObject({
      gitOpsOwned: false,
      gitOpsUnconfirmed: expect.stringMatching(
        /^agent-manager cannot confirm that the Flux Kustomization flux-giantswarm\/agents, .*: Flux may apply it, so mode apply refuses it$/,
      ),
    });
    const { organizations } = await client.listOrganizations();
    const organization = organizations.find(
      listed => listed.namespace === agent.namespace,
    )!;
    expect(
      await client.listOrganizationAgents(organization.name, false),
    ).toContainEqual(
      expect.objectContaining({ name: agent.name, managed: 'unconfirmed' }),
    );

    // Refused as Flux's, not as the person's: they may write there. Live,
    // Flux may undo the write; as a pull request, agent-manager finds no
    // target of its own and none is named.
    const update = {
      namespace: agent.namespace,
      name: agent.name,
      description: 'Changed.',
    };
    await expect(client.updateAgent(update)).rejects.toMatchObject({
      code: 'gitops_owned',
    });
    await expect(
      client.deleteAgent(agent.namespace, agent.name),
    ).rejects.toMatchObject({ code: 'gitops_owned' });
    for (const write of [
      () => client.dryRunCommitUpdateAgent(update),
      () => client.commitUpdateAgent(update),
      () => client.commitDeleteAgent(agent.namespace, agent.name),
    ]) {
      await expect(write()).rejects.toMatchObject({ code: 'conflict' });
    }
    expect(await client.getAgent(agent.namespace, agent.name)).toEqual(agent);
  });

  it('reads the agent marked writesWithdrawn as it was until RELABEL_MS after its first read, then unconfirmed, and refuses its writes from then on', async () => {
    const { data, server, advance } = setup();
    const client = new AgentManagerClient(
      musterApiOf(server),
      UNCONFIRMED_AGENT_INSTALLATION,
    );
    const { namespace, name } = data.agents.find(agent =>
      agent.seeded?.includes('writesWithdrawn'),
    )!;
    const organization = data.organizations.find(
      candidate => candidate.namespace === namespace,
    )!.name;
    const managed = async () =>
      (await client.getAgent(namespace, name)).managed;

    // Time before the first read does not count: the page that reads it
    // first starts the clock.
    await client.listOrganizations();
    advance(2 * RELABEL_MS);
    expect(await managed()).toBe('helmrelease');
    advance(RELABEL_MS - 1);
    expect(await managed()).toBe('helmrelease');

    advance(1);
    expect(await client.getAgent(namespace, name)).toMatchObject({
      managed: 'unconfirmed',
      helmRelease: {
        gitOpsUnconfirmed: expect.stringMatching(
          /^agent-manager cannot confirm that the Flux Kustomization flux-giantswarm\/agents, /,
        ),
      },
    });
    expect(
      await client.listOrganizationAgents(organization, false),
    ).toContainEqual(expect.objectContaining({ name, managed: 'unconfirmed' }));
    await expect(
      client.updateAgent({ namespace, name, refreshSkills: true }),
    ).rejects.toMatchObject({ code: 'gitops_owned' });
  });

  it('creates an organization that turns ready, and changes its admins', async () => {
    const { client, advance } = setup();

    const created = await client.createOrganization({
      name: 'newcomers',
      adminGroups: ['newcomers-admins'],
    });
    expect(created).toMatchObject({ created: true, next: expect.any(String) });
    const listed = async () =>
      (await client.listOrganizations()).organizations.find(
        organization => organization.name === 'newcomers',
      );
    expect((await listed())?.namespace).toBeUndefined();
    await expect(
      client.createOrganization({ name: 'newcomers' }),
    ).rejects.toMatchObject({ code: 'conflict' });

    advance(SETTLE_MS);
    const ready = await listed();
    expect(ready?.namespace).toBe('agents-newcomers');

    await client.updateOrganizationAdmins({
      name: 'newcomers',
      adminGroups: [],
      adminUsers: ['jane@example.com'],
    });
    expect((await listed())?.organization?.admins).toEqual([
      { kind: 'User', name: 'jane@example.com' },
    ]);
    const { members } = await client.listOrganizationMembers(ready!.name);
    expect(
      members.filter(member => member.role === 'admin').map(m => m.name),
    ).toEqual(['jane@example.com']);
  });

  it('adds a model once its key is saved', async () => {
    const { client, organizationWith } = setup();
    const { namespace } = organizationWith('admin');

    const result = await client.setOrganizationModel({
      namespace: namespace!,
      name: 'claude-sonnet',
      provider: 'Anthropic',
      model: 'claude-sonnet-4-6',
      requestId: 'request-1',
    });
    expect(result).toMatchObject({
      kind: 'model',
      created: true,
      credentials: [
        {
          secret: 'claude-sonnet-model-key',
          key: 'ANTHROPIC_API_KEY',
          state: 'present',
        },
      ],
    });
    expect(result).not.toHaveProperty('pending');
    expect(
      (await client.listModelConfigs(namespace!)).map(model => model.name),
    ).toEqual([
      'default',
      UNUSED_VERTEX_MODEL,
      INCOMPLETE_ORGANIZATION_MODEL,
      SHARED_KEY_MODEL,
      'claude-sonnet',
    ]);
  });

  it('reports the platform, the organizations the person may create agents in and the public namespaces of those they are an admin of as managed', async () => {
    const { client, data, organizationWith } = setup();
    const deleting = data.organizations.find(
      organization =>
        organization.installation === INSTALLATION &&
        organization.state === 'deleting',
    )!;
    const { namespaces } = await client.getInfo();
    const publicOf = async (name: string) =>
      (await client.listOrganizations()).organizations.find(
        organization => organization.name === name,
      )?.publicNamespace;
    expect(namespaces.managed).toContain(
      await publicOf(organizationWith('admin').name),
    );
    expect(namespaces.managed).not.toContain(
      await publicOf(organizationWith('editor').name),
    );

    expect(namespaces.default).toBe('kagent');
    expect(namespaces.managed[0]).toBe('kagent');
    expect(namespaces.managed).toContain(organizationWith('admin').namespace);
    expect(namespaces.managed).toContain(organizationWith('editor').namespace);
    expect(namespaces.managed).not.toContain(
      organizationWith('user').namespace,
    );
    expect(deleting.role).toBe('admin');
    expect(namespaces.managed).not.toContain(deleting.namespace);
  });

  it('lets only an organization’s admins create its models', () => {
    const { state, organizationWith } = setup();
    const createModelIn = (namespace: string | undefined) =>
      state.allows(INSTALLATION, {
        verb: 'create',
        group: 'api.kagent.dev',
        resource: 'modelconfigs',
        namespace,
      });

    expect(createModelIn(organizationWith('admin').namespace)).toBe(true);
    expect(createModelIn(organizationWith('editor').namespace)).toBe(false);
    expect(createModelIn(organizationWith('user').namespace)).toBe(false);
    expect(createModelIn('kagent')).toBeUndefined();
    expect(
      state.allows(INSTALLATION, {
        verb: 'create',
        group: 'api.kagent.dev',
        resource: 'agents',
        namespace: organizationWith('editor').namespace,
      }),
    ).toBeUndefined();
  });

  it('lets only an organization’s admins write its members and credentials', () => {
    const { state, organizationWith } = setup();
    const allows = (
      role: OrganizationRole,
      verb: string,
      group: string,
      resource: string,
    ) =>
      state.allows(INSTALLATION, {
        verb,
        group,
        resource,
        namespace: organizationWith(role).namespace,
      });

    for (const verb of ['create', 'update', 'delete']) {
      expect(
        allows('admin', verb, 'rbac.authorization.k8s.io', 'rolebindings'),
      ).toBe(true);
      expect(
        allows('editor', verb, 'rbac.authorization.k8s.io', 'rolebindings'),
      ).toBe(false);
      expect(
        allows('user', verb, 'rbac.authorization.k8s.io', 'rolebindings'),
      ).toBe(false);
    }
    expect(allows('admin', 'update', '', 'secrets')).toBe(true);
    expect(allows('editor', 'update', '', 'secrets')).toBe(false);
    expect(allows('user', 'update', '', 'secrets')).toBe(false);
    // Reading the members is every member's.
    expect(
      allows('user', 'list', 'rbac.authorization.k8s.io', 'rolebindings'),
    ).toBeUndefined();
  });

  it('lets one who manages an organization delete it, and anyone create one but in no-org-create', () => {
    const { state, organizationWith } = setup();
    const organization = (verb: string, name?: string) =>
      state.allows(INSTALLATION, {
        verb,
        group: 'security.giantswarm.io',
        resource: 'organizations',
        ...(name ? { name } : {}),
      });

    expect(organization('delete', organizationWith('admin').name)).toBe(true);
    expect(organization('delete', organizationWith('editor').name)).toBe(false);
    expect(organization('delete', organizationWith('user').name)).toBe(false);
    expect(organization('create')).toBe(true);
    setFixtureScenarioForTests('no-org-create');
    try {
      expect(organization('create')).toBe(false);
    } finally {
      setFixtureScenarioForTests(undefined);
    }
  });

  it('refuses to create an organization in no-org-create', async () => {
    setFixtureScenarioForTests('no-org-create');
    try {
      const { client } = setup();
      await expect(
        client.createOrganization({ name: 'newcomers' }),
      ).rejects.toMatchObject({ code: 'forbidden' });
    } finally {
      setFixtureScenarioForTests(undefined);
    }
  });

  it('annotates the default model and moves the annotation with the mark', async () => {
    const { client, organizationWith, state } = setup();
    const { namespace } = organizationWith('admin');
    const markedIn = () =>
      state
        .kubernetesObjectsOf(INSTALLATION)
        .filter(
          object =>
            object.kind === 'ModelConfig' &&
            object.metadata.namespace === namespace &&
            object.metadata.annotations?.[DEFAULT_MODEL_ANNOTATION] === 'true',
        )
        .map(object => object.metadata.name);
    expect(markedIn()).toEqual(['default']);

    await client.setOrganizationModel({
      namespace: namespace!,
      name: 'claude-sonnet',
      provider: 'Anthropic',
      model: 'claude-sonnet-4-6',
      requestId: 'request-1',
    });
    expect(markedIn()).toEqual(['default']);

    await client.setOrganizationModel({
      namespace: namespace!,
      name: 'claude-sonnet',
      default: true,
      requestId: 'request-2',
    });
    expect(markedIn()).toEqual(['claude-sonnet']);
  });

  it('replaces the key of a model', async () => {
    const { client, organizationWith } = setup();
    const { name, namespace } = organizationWith('admin');

    expect(
      await client.replaceOrganizationCredential({
        namespace: namespace!,
        secret: 'default-model-key',
        key: 'OPENAI_API_KEY',
        requestId: 'request-1',
      }),
    ).toEqual({
      organization: name,
      namespace,
      kind: 'credential',
      name: 'default-model-key',
      created: false,
      credentials: [
        {
          secret: 'default-model-key',
          key: 'OPENAI_API_KEY',
          state: 'present',
        },
      ],
    });
  });

  it('erases an organization once confirmed', async () => {
    const { client, organizationWith } = setup();
    const organization = organizationWith('admin');

    const { erases } = await client.getOrganization(organization.name);
    expect(erases?.models).toEqual([
      'default',
      UNUSED_VERTEX_MODEL,
      INCOMPLETE_ORGANIZATION_MODEL,
      SHARED_KEY_MODEL,
    ]);
    const result = await client.deleteOrganization({
      name: organization.name,
      confirm: organization.name,
    });
    expect(result).toMatchObject({
      deleted: true,
      organization: { deleting: true },
    });
  });

  it.each([INSTALLATION, ORGANIZATION_PULL_REQUEST_INSTALLATION])(
    'erases an organization on Pending erase on %s with Erase now, which sends the typed name in mode commit',
    async installation => {
      const { data, server } = setup();
      const client = new AgentManagerClient(musterApiOf(server), installation);
      const { name } = data.organizations.find(
        organization =>
          organization.installation === installation &&
          organization.state === 'pendingErase',
      )!;

      expect(
        await client.deleteOrganization({
          name,
          confirm: name,
          mode: 'commit',
        }),
      ).toMatchObject({ deleted: true, organization: { deleting: true } });
    },
  );

  it('settles an edit made while the create still settles', async () => {
    const { client, organizationWith, advance } = setup();
    const { namespace } = organizationWith('admin');
    await client.createAgent(specIn(namespace!));
    advance(SETTLE_MS / 2);
    await client.updateAgent({
      namespace: namespace!,
      name: 'fixture-checker',
      description: 'Changed early.',
    });
    advance(SETTLE_MS);
    expect(
      await client.getAgentStatus(namespace!, 'fixture-checker'),
    ).toMatchObject({ verdict: 'ready' });
  });

  it('names the model the controller looked at while a model fix settles', async () => {
    const { client, data, advance } = setup();
    const failed = data.agents.find(
      agent =>
        agent.installation === INSTALLATION &&
        agent.state === 'failed' &&
        data.organizations.some(
          organization =>
            organization.namespace === agent.namespace &&
            organization.role === 'admin',
        ),
    )!;
    await client.updateAgent({
      namespace: failed.namespace,
      name: failed.name,
      modelConfig: 'default',
    });

    const settling = await client.getAgentStatus(failed.namespace, failed.name);
    expect(settling.verdict).toBe('failed');
    expect(settling.summary).toContain('"retired"');
    advance(SETTLE_MS);
    expect(
      await client.getAgentStatus(failed.namespace, failed.name),
    ).toMatchObject({ verdict: 'ready' });
  });

  it('answers a retried write with the same idempotency key once', async () => {
    const { client, organizationWith } = setup();
    const { namespace } = organizationWith('admin');
    const request = {
      namespace: namespace!,
      name: 'claude-sonnet',
      provider: 'Anthropic',
      model: 'claude-sonnet-4-6',
      requestId: 'request-1',
    };
    const first = await client.setOrganizationModel(request);
    expect(first.created).toBe(true);
    expect(await client.setOrganizationModel(request)).toEqual(first);
    // Another key is another write: the model exists by then.
    expect(
      (
        await client.setOrganizationModel({
          ...request,
          requestId: 'request-2',
        })
      ).created,
    ).toBe(false);
  });

  it('starts a session once per idempotency key', async () => {
    const { client, data } = setup();
    const agent = data.agents.find(
      candidate =>
        candidate.installation === INSTALLATION && candidate.state === 'ready',
    )!;
    const request = {
      namespace: agent.namespace,
      name: agent.name,
      requestId: 'request-1',
    };
    const first = await client.startSession(request);
    expect(first.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    expect((await client.startSession(request)).sessionId).toBe(
      first.sessionId,
    );
  });

  it('refuses to rotate a Secret a connector references', async () => {
    const { client, organizationWith } = setup();
    const { name, namespace } = organizationWith('admin');
    const credential = (await client.listOrganizationConnectors(name))
      .flatMap(connector => connector.credentials)
      .find(reference => reference.secret.startsWith('tenant-credential-'))!;

    for (const key of [credential.key, 'another-key']) {
      await expect(
        client.replaceOrganizationCredential({
          namespace: namespace!,
          secret: credential.secret,
          key,
          requestId: 'request-1',
        }),
      ).rejects.toMatchObject({ code: 'unsupported' });
    }
  });

  it.each(['own', 'public'])(
    'replaces an egress credential in the %s namespace',
    async space => {
      const { client, organizationWith } = setup();
      const organization = organizationWith('admin');
      const isPublic = space === 'public';
      const namespace = isPublic
        ? fixturePublicNamespaceOf(organization.name)
        : organization.namespace!;
      const [policy] = await client.listEgressPolicies(namespace);
      const [destination] = policy.destinations;

      await expect(
        client.replaceOrganizationCredential({
          namespace,
          organization: organization.name,
          ...(isPublic && { public: true }),
          secret: destination.credentialSecret!,
          key: destination.credentialKey!,
          requestId: 'request-1',
        }),
      ).resolves.toMatchObject({
        kind: 'credential',
        name: destination.credentialSecret,
        credentials: [
          {
            secret: destination.credentialSecret,
            key: destination.credentialKey,
            state: 'present',
          },
        ],
      });
    },
  );

  it('refuses a replacement no object reads', async () => {
    const { client, organizationWith } = setup();
    const { namespace } = organizationWith('admin');

    await expect(
      client.replaceOrganizationCredential({
        namespace: namespace!,
        secret: 'nobody-reads-it',
        key: 'apiKey',
        requestId: 'request-1',
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('hands out copies: changing an answer changes nothing it holds', async () => {
    const { client, data } = setup();
    const agent = data.agents.find(
      candidate => candidate.installation === INSTALLATION,
    )!;
    const answer = await client.getAgent(agent.namespace, agent.name);
    answer.toolset!.push('preset:full');
    expect(
      (await client.getAgent(agent.namespace, agent.name)).toolset,
    ).toEqual(['preset:read-only']);
  });

  it('erases an organization step by step, then reads it as gone', async () => {
    const { client, state, organizationWith, advance } = setup();
    const organization = organizationWith('admin');
    await client.deleteOrganization({
      name: organization.name,
      confirm: organization.name,
    });
    await expect(
      client.addOrganizationMember({
        organization: organization.name,
        group: 'late',
      }),
    ).rejects.toMatchObject({ code: 'conflict' });

    const steps: (string | undefined)[] = [];
    for (let i = 0; i < ERASURE_STEPS.length; i++) {
      steps.push(
        (await client.getOrganization(organization.name)).organization
          .erasureStep,
      );
      advance(SETTLE_MS);
    }
    expect(steps).toEqual([...ERASURE_STEPS]);
    await expect(
      client.getOrganization(organization.name),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(
      state
        .kubernetesObjectsOf(INSTALLATION)
        .some(object => object.metadata.namespace === organization.namespace),
    ).toBe(false);
  });
});

it('declares the set_organization_model fields the model forms send, except on the installation that predates them', () => {
  const { server } = setup();
  const schema =
    server.inputSchemas?.[AGENT_MANAGER_TOOLS.setOrganizationModel];
  const schemaOf = (installation: string) =>
    (typeof schema === 'function' ? schema(installation) : schema) as {
      properties?: Record<string, unknown>;
    };
  expect(hasModelOperations(schemaOf(INSTALLATION))).toBe(true);
  expect(hasModelOperations(schemaOf(WITHOUT_MODEL_OPERATIONS))).toBe(false);
});

it('adds a Vertex AI model with its project and location', async () => {
  const { client, organizationWith, state } = setup();
  const namespace = organizationWith('admin').namespace!;
  const result = await client.setOrganizationModel({
    namespace,
    name: 'claude-vertex',
    displayName: 'Claude on Vertex AI',
    provider: 'AnthropicVertexAI',
    model: 'claude-sonnet-4-6',
    projectID: 'fixture-models',
    location: 'europe-west1',
    create: true,
    requestId: 'request-1',
  });
  expect(result.credentials).toEqual([
    {
      secret: 'claude-vertex-model-key',
      key: 'GOOGLE_APPLICATION_CREDENTIALS',
      state: 'present',
    },
  ]);
  const model = state
    .kubernetesObjectsOf(INSTALLATION)
    .find(
      object =>
        object.kind === 'ModelConfig' &&
        object.metadata.namespace === namespace &&
        object.metadata.name === 'claude-vertex',
    ) as { metadata: { annotations?: Record<string, string> }; spec?: unknown };
  expect(model.metadata.annotations?.['ui.giantswarm.io/display-name']).toBe(
    'Claude on Vertex AI',
  );
  expect(model.spec).toMatchObject({
    apiKeySecret: 'claude-vertex-model-key',
    apiKeySecretKey: 'GOOGLE_APPLICATION_CREDENTIALS',
    anthropicVertexAI: {
      projectID: 'fixture-models',
      location: 'europe-west1',
    },
  });
});

it('refuses a Vertex AI model without a valid location', async () => {
  const { client, organizationWith } = setup();
  await expect(
    client.setOrganizationModel({
      namespace: organizationWith('admin').namespace!,
      name: 'gemini',
      provider: 'GeminiVertexAI',
      model: 'gemini-2.5-flash',
      projectID: 'fixture-models',
      requestId: 'request-1',
    }),
  ).rejects.toMatchObject({ code: 'invalid_request' });
});

it("writes the installation's models in platform scope", async () => {
  const { client, state } = setup();
  const result = await client.setOrganizationModel({
    namespace: FIXTURE_PLATFORM_NAMESPACE,
    name: 'claude',
    provider: 'Anthropic',
    model: 'claude-sonnet-4-6',
    endpoint: 'https://llm.example.com',
    create: true,
    requestId: 'request-1',
  });
  expect(result.credentials?.[0].secret).toBe('tenant-credential-claude');
  expect(
    state
      .listModelConfigs(INSTALLATION, FIXTURE_PLATFORM_NAMESPACE)
      .map(model => model.name),
  ).toEqual([HELM_PLATFORM_MODEL, 'claude']);

  await expect(
    client.setOrganizationModel({
      namespace: FIXTURE_PLATFORM_NAMESPACE,
      name: 'local',
      provider: 'Ollama',
      model: 'llama3',
      noCredential: true,
      create: true,
      requestId: 'request-2',
    }),
  ).resolves.toMatchObject({ created: true });
  await expect(
    client.deleteModel(FIXTURE_PLATFORM_NAMESPACE, 'claude'),
  ).resolves.toMatchObject({ deleted: true });
});

it('keeps endpoint and noCredential to installation models', async () => {
  const { client, organizationWith } = setup();
  await expect(
    client.setOrganizationModel({
      namespace: organizationWith('admin').namespace!,
      name: 'gpt',
      provider: 'OpenAI',
      model: 'gpt-4.1',
      endpoint: 'https://llm.example.com',
      requestId: 'request-1',
    }),
  ).rejects.toMatchObject({ code: 'invalid_request' });
});

it("refuses to move the default off, edit, delete or replace the key of the installation's Helm-managed model", async () => {
  const { client, state } = setup();
  await client.setOrganizationModel({
    namespace: FIXTURE_PLATFORM_NAMESPACE,
    name: 'local',
    provider: 'Ollama',
    model: 'llama3',
    noCredential: true,
    requestId: 'request-1',
  });
  for (const write of [
    () =>
      client.setOrganizationModel({
        namespace: FIXTURE_PLATFORM_NAMESPACE,
        name: 'local',
        default: true,
        requestId: 'request-2',
      }),
    () =>
      client.setOrganizationModel({
        namespace: FIXTURE_PLATFORM_NAMESPACE,
        name: HELM_PLATFORM_MODEL,
        model: 'gpt-4.1-mini',
        requestId: 'request-3',
      }),
    () => client.deleteModel(FIXTURE_PLATFORM_NAMESPACE, HELM_PLATFORM_MODEL),
  ]) {
    await expect(write()).rejects.toMatchObject({ code: 'gitops_owned' });
  }
  await expect(
    client.replaceOrganizationCredential({
      namespace: FIXTURE_PLATFORM_NAMESPACE,
      secret: 'kagent-openai',
      key: 'OPENAI_API_KEY',
      requestId: 'request-4',
    }),
  ).rejects.toMatchObject({ code: 'invalid_request' });
  const helm = state
    .kubernetesObjectsOf(INSTALLATION)
    .find(object => object.metadata.name === HELM_PLATFORM_MODEL)!;
  expect(helm.metadata.annotations).toMatchObject({
    'meta.helm.sh/release-name': 'kagent',
    'agent-platform.giantswarm.io/is-default-model-config': 'true',
  });
});

it('refuses a create of a model that exists by then', async () => {
  const { client, organizationWith } = setup();
  await expect(
    client.setOrganizationModel({
      namespace: organizationWith('admin').namespace!,
      name: UNUSED_VERTEX_MODEL,
      provider: 'GeminiVertexAI',
      model: 'gemini-2.5-pro',
      create: true,
      requestId: 'request-1',
    }),
  ).rejects.toMatchObject({ code: 'already_exists' });
});

it('deletes a model through delete_organization_object', async () => {
  const { client, state, organizationWith } = setup();
  const namespace = organizationWith('admin').namespace!;
  const [model] = state.listModelConfigs(INSTALLATION, namespace);
  await expect(client.deleteModel(namespace, model.name)).resolves.toEqual(
    expect.objectContaining({ deleted: true, name: model.name }),
  );
  expect(
    state
      .listModelConfigs(INSTALLATION, namespace)
      .map(remaining => remaining.name),
  ).not.toContain(model.name);
  await expect(client.deleteModel(namespace, model.name)).rejects.toThrow(
    'not found',
  );
});

it("answers a delete dry run with the person's permission, deleting nothing", async () => {
  const { client, state, organizationWith } = setup();
  const namespace = organizationWith('admin').namespace!;
  const [model] = state.listModelConfigs(INSTALLATION, namespace);
  await expect(
    client.deleteModel(namespace, model.name, { dryRun: true }),
  ).resolves.toEqual(expect.objectContaining({ deleted: false }));
  expect(
    state
      .listModelConfigs(INSTALLATION, namespace)
      .map(remaining => remaining.name),
  ).toContain(model.name);

  const userNamespace = organizationWith('user').namespace!;
  const [theirs] = state.listModelConfigs(INSTALLATION, userNamespace);
  await expect(
    client.deleteModel(userNamespace, theirs.name, { dryRun: true }),
  ).rejects.toThrow();
});

it('writes and reports the model settings as agent-manager does', async () => {
  const { client, state } = setup();
  const listed = () =>
    state
      .listModelConfigs(INSTALLATION, FIXTURE_PLATFORM_NAMESPACE)
      .find(model => model.name === 'claude');
  await client.setOrganizationModel({
    namespace: FIXTURE_PLATFORM_NAMESPACE,
    name: 'claude',
    provider: 'Anthropic',
    model: 'claude-sonnet-4-6',
    noCredential: true,
    create: true,
    requestId: 'request-1',
  });
  // A new Anthropic model caches its prompts for 5 minutes.
  expect(listed()).toMatchObject({ promptCaching: true, cacheTTL: '5m' });
  expect(listed()).not.toHaveProperty('maxTokens');

  await client.setOrganizationModel({
    namespace: FIXTURE_PLATFORM_NAMESPACE,
    name: 'claude',
    maxTokens: 4096,
    requestId: 'request-2',
  });
  expect(listed()).toMatchObject({ maxTokens: 4096, promptCaching: true });

  await client.setOrganizationModel({
    namespace: FIXTURE_PLATFORM_NAMESPACE,
    name: 'claude',
    maxTokens: 0,
    promptCaching: false,
    requestId: 'request-3',
  });
  expect(listed()).toMatchObject({ promptCaching: false });
  expect(listed()).not.toHaveProperty('maxTokens');
  expect(listed()).not.toHaveProperty('cacheTTL');

  // A refused setting changes nothing, also the settings beside it.
  await expect(
    client.setOrganizationModel({
      namespace: FIXTURE_PLATFORM_NAMESPACE,
      name: 'claude',
      maxTokens: 2048,
      cacheTTL: '2h',
      requestId: 'request-5',
    }),
  ).rejects.toMatchObject({ code: 'invalid_request' });
  expect(listed()).not.toHaveProperty('maxTokens');

  await expect(
    client.setOrganizationModel({
      namespace: FIXTURE_PLATFORM_NAMESPACE,
      name: 'local',
      provider: 'Ollama',
      model: 'llama3',
      noCredential: true,
      maxTokens: 100,
      requestId: 'request-4',
    }),
  ).rejects.toMatchObject({
    code: 'invalid_request',
    message: expect.stringContaining('spec.ollama.maxTokens'),
  });
});

describe('the model whose key Secret is missing', () => {
  it('reads Incomplete and lists no Secret of it to erase', () => {
    const data = createFixtureDataSet({ now: NOW });
    const organization = data.organizations.find(
      candidate =>
        candidate.installation === INCOMPLETE_MODEL_INSTALLATION &&
        candidate.namespace,
    )!;
    organization.role = 'admin';
    const state = new AgentManagerFixtureState(data, () => NOW);

    const model = state
      .kubernetesObjectsOf(INCOMPLETE_MODEL_INSTALLATION)
      .find(
        object =>
          object.kind === 'ModelConfig' &&
          object.metadata?.name === INCOMPLETE_MODEL,
      ) as { status?: { conditions?: { type: string; status: string }[] } };
    expect(model.status?.conditions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'Accepted', status: 'True' }),
        expect.objectContaining({ type: 'ResolvedRefs', status: 'False' }),
      ]),
    );

    const { erases } = state.getOrganization(
      INCOMPLETE_MODEL_INSTALLATION,
      organization.name,
    );
    expect(erases?.models).toContain(INCOMPLETE_MODEL);
    expect(erases?.credentials).not.toContain(`${INCOMPLETE_MODEL}-model-key`);
  });

  it.each([
    ['organization namespace', false],
    ['public namespace', true],
  ])(
    "reads Incomplete in the %s of the admin's organization until Replace key is saved",
    async (_, isPublic) => {
      const { client, organizationWith } = setup();
      const { name: organization } = organizationWith('admin');
      const listed = (await client.listOrganizations()).organizations.find(
        candidate => candidate.name === organization,
      )!;
      const namespace = isPublic ? listed.publicNamespace! : listed.namespace!;
      const keyless = async () =>
        (await client.listModelConfigs(namespace)).find(
          model => model.name === INCOMPLETE_ORGANIZATION_MODEL,
        );
      expect(await keyless()).toMatchObject({
        accepted: true,
        resolvedRefs: false,
      });

      await client.replaceOrganizationCredential({
        namespace,
        organization,
        public: isPublic,
        secret: `${INCOMPLETE_ORGANIZATION_MODEL}-model-key`,
        key: 'ANTHROPIC_API_KEY',
        requestId: 'request-1',
      });

      expect(await keyless()).toMatchObject({ resolvedRefs: true });
    },
  );
});

describe('the agents the data set marks seeded', () => {
  afterEach(() => setFixtureScenarioForTests(undefined));

  it.each(['base', 'many', 'long-names'] as const)(
    'are the ones agent-manager seeds in %s, so their notes hold',
    scenario => {
      // muster's fixture, which the exception asks, reads the page's data set.
      setFixtureScenarioForTests(scenario);
      const data = fixtureDataSet();
      const state = new AgentManagerFixtureState(data, () => NOW);
      for (const { name: installation } of data.installations) {
        const seeded = (seed: 'approvalException' | 'gitOpsUnconfirmed') =>
          data.agents
            .filter(
              agent =>
                agent.installation === installation &&
                agent.seeded?.includes(seed),
            )
            .map(agent =>
              state.getAgent(installation, agent.namespace, agent.name),
            );
        const answers = state
          .agentRefs(installation)
          .map(ref => state.getAgent(installation, ref.namespace, ref.name));
        expect(seeded('approvalException')).toEqual(
          answers.filter(answer => answer.grants?.length),
        );
        expect(seeded('approvalException')).toHaveLength(
          takesToolApproval(installation) ? 1 : 0,
        );
        expect(seeded('gitOpsUnconfirmed')).toEqual(
          answers.filter(answer => answer.managed === 'unconfirmed'),
        );
        expect(seeded('gitOpsUnconfirmed')).toHaveLength(
          installation === UNCONFIRMED_AGENT_INSTALLATION ? 1 : 0,
        );
      }
    },
  );
});

describe('the fixture agent-manager with tool approval', () => {
  /** The agent the data set seeds an exception on. */
  function seeded(state: AgentManagerFixtureState) {
    for (const ref of state.agentRefs(INSTALLATION)) {
      const agent = state.getAgent(INSTALLATION, ref.namespace, ref.name);
      if (agent.grants?.length) return agent;
    }
    throw new Error('no seeded exception');
  }

  it('answers the tool list beside the kagent bindings, which keep their name', async () => {
    const { client, state } = setup();
    const agent = seeded(state);
    const answer = await client.getAgent(agent.namespace, agent.name);
    expect(answer.tools).toEqual([{ server: agent.name }]);
    expect(answer.approvalSettings).toBe(true);
    expect(answer.toolSettings).toEqual(
      expect.arrayContaining([expect.objectContaining({})]),
    );
    expect(answer.grants?.[0]).toMatchObject({ grantedBy: 'dana@example.com' });
  });

  it('splits the update tools and refuses the other tools’ fields in their words', async () => {
    const { client, state } = setup();
    const agent = seeded(state);
    await expect(client.takesSplitUpdates()).resolves.toBe(true);
    expect(() =>
      state.updateAgent(INSTALLATION, {
        namespace: agent.namespace,
        name: agent.name,
        skills: [],
      }),
    ).toThrow('update_agent does not take skills: use update_agent_access');
  });

  it("refuses an Allow over a connector's Ask on create, and grants it only to its connector admin", async () => {
    const { client, state } = setup();
    const agent = seeded(state);
    const asking = (
      agent.toolSettings as Array<string | Record<string, string>>
    )
      .map(entry => (typeof entry === 'string' ? entry : Object.keys(entry)[0]))
      .find(selector => selector.startsWith('tool:'))!;
    await expect(
      client.createAgent({
        ...specIn(agent.namespace, { name: 'copycat' }),
        toolset: undefined,
        tools: [`server:${agent.namespace}/wiki`, { [asking]: 'Allow' }],
      }),
    ).rejects.toThrow(/does not grant exceptions/);
    await client.createAgent({
      ...specIn(agent.namespace, { name: 'copycat' }),
      toolset: undefined,
      tools: [`server:${agent.namespace}/wiki`, asking],
    });
    await expect(
      client.setAgentApproval(agent.namespace, 'copycat', {
        settings: { [asking]: 'Allow' },
      }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('drops the exceptions of connectors the guest is no admin of on any save', async () => {
    const { client, state } = setup();
    const agent = seeded(state);
    const result = await client.updateAgent({
      namespace: agent.namespace,
      name: agent.name,
      description: 'Changed.',
    });
    expect(result.dropped).toEqual([
      expect.objectContaining({ server: `${agent.namespace}/wiki` }),
    ]);
    expect(
      (await client.getAgent(agent.namespace, agent.name)).grants,
    ).toBeUndefined();
  });

  it('refuses a write composed from an older generation, as agent-manager does', async () => {
    const { client, state } = setup();
    const agent = seeded(state);
    await expect(
      client.updateAgent({
        namespace: agent.namespace,
        name: agent.name,
        description: 'Changed.',
        expectedGeneration: (agent.generation ?? 1) - 1,
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      client.setAgentApproval(agent.namespace, agent.name, {
        default: 'Ask',
        expectedGeneration: 99,
      }),
    ).rejects.toThrow(/changed since it was read/);
    await expect(
      client.validateUpdate({
        namespace: agent.namespace,
        name: agent.name,
        description: 'Changed.',
        expectedGeneration: 99,
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('refuses a write with a stale etag and takes the current one', async () => {
    const { client, state } = setup();
    const seededAgent = seeded(state);
    const read = await client.getAgent(seededAgent.namespace, seededAgent.name);
    expect(read.etag).toEqual(expect.any(String));
    const at = { namespace: read.namespace, name: read.name };

    const saved = await client.updateAgent({
      ...at,
      description: 'Changed.',
      etag: read.etag,
    });
    expect(saved.agent.etag).toEqual(expect.any(String));
    expect(saved.agent.etag).not.toBe(read.etag);

    // The etag it read is stale now: every write tool refuses it.
    await expect(
      client.updateAgent({ ...at, description: 'Again.', etag: read.etag }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      client.updateAgent({ ...at, skills: [], etag: read.etag }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      client.setAgentApproval(at.namespace, at.name, {
        default: 'Ask',
        etag: read.etag,
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      client.validateUpdate({ ...at, description: 'Again.', etag: read.etag }),
    ).rejects.toMatchObject({ code: 'conflict' });

    // The current etag is taken by each of the four.
    await expect(
      client.validateUpdate({
        ...at,
        description: 'Again.',
        etag: saved.agent.etag,
      }),
    ).resolves.toMatchObject({ valid: true });
    // What it can reach, less its last entry: update_agent_access alone.
    const fewer = (read.toolSettings as AgentToolEntry[]).slice(0, -1);
    const accessed = await client.updateAgent({
      ...at,
      tools: fewer,
      etag: saved.agent.etag,
    });
    expect(accessed.agent.etag).not.toBe(saved.agent.etag);
    expect((await client.getAgent(at.namespace, at.name)).toolSettings).toEqual(
      fewer,
    );
    await expect(
      client.setAgentApproval(at.namespace, at.name, {
        default: 'Ask',
        etag: accessed.agent.etag,
      }),
    ).resolves.toMatchObject({ defaultApproval: 'Ask' });
  });

  it.each([
    ['meadow', ['expectedGeneration', 'etag']],
    [WITHOUT_AGENT_ETAG, ['expectedGeneration']],
  ])(
    'advertises the version arguments of the four write tools on %s',
    async (installation, advertised) => {
      const { server } = setup();
      const api = musterApiOf(server);
      for (const tool of [
        AGENT_MANAGER_TOOLS.updateAgent,
        AGENT_MANAGER_TOOLS.updateAgentAccess,
        AGENT_MANAGER_TOOLS.setAgentApproval,
        AGENT_MANAGER_TOOLS.validateAgent,
      ]) {
        const { inputSchema } = await api.describeTool(
          `x_agent-manager_${tool}`,
          installation,
        );
        const versions = Object.keys(inputSchema?.properties ?? {}).filter(
          key => key === 'etag' || key === 'expectedGeneration',
        );
        expect([tool, versions.sort()]).toEqual([tool, [...advertised].sort()]);
      }
    },
  );

  it('refuses the etag of a deleted agent for the one created again under its name', async () => {
    const { client, organizationWith } = setup();
    const { namespace } = organizationWith('admin');
    const spec = specIn(namespace!);
    await client.createAgent(spec);
    const first = await client.getAgent(namespace!, spec.name);
    await client.deleteAgent(namespace!, spec.name);
    await client.createAgent(spec);
    const again = await client.getAgent(namespace!, spec.name);

    expect(again.generation).toBe(first.generation);
    expect(again.etag).not.toBe(first.etag);
    await expect(
      client.updateAgent({
        namespace: namespace!,
        name: spec.name,
        description: 'Changed.',
        etag: first.etag,
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('keeps an agent-manager that reports a generation and no etag', () => {
    const { state } = setup();
    const [ref] = state.agentRefs(WITHOUT_AGENT_ETAG);
    const agent = state.getAgent(WITHOUT_AGENT_ETAG, ref.namespace, ref.name);
    expect(agent.generation).toEqual(expect.any(Number));
    expect(agent).not.toHaveProperty('etag');
  });

  it('lists grants with the tools they cover, every readable namespace at once, the others unreadable', async () => {
    const { server, state } = setup();
    const agent = seeded(state);
    const answer = (await server.tools.list_approval_grants(
      {},
      { installation: INSTALLATION, signal: new AbortController().signal },
    )) as { content: Array<{ text: string }> } | Record<string, unknown>;
    const body =
      'content' in answer
        ? JSON.parse((answer.content as Array<{ text: string }>)[0].text)
        : answer;
    const grant = (body.grants as Array<Record<string, unknown>>).find(
      candidate => (candidate.agent as { name: string }).name === agent.name,
    );
    expect(grant).toMatchObject({
      agentDisplayName: agent.displayName,
      tools: [expect.any(String)],
    });
    expect(Array.isArray(body.unreadable)).toBe(true);
    // An organization's namespace is counted, never named.
    const organizations = new Set(
      state
        .listOrganizations(INSTALLATION)
        .organizations.map(listed => listed.organization?.namespace)
        .filter(Boolean),
    );
    expect(
      (body.unreadable as string[]).some(ns => organizations.has(ns)),
    ).toBe(false);
    expect(typeof body.unreadableCount).toBe('number');
  });

  it('reports the settings pending until the write settled, then enforced', async () => {
    const { client, state, advance } = setup();
    const agent = seeded(state);
    expect(agent.approvalEnforcement).toBe('enforced');
    await client.updateAgent({
      namespace: agent.namespace,
      name: agent.name,
      description: 'Changed.',
    });
    const written = await client.getAgent(agent.namespace, agent.name);
    expect(written.approvalEnforcement).toBe('pending');
    expect(written.approvalEnforced).toBeUndefined();
    advance(SETTLE_MS);
    expect(
      (await client.getAgent(agent.namespace, agent.name)).approvalEnforcement,
    ).toBe('enforced');
  });

  it('refuses settings where the namespace serves an older chart, as agent-manager does', async () => {
    const data = createFixtureDataSet({ now: NOW });
    const state = new AgentManagerFixtureState(data, () => NOW);
    const client = new AgentManagerClient(
      musterApiOf(agentManagerFixtureServer(() => state)),
      'tarragon',
    );
    const namespace = state
      .listOrganizations('tarragon')
      .organizations.map(listed => listed.organization?.namespace)
      .find(Boolean)!;
    await expect(
      client.createAgent({
        ...specIn(namespace, { name: 'older-chart' }),
        toolset: undefined,
        tools: [{ 'preset:read-only': 'Ask' }],
      }),
    ).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('says which grants a delete removed', async () => {
    const { client, state } = setup();
    const agent = seeded(state);
    const result = await client.deleteAgent(agent.namespace, agent.name);
    expect(result.dropped).toEqual([
      expect.objectContaining({ reason: 'agent deleted' }),
    ]);
  });

  it('serves the older agent-manager without the approval tools', async () => {
    const { server } = setup();
    const older = new AgentManagerClient(
      musterApiOf(server),
      WITHOUT_MODEL_OPERATIONS,
    );
    await expect(older.takesSplitUpdates()).resolves.toBe(false);
  });
});
