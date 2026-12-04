import {
  createFixtureDataSet,
  FIXTURE_MODEL_CONFIG,
  type FixtureOrganization,
  type OrganizationRole,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';

import { contentNotKustomized } from '../../../lib/publicNamespaces';
import { preparedCredentialOperation } from '../../../lib/credentialOperations';
import { musterApiOf } from '../../../lib/__testUtils__/musterApiOf';
import { saveFixtureModel } from '../../../lib/__testUtils__/saveFixtureModel';
import { AgentManagerClient } from '../../AgentManagerClient';
import { AgentManagerCredentialsFixtureApi } from '../AgentManagerCredentialsFixtureApi';
import {
  AgentManagerFixtureState,
  OWN_PUBLIC_AGENT,
  ORGANIZATION_PULL_REQUEST_INSTALLATION,
  RETIRED_MODEL_CONFIG,
  SETTLE_MS,
  UNUSED_VERTEX_MODEL,
} from '../agentManagerFixtureState';
import { agentManagerFixtureServer } from './agentManager';

const NOW = Date.parse('2026-11-14T12:00:00Z');

/**
 * The fixture agent-manager on `installation`, with the person's
 * organizations by role and each one's two namespaces as `list_organizations`
 * names them.
 */
async function setup(installation = 'meadow', now = () => NOW) {
  const data = createFixtureDataSet({ now: NOW });
  const state = new AgentManagerFixtureState(data, now);
  const server = agentManagerFixtureServer(() => state);
  const client = new AgentManagerClient(musterApiOf(server), installation);
  const { organizations } = await client.listOrganizations();
  const placesOf = (organization: FixtureOrganization) => {
    const listed = organizations.find(
      candidate => candidate.name === organization.name,
    )!;
    return {
      name: organization.name,
      namespace: listed.namespace!,
      publicNamespace: listed.publicNamespace!,
    };
  };
  const organizationWith = (
    role: OrganizationRole,
    organizationState = 'ready',
  ) =>
    placesOf(
      data.organizations.find(
        organization =>
          organization.installation === installation &&
          organization.state === organizationState &&
          organization.role === role,
      )!,
    );
  const names = async (organization: string, isPublic: boolean) =>
    (await client.listOrganizationAgents(organization, isPublic)).map(
      agent => agent.name,
    );
  return {
    data,
    state,
    server,
    client,
    credentials: new AgentManagerCredentialsFixtureApi(state),
    organizationWith,
    names,
    installation,
  };
}

/**
 * A model of an organization's public namespace: its default where it is
 * the first, as when an admin adds one to an empty public namespace.
 */
function publicModel(
  organization: { name: string; publicNamespace: string },
  name = FIXTURE_MODEL_CONFIG,
) {
  return {
    namespace: organization.publicNamespace,
    organization: organization.name,
    public: true,
    name,
    provider: 'OpenAI',
    model: 'gpt-5',
    requestId: `request-${organization.name}-${name}`,
  };
}

function spec(namespace: string, name: string, overrides = {}) {
  return {
    namespace,
    name,
    displayName: name,
    description: 'Checks the fixtures.',
    modelConfig: 'default',
    toolset: ['preset:read-only'],
    ...overrides,
  };
}

describe("the fixture agent-manager's public namespaces", () => {
  it("lists each of an organization's namespaces by its name", async () => {
    const { organizationWith, names, data } = await setup();
    const admin = organizationWith('admin');
    const own = data.agents
      .filter(agent => agent.namespace === admin.namespace)
      .map(agent => agent.name)
      .sort();

    expect(await names(admin.name, false)).toEqual(own);
    expect(await names(admin.name, true)).toEqual([OWN_PUBLIC_AGENT]);
  });

  it("writes the public namespace's model with public, for its organization's admins only", async () => {
    const { client, credentials, organizationWith, installation } =
      await setup();
    const admin = organizationWith('admin');
    const user = organizationWith('user');
    const model = (organization: { name: string; publicNamespace: string }) =>
      client.setOrganizationModel({
        namespace: organization.publicNamespace,
        organization: organization.name,
        public: true,
        name: 'public-sonnet',
        provider: 'Anthropic',
        model: 'claude-sonnet-4-6',
        requestId: `request-${organization.name}`,
      });

    const operation = preparedCredentialOperation(await model(admin))!;
    const read = await credentials.getOperation(installation, operation);
    expect(read.operation.organization).toEqual({
      namespace: admin.publicNamespace,
      organization: admin.name,
    });
    const [pair] = read.operation.result!.credentials!;
    await credentials.saveOperation(installation, operation, read.etag, [
      { secret: pair.secret, key: pair.key, value: 'a value' },
    ]);
    expect(
      (await client.listModelConfigs(admin.publicNamespace)).map(
        listed => listed.name,
      ),
    ).toContain('public-sonnet');
    expect(
      (await client.listModelConfigs(admin.namespace)).map(
        listed => listed.name,
      ),
    ).not.toContain('public-sonnet');

    await expect(model(user)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('creates an agent live in an empty public namespace once it has a model', async () => {
    const { client, state, organizationWith, installation } = await setup();
    // Missing from git: still its admins'; its public namespace is empty,
    // so only list_organizations names it.
    const empty = organizationWith('admin', 'orphaned');
    expect(
      (await client.listPublicAgents()).publicNamespaces.map(
        entry => entry.namespace,
      ),
    ).not.toContain(empty.publicNamespace);
    await saveFixtureModel(client, state, installation, publicModel(empty));

    await client.createAgent(spec(empty.publicNamespace, 'first-public'));

    expect(
      (await client.listOrganizationAgents(empty.name, true)).map(
        agent => agent.name,
      ),
    ).toEqual(['first-public']);
    expect(
      (await client.listPublicAgents()).publicNamespaces.map(
        entry => entry.namespace,
      ),
    ).toContain(empty.publicNamespace);
  });

  it('refuses public on the member tools: an organization’s members are its organization namespace’s', async () => {
    const { server, organizationWith, installation } = await setup();
    await expect(
      musterApiOf(server).callTool(
        'x_agent-manager_list_organization_members',
        { organization: organizationWith('admin').name, public: true },
        installation,
      ),
    ).rejects.toThrow(/^invalid_request: public/);
  });

  it('moves an agent to the public namespace and back, after a dry run that writes nothing', async () => {
    const { client, organizationWith, names, state, installation } =
      await setup();
    const admin = organizationWith('admin');
    // One that runs on the model its public namespace holds too.
    const agent = (await names(admin.name, false)).find(
      name =>
        state.getAgent(installation, admin.namespace, name).modelConfig ===
        'default',
    )!;

    const dryRun = await client.moveAgent({
      organization: admin.name,
      name: agent,
      to: 'public',
      dryRun: true,
    });
    expect(dryRun).toMatchObject({
      moved: false,
      from: { namespace: admin.namespace, public: false },
      to: { namespace: admin.publicNamespace, public: true },
      sessions: {
        yours: expect.any(Array),
        others: null,
        othersUnavailable: expect.stringContaining('go too'),
      },
    });
    // The target holds its model: the model stays.
    expect(dryRun).not.toHaveProperty('modelChange');
    expect(await names(admin.name, false)).toContain(agent);

    await expect(
      client.moveAgent({ organization: admin.name, name: agent, to: 'public' }),
    ).resolves.toMatchObject({ moved: true });
    expect(await names(admin.name, false)).not.toContain(agent);
    expect(await names(admin.name, true)).toContain(agent);

    await client.moveAgent({
      organization: admin.name,
      name: agent,
      to: 'private',
    });
    expect(await names(admin.name, false)).toContain(agent);
    expect(await names(admin.name, true)).not.toContain(agent);
  });

  it('names the connectors outside the public namespaces that a public agent would name', async () => {
    const { client, organizationWith } = await setup();
    const admin = organizationWith('admin');
    const own = `server:${admin.namespace}/wiki`;
    await client.createAgent(
      spec(admin.namespace, 'wiki-helper', {
        toolset: ['preset:read-only', own],
      }),
    );

    const dryRun = await client.moveAgent({
      organization: admin.name,
      name: 'wiki-helper',
      to: 'public',
      dryRun: true,
    });

    expect(dryRun.privateServers).toEqual([own]);
    expect(dryRun.warnings).toEqual([expect.stringContaining(own)]);
  });

  it("switches an agent to the target's default model where the target lacks its model, in both directions, and names the switch in the dry run first", async () => {
    const { client, organizationWith, state, installation } = await setup();
    const admin = organizationWith('admin');
    const switched = (from: string, namespace: string) => ({
      from,
      to: FIXTURE_MODEL_CONFIG,
      reason: `modelConfig ${from} does not exist in namespace ${namespace}: the move switches the agent to ${FIXTURE_MODEL_CONFIG}, the default model of ${namespace}`,
    });
    const modelOf = (namespace: string, name: string) =>
      state.getAgent(installation, namespace, name).modelConfig;
    // The organization's Vertex AI model, which its public namespace lacks.
    await client.createAgent(
      spec(admin.namespace, 'vertex-helper', {
        modelConfig: UNUSED_VERTEX_MODEL,
      }),
    );
    const toPublic = switched(UNUSED_VERTEX_MODEL, admin.publicNamespace);

    const dryRun = await client.moveAgent({
      organization: admin.name,
      name: 'vertex-helper',
      to: 'public',
      dryRun: true,
    });
    expect(dryRun).toMatchObject({
      moved: false,
      modelChange: toPublic,
      notes: [toPublic.reason],
    });
    expect(modelOf(admin.namespace, 'vertex-helper')).toBe(UNUSED_VERTEX_MODEL);
    await expect(
      client.moveAgent({
        organization: admin.name,
        name: 'vertex-helper',
        to: 'public',
      }),
    ).resolves.toMatchObject({ moved: true, modelChange: toPublic });
    expect(modelOf(admin.publicNamespace, 'vertex-helper')).toBe(
      FIXTURE_MODEL_CONFIG,
    );

    // A public model the organization namespace lacks, back.
    await saveFixtureModel(
      client,
      state,
      installation,
      publicModel(admin, 'public-sonnet'),
    );
    await client.createAgent(
      spec(admin.publicNamespace, 'public-helper', {
        modelConfig: 'public-sonnet',
      }),
    );
    const toPrivate = switched('public-sonnet', admin.namespace);
    await expect(
      client.moveAgent({
        organization: admin.name,
        name: 'public-helper',
        to: 'private',
      }),
    ).resolves.toMatchObject({ moved: true, modelChange: toPrivate });
    expect(modelOf(admin.namespace, 'public-helper')).toBe(
      FIXTURE_MODEL_CONFIG,
    );
  });

  it('makes a failed agent ready once its move switched it from its missing model, and its sessions start', async () => {
    let now = NOW;
    const { client, organizationWith, state, installation } = await setup(
      'meadow',
      () => now,
    );
    const admin = organizationWith('admin');
    // The data set's failed agent runs on a model no namespace holds.
    const failed = state
      .listAgentsIn(installation, admin.namespace)
      .find(
        listed =>
          state.getAgent(installation, admin.namespace, listed.name)
            .modelConfig === RETIRED_MODEL_CONFIG,
      )!.name;

    await client.moveAgent({
      organization: admin.name,
      name: failed,
      to: 'public',
    });
    now += SETTLE_MS;

    expect(
      state.getAgent(installation, admin.publicNamespace, failed),
    ).toMatchObject({ modelConfig: FIXTURE_MODEL_CONFIG, ready: true });
    expect(() =>
      state.startSession(installation, {
        namespace: admin.publicNamespace,
        name: failed,
        requestId: 'request-session',
      }),
    ).not.toThrow();
  });

  it('refuses a move into a namespace that holds the name or has no default model to switch to, and one by a person who is no admin, writing nothing', async () => {
    const { client, organizationWith, names } = await setup();
    const admin = organizationWith('admin');
    // Missing from git: its public namespace has no model at all.
    const empty = organizationWith('admin', 'orphaned');
    await client.createAgent(spec(admin.namespace, OWN_PUBLIC_AGENT));
    const listings = async () => [
      await names(admin.name, false),
      await names(admin.name, true),
      await names(empty.name, false),
      await names(empty.name, true),
    ];
    const before = await listings();

    await expect(
      client.moveAgent({
        organization: admin.name,
        name: OWN_PUBLIC_AGENT,
        to: 'public',
      }),
    ).rejects.toMatchObject({
      code: 'conflict',
      message: expect.stringContaining('where its name is free'),
    });
    const [emptys] = await names(empty.name, false);
    await expect(
      client.moveAgent({
        organization: empty.name,
        name: emptys,
        to: 'public',
      }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: expect.stringContaining(
        `namespace ${empty.publicNamespace}, which has no ModelConfigs, so no default model for the move to switch the agent to`,
      ),
    });
    // Its public default deleted: the public namespace keeps a model, none
    // of them the default.
    await client.deleteModel(admin.publicNamespace, FIXTURE_MODEL_CONFIG, {
      organization: admin.name,
      public: true,
    });
    const [agent] = before[0].filter(name => name !== OWN_PUBLIC_AGENT);
    await expect(
      client.moveAgent({ organization: admin.name, name: agent, to: 'public' }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: expect.stringContaining(
        `${admin.publicNamespace} has no default model for the move to switch the agent to`,
      ),
    });
    const editor = organizationWith('editor');
    const [editors] = await names(editor.name, false);
    await expect(
      client.moveAgent({
        organization: editor.name,
        name: editors,
        to: 'public',
      }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    expect(await listings()).toEqual(before);
  });

  it('refuses a public write in mode commit where the content path has no kustomization file, and opens a pull request where it has one', async () => {
    const { client, organizationWith, installation, state } = await setup(
      ORGANIZATION_PULL_REQUEST_INSTALLATION,
    );
    // Made in mode apply: its content path has no kustomization file.
    const made = organizationWith('admin');
    const refusal = await client
      .commitAgent(spec(made.publicNamespace, 'committed-helper'))
      .catch(caught => caught);
    expect(contentNotKustomized(refusal)).toEqual({
      contentPath: `organizations/${made.name}`,
      repository: 'example/fennel-configs',
    });
    // One that runs on the model its public namespace holds too.
    const agent = (await client.listOrganizationAgents(made.name, false))
      .map(listed => listed.name)
      .find(
        name =>
          state.getAgent(installation, made.namespace, name).modelConfig ===
          'default',
      )!;
    await expect(
      client.moveAgent({
        organization: made.name,
        name: agent,
        to: 'public',
        mode: 'commit',
      }),
    ).rejects.toMatchObject({
      message: expect.stringContaining('has no kustomization file'),
    });

    // Applied from git: its content path has one. Its empty public
    // namespace gets a model first.
    const fromGit = organizationWith('admin', 'orphaned');
    await saveFixtureModel(client, state, installation, publicModel(fromGit));
    await expect(
      client.commitAgent(spec(fromGit.publicNamespace, 'committed-helper')),
    ).resolves.toMatchObject({
      commit: { pullRequest: expect.stringContaining('/pull/') },
    });
    // Its failed agent's model is in no namespace: the pull request moves
    // it onto the public namespace's default model.
    const failed = (await client.listOrganizationAgents(fromGit.name, false))
      .map(listed => listed.name)
      .find(
        name =>
          state.getAgent(installation, fromGit.namespace, name).modelConfig ===
          RETIRED_MODEL_CONFIG,
      )!;
    await expect(
      client.moveAgent({
        organization: fromGit.name,
        name: failed,
        to: 'public',
        mode: 'commit',
      }),
    ).resolves.toMatchObject({
      commit: { pullRequest: expect.stringContaining('/pull/') },
      modelChange: { from: RETIRED_MODEL_CONFIG, to: FIXTURE_MODEL_CONFIG },
    });
    expect(await client.listOrganizationAgents(fromGit.name, true)).toEqual([]);
  });

  it("answers the access reviews of a public namespace: its organization's admins write it, every person reads it", async () => {
    const { state, organizationWith, installation } = await setup();
    const review = (verb: string, namespace: string) =>
      state.allows(installation, {
        verb,
        group: 'helm.toolkit.fluxcd.io',
        resource: 'helmreleases',
        namespace,
      });

    expect(review('create', organizationWith('admin').publicNamespace)).toBe(
      true,
    );
    expect(review('delete', organizationWith('editor').publicNamespace)).toBe(
      false,
    );
    expect(review('list', organizationWith('user').publicNamespace)).toBe(true);
  });
});
