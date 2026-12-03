import {
  createFixtureDataSet,
  type FixtureOrganization,
  type OrganizationRole,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';

import { contentNotKustomized } from '../../../lib/publicNamespaces';
import { preparedCredentialOperation } from '../../../lib/credentialOperations';
import { musterApiOf } from '../../../lib/__testUtils__/musterApiOf';
import { AgentManagerClient } from '../../AgentManagerClient';
import { AgentManagerCredentialsFixtureApi } from '../AgentManagerCredentialsFixtureApi';
import {
  AgentManagerFixtureState,
  OWN_PUBLIC_AGENT,
  ORGANIZATION_PULL_REQUEST_INSTALLATION,
  UNUSED_VERTEX_MODEL,
} from '../agentManagerFixtureState';
import { agentManagerFixtureServer } from './agentManager';

const NOW = Date.parse('2026-11-14T12:00:00Z');

/**
 * The fixture agent-manager on `installation`, with the person's
 * organizations by role and each one's two namespaces as `list_organizations`
 * names them.
 */
async function setup(installation = 'meadow') {
  const data = createFixtureDataSet({ now: NOW });
  const state = new AgentManagerFixtureState(data, () => NOW);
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
    const { client, credentials, organizationWith, installation } =
      await setup();
    // Missing from git: still its admins'; its public namespace is empty,
    // so only list_organizations names it.
    const empty = organizationWith('admin', 'orphaned');
    expect(
      (await client.listPublicAgents()).publicNamespaces.map(
        entry => entry.namespace,
      ),
    ).not.toContain(empty.publicNamespace);
    const operation = preparedCredentialOperation(
      await client.setOrganizationModel({
        namespace: empty.publicNamespace,
        organization: empty.name,
        public: true,
        name: 'default',
        provider: 'OpenAI',
        model: 'gpt-5',
        requestId: 'request-model',
      }),
    )!;
    const read = await credentials.getOperation(installation, operation);
    const [pair] = read.operation.result!.credentials!;
    await credentials.saveOperation(installation, operation, read.etag, [
      { secret: pair.secret, key: pair.key, value: 'a value' },
    ]);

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

  it('refuses a move into a namespace that holds the name or lacks the model, and one by a person who is no admin, writing nothing', async () => {
    const { client, organizationWith, names } = await setup();
    const admin = organizationWith('admin');
    await client.createAgent(spec(admin.namespace, OWN_PUBLIC_AGENT));
    await client.createAgent(
      spec(admin.namespace, 'vertex-helper', {
        modelConfig: UNUSED_VERTEX_MODEL,
      }),
    );
    const before = [
      await names(admin.name, false),
      await names(admin.name, true),
    ];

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
    await expect(
      client.moveAgent({
        organization: admin.name,
        name: 'vertex-helper',
        to: 'public',
      }),
    ).rejects.toMatchObject({
      code: 'conflict',
      message: expect.stringContaining(`must hold what they name`),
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
    expect([
      await names(admin.name, false),
      await names(admin.name, true),
    ]).toEqual(before);
  });

  it('refuses a public write in mode commit where the content path has no kustomization file, and opens a pull request where it has one', async () => {
    const { client, credentials, organizationWith, installation, state } =
      await setup(ORGANIZATION_PULL_REQUEST_INSTALLATION);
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
    const operation = preparedCredentialOperation(
      await client.setOrganizationModel({
        namespace: fromGit.publicNamespace,
        organization: fromGit.name,
        public: true,
        name: 'default',
        provider: 'OpenAI',
        model: 'gpt-5',
        requestId: 'request-model',
      }),
    )!;
    const read = await credentials.getOperation(installation, operation);
    const [pair] = read.operation.result!.credentials!;
    await credentials.saveOperation(installation, operation, read.etag, [
      { secret: pair.secret, key: pair.key, value: 'a value' },
    ]);
    await expect(
      client.commitAgent(spec(fromGit.publicNamespace, 'committed-helper')),
    ).resolves.toMatchObject({
      commit: { pullRequest: expect.stringContaining('/pull/') },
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
