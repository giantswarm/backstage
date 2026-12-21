import {
  type MusterApi,
  MusterInputNotAcceptedError,
  MusterInputRequiredError,
} from '@giantswarm/backstage-plugin-muster-react';

import {
  AgentManagerError,
  AgentManagerNotConnectedError,
  openedBefore,
  PartialProposalError,
} from '../lib/agentManager';
import { committedTo } from '../lib/__fixtures__/gitOpsCommit';
import { KeyNotSavedError } from '../lib/resourceResults';
import { AgentManagerClient } from './AgentManagerClient';
import { answeringInfo } from '../lib/__testUtils__/answeringInfo';

/** muster with agent-manager; `callTool` records every tool but `get_info`. */
function makeMusterApi(answer: () => Promise<unknown>) {
  const callTool = jest.fn(
    async (
      _name: string,
      _args: Record<string, unknown>,
      _inst?: string,
      _options?: unknown,
    ) => answer(),
  );
  const api = { callTool: answeringInfo(callTool) };
  return { api: api as unknown as MusterApi, callTool };
}

const REQUEST = {
  namespace: 'kagent',
  name: 'helper',
  message: 'Summarise the open incidents',
  requestId: 'req-1',
  sessionName: 'Summarise the open incidents',
};

describe('models for agents', () => {
  const tool = 'x_model-manager_list_models';
  const properties = { organization: {}, public: {} };

  it('uses the organization’s public namespace and the model-manager result', async () => {
    const namespace = 'public-agents-payments';
    const { api, callTool } = makeMusterApi(async () => ({
      namespace,
      models: [
        { name: 'gpt', namespace, accepted: true, keyState: 'unresolved' },
      ],
    }));
    const describeTool = jest.fn(async () => ({ inputSchema: { properties } }));
    Object.assign(api, { describeTool });
    const client = new AgentManagerClient(api, 'inst-1');
    const findPlace = jest.spyOn(client, 'findPlace').mockResolvedValue({
      place: { organization: 'payments', public: true },
    });

    await expect(client.listModelsForAgents(namespace)).resolves.toEqual({
      fromModelManager: true,
      modelConfigs: [
        expect.objectContaining({ name: 'gpt', resolvedRefs: false }),
      ],
    });
    expect(findPlace).toHaveBeenCalledWith(namespace);
    expect(describeTool).toHaveBeenCalledWith(tool, 'inst-1');
    expect(callTool.mock.calls).toEqual([
      [tool, { organization: 'payments', public: true }, 'inst-1'],
    ]);
  });

  it('reads from agent-manager when list_models still includes downloads', async () => {
    const { api, callTool } = makeMusterApi(async () => ({ modelConfigs: [] }));
    Object.assign(api, {
      describeTool: jest.fn(async () => ({
        inputSchema: { properties: { ...properties, backend: {} } },
      })),
    });
    const client = new AgentManagerClient(api, 'inst-1');

    await expect(client.listModelsForAgents('kagent')).resolves.toEqual({
      fromModelManager: false,
      modelConfigs: [],
    });
    expect(callTool.mock.calls).toEqual([
      ['x_agent-manager_list_model_configs', { namespace: 'kagent' }, 'inst-1'],
    ]);
  });

  it('does not retry a refused model-manager read through agent-manager', async () => {
    const { api, callTool } = makeMusterApi(async () => {
      throw new Error('forbidden: cannot list models');
    });
    Object.assign(api, {
      describeTool: jest.fn(async () => ({ inputSchema: { properties } })),
    });
    const client = new AgentManagerClient(api, 'inst-1');

    await expect(client.listModelsForAgents('kagent')).rejects.toThrow(
      'forbidden: cannot list models',
    );
    expect(callTool.mock.calls).toEqual([[tool, {}, 'inst-1']]);
  });

  it('rejects a response for a different namespace', async () => {
    const { api } = makeMusterApi(async () => ({
      namespace: 'agents-payments',
      models: [],
    }));
    Object.assign(api, {
      describeTool: jest.fn(async () => ({ inputSchema: { properties } })),
    });
    const client = new AgentManagerClient(api, 'inst-1');

    await expect(client.listModelsForAgents('kagent')).rejects.toThrow(
      'invalid model list for kagent',
    );
  });

  it('uses the legacy read for namespaces outside the installation and its organizations', async () => {
    const { api, callTool } = makeMusterApi(async () => ({ modelConfigs: [] }));
    Object.assign(api, {
      describeTool: jest.fn(async () => ({ inputSchema: { properties } })),
    });
    const client = new AgentManagerClient(api, 'inst-1');

    await expect(client.listModelsForAgents('team-a')).resolves.toEqual({
      fromModelManager: false,
      modelConfigs: [],
    });
    expect(callTool.mock.calls).toEqual([
      ['x_agent-manager_list_model_configs', { namespace: 'team-a' }, 'inst-1'],
    ]);
  });
});

describe('AgentManagerClient model endpoints', () => {
  it.each([
    'https://user:synthetic-value@models.example/v1',
    'https://models.example/v1?api_key=synthetic-value',
    'https://models.example/v1?%61pi_key=synthetic-value',
    'https://models.example/v1?api_key_synthetic-value',
    'https://models.example/v1?safe=value;api_key=synthetic-value',
    'https://models.example/v1#synthetic-value',
  ])(
    'rejects a credential-bearing endpoint before MCP transmission: %s',
    async endpoint => {
      const { api, callTool } = makeMusterApi(async () => ({ name: 'model' }));
      Object.assign(api, {
        describeTool: jest.fn(async () => ({
          inputSchema: {
            properties: Object.fromEntries(
              [
                'projectID',
                'location',
                'endpoint',
                'displayName',
                'noCredential',
              ].map(field => [field, {}]),
            ),
          },
        })),
      });
      const client = new AgentManagerClient(api, 'inst-1');
      const operation = client.setOrganizationModel({
        namespace: 'kagent',
        name: 'model',
        provider: 'OpenAI',
        model: 'test-model',
        requestId: 'model-endpoint-validation',
        endpoint,
      });
      await expect(operation).rejects.toThrow(/credential/i);
      await expect(operation).rejects.not.toThrow('synthetic-value');
      expect(callTool).not.toHaveBeenCalled();
    },
  );
});

describe('AgentManagerClient URL elicitation writes', () => {
  it('declares URL elicitation and waits for the page on a model write', async () => {
    const { api, callTool } = makeMusterApi(async () => ({
      kind: 'model',
      name: 'model',
    }));
    const client = new AgentManagerClient(api, 'inst-1');

    await client.setOrganizationModel({
      namespace: 'org-acme',
      organization: 'acme',
      name: 'model',
      provider: 'OpenAI',
      model: 'test-model',
      requestId: 'req-1',
    });

    expect(callTool).toHaveBeenCalledWith(
      'x_agent-manager_set_organization_model',
      expect.objectContaining({ organization: 'acme', name: 'model' }),
      'inst-1',
      {
        urlElicitation: true,
        waitForPage: true,
        pagePurpose: expect.any(Function),
      },
    );
  });

  it('declares URL elicitation and waits for the page on a key replacement', async () => {
    const { api, callTool } = makeMusterApi(async () => ({
      kind: 'credential',
      name: 'model-key',
    }));
    const client = new AgentManagerClient(api, 'inst-1');

    await client.replaceOrganizationCredential({
      namespace: 'org-acme',
      organization: 'acme',
      secret: 'model-key',
      key: 'apiKey',
      requestId: 'req-1',
    });

    expect(callTool).toHaveBeenCalledWith(
      'x_agent-manager_replace_organization_credential',
      {
        organization: 'acme',
        secret: 'model-key',
        key: 'apiKey',
        requestId: 'req-1',
      },
      'inst-1',
      {
        urlElicitation: true,
        waitForPage: true,
        pagePurpose: expect.any(Function),
      },
    );
  });

  it('sends the original origins and asks for URL elicitation on a GitOps egress edit', async () => {
    const commit = { pullRequest: 'https://github.com/example/proof/pull/42' };
    const { api, callTool } = makeMusterApi(async () => ({
      kind: 'egressPolicy',
      commit,
    }));
    const client = new AgentManagerClient(api, 'inst-1');
    const retained = { origin: 'tls://db.example.com:5432' };
    const request = {
      organization: 'acme',
      public: true,
      name: 'outbound',
      mode: 'commit' as const,
      requestId: 'req-1',
      destinations: [retained, { origin: 'https://new.example.com' }],
      expectedDestinations: [retained, { origin: 'https://old.example.com' }],
    };

    await expect(
      client.setOrganizationEgressPolicy(request),
    ).resolves.toMatchObject({ commit });
    expect(callTool).toHaveBeenCalledWith(
      'x_agent-manager_set_organization_egress_policy',
      request,
      'inst-1',
      {
        urlElicitation: true,
        waitForPage: true,
        pagePurpose: expect.any(Function),
      },
    );
  });

  it.each([
    ['cancelled', new MusterInputNotAcceptedError('cancel')],
    [
      'cancelled in the credential window',
      new Error(
        'conflict: entering credential model-key was cancelled; nothing was written. Call again with another requestId to start over',
      ),
    ],
    [
      'still waited for',
      new MusterInputRequiredError('Enter the key', [], 's'),
    ],
  ])(
    'ends a write whose key page the person %s in KeyNotSavedError',
    async (outcome, error) => {
      const { api } = makeMusterApi(async () => {
        throw error;
      });
      const client = new AgentManagerClient(api, 'inst-1');

      await expect(
        client.replaceOrganizationCredential({
          namespace: 'org-acme',
          organization: 'acme',
          secret: 'model-key',
          key: 'apiKey',
          requestId: 'req-1',
        }),
      ).rejects.toMatchObject({
        name: KeyNotSavedError.name,
        message:
          outcome === 'still waited for'
            ? 'The key was not saved, so nothing was written.'
            : 'Credential request cancelled. No changes were made.',
      });
    },
  );

  it('declares nothing on other tools', async () => {
    const { api, callTool } = makeMusterApi(async () => ({ deleted: true }));
    const client = new AgentManagerClient(api, 'inst-1');

    await client.deleteModel('org-acme', 'model', { organization: 'acme' });

    expect(callTool.mock.calls[0]).toHaveLength(3);
  });
});

describe('AgentManagerClient.startSession', () => {
  it('calls start_session through muster on the installation, as the person', async () => {
    const { api, callTool } = makeMusterApi(async () => ({
      session: { id: 'sess-1', contextId: 'sess-1' },
      turn: { task: { status: { state: 'TASK_STATE_SUBMITTED' } } },
    }));
    const client = new AgentManagerClient(api, 'inst-1');

    const result = await client.startSession(REQUEST);

    expect(callTool).toHaveBeenCalledWith(
      'x_agent-manager_start_session',
      {
        namespace: 'kagent',
        name: 'helper',
        message: 'Summarise the open incidents',
        requestId: 'req-1',
        sessionName: 'Summarise the open incidents',
        noWorkspace: true,
      },
      'inst-1',
    );
    expect(result.sessionId).toBe('sess-1');
  });

  it('creates only, without a message, when none is given', async () => {
    const { api, callTool } = makeMusterApi(async () => ({
      session: { id: 'sess-1' },
    }));
    await new AgentManagerClient(api, 'inst-1').startSession({
      ...REQUEST,
      message: undefined,
    });
    expect(callTool.mock.calls[0][1]).not.toHaveProperty('message');
  });

  it('says noWorkspace when there is no grant: the plain session, never the agent default', async () => {
    const { api, callTool } = makeMusterApi(async () => ({
      session: { id: 'sess-1' },
    }));
    await new AgentManagerClient(api, 'inst-1').startSession({
      ...REQUEST,
      sessionName: '',
    });
    const args = callTool.mock.calls[0][1];
    expect(args).not.toHaveProperty('workspaceGrant');
    expect(args).toHaveProperty('noWorkspace', true);
    expect(args).not.toHaveProperty('sessionName');
  });

  it('passes a workspace grant through', async () => {
    const { api, callTool } = makeMusterApi(async () => ({
      session: { id: 'sess-1' },
      workspace: 'team-a',
    }));
    const result = await new AgentManagerClient(api, 'inst-1').startSession({
      ...REQUEST,
      workspaceGrant: 'grant-token',
    });
    expect(callTool.mock.calls[0][1]).toMatchObject({
      workspaceGrant: 'grant-token',
    });
    expect(callTool.mock.calls[0][1]).not.toHaveProperty('noWorkspace');
    expect(result.workspace).toBe('team-a');
  });

  it('classifies a refusal as the other tools do', async () => {
    const { api } = makeMusterApi(async () => {
      throw new Error('conflict: agent kagent/helper has no ready revision');
    });
    const error = await new AgentManagerClient(api, 'inst-1')
      .startSession(REQUEST)
      .catch(e => e);
    expect(error).toBeInstanceOf(AgentManagerError);
    expect(error.code).toBe('conflict');
  });

  it('fails on an answer without a session id rather than navigating nowhere', async () => {
    const { api } = makeMusterApi(async () => ({ session: {} }));
    await expect(
      new AgentManagerClient(api, 'inst-1').startSession(REQUEST),
    ).rejects.toThrow(/without a session id/);
  });
});

describe('AgentManagerClient.getOrganization', () => {
  it('separates the organization from erases, which agent-manager answers side by side', async () => {
    const { api, callTool } = makeMusterApi(async () => ({
      name: 'payments',
      harnesses: ['kagent'],
      workerReplicas: 1,
      erases: { namespace: 'agents-payments', kept: 'tombstones' },
    }));

    const details = await new AgentManagerClient(api, 'inst-1').getOrganization(
      'payments',
    );

    expect(callTool).toHaveBeenCalledWith(
      'x_agent-manager_get_organization',
      { name: 'payments' },
      'inst-1',
    );
    expect(details.organization).toEqual({
      name: 'payments',
      harnesses: ['kagent'],
      workerReplicas: 1,
    });
    expect(details.erases).toMatchObject({
      namespace: 'agents-payments',
      kept: 'tombstones',
    });
  });
});

describe('AgentManagerClient.deleteOrganization', () => {
  it('sends the typed name only when given, and mode commit only when asked', async () => {
    const { api, callTool } = makeMusterApi(async () => ({ deleted: false }));
    const client = new AgentManagerClient(api, 'inst-1');

    await client.deleteOrganization({
      name: 'payments',
      mode: 'commit',
    });
    await client.deleteOrganization({
      name: 'payments',
      confirm: 'payments',
    });

    expect(callTool.mock.calls.map(([, args]) => args)).toEqual([
      { name: 'payments', mode: 'commit' },
      { name: 'payments', confirm: 'payments' },
    ]);
  });
});

describe('AgentManagerClient.createOrganization', () => {
  it('sends the admins and the display name only when there are some', async () => {
    const { api, callTool } = makeMusterApi(async () => ({ created: true }));
    const client = new AgentManagerClient(api, 'inst-1');

    await client.createOrganization({
      name: 'payments',
      displayName: 'Payments',
      adminGroups: ['payments-admins'],
      adminUsers: ['jane@example.com'],
    });
    await client.createOrganization({
      name: 'billing',
      displayName: '',
      adminGroups: [],
      adminUsers: [],
    });

    expect(callTool.mock.calls.map(([name, args]) => [name, args])).toEqual([
      [
        'x_agent-manager_create_organization',
        {
          name: 'payments',
          displayName: 'Payments',
          adminGroups: ['payments-admins'],
          adminUsers: ['jane@example.com'],
        },
      ],
      ['x_agent-manager_create_organization', { name: 'billing' }],
    ]);
  });
});

describe('AgentManagerClient.updateOrganizationAdmins', () => {
  it('sends an empty kind, which removes it, and leaves out a kind not given', async () => {
    const { api, callTool } = makeMusterApi(async () => ({}));
    const client = new AgentManagerClient(api, 'inst-1');

    await client.updateOrganizationAdmins({
      name: 'payments',
      adminGroups: [],
      adminUsers: ['jane@example.com'],
    });
    await client.updateOrganizationAdmins({
      name: 'payments',
      adminGroups: ['payments-admins'],
      mode: 'commit',
    });

    expect(callTool.mock.calls.map(([name, args]) => [name, args])).toEqual([
      [
        'x_agent-manager_update_organization',
        { name: 'payments', adminGroups: [], adminUsers: ['jane@example.com'] },
      ],
      [
        'x_agent-manager_update_organization',
        { name: 'payments', adminGroups: ['payments-admins'], mode: 'commit' },
      ],
    ]);
  });
});

const SPEC = {
  namespace: 'agents-payments',
  name: 'helper',
  displayName: 'Helper',
  modelConfig: 'default',
  toolset: ['preset:read-only'],
};
const UPDATE = { namespace: 'agents-payments', name: 'helper', tags: [] };

// The public namespaces carry names the portal cannot read an organization
// from: agent-manager's answers name it.
const PAYMENTS_PUBLIC = 'share-91c';
const LUMEN_PUBLIC = 'share-3fa';

describe('AgentManagerClient addresses an organization by its name', () => {
  /**
   * agent-manager with one organization of the person, payments, in
   * agents-payments with its public namespace, and the public namespace of
   * lumen, which the person is no member of.
   */
  function withPayments(
    platformNamespace?: string,
    publicListing: () => unknown = () => ({
      public: true,
      agents: [],
      publicNamespaces: [{ namespace: LUMEN_PUBLIC, organization: 'lumen' }],
    }),
  ) {
    const callTool = jest.fn(
      async (name: string, _args: Record<string, unknown>, _inst?: string) => {
        switch (name) {
          case 'x_agent-manager_get_info':
            return {
              capabilities: { organizations: true },
              ...(platformNamespace && {
                namespaces: { default: platformNamespace, managed: [] },
              }),
            };
          case 'x_agent-manager_list_organizations':
            return {
              organizations: [
                {
                  name: 'payments',
                  namespace: 'agents-payments',
                  publicNamespace: PAYMENTS_PUBLIC,
                  permissions: { manage: true, member: true },
                },
              ],
            };
          case 'x_agent-manager_list_agents':
            return publicListing();
          case 'x_agent-manager_start_session':
            return { session: { id: 'sess-1' } };
          default:
            return {};
        }
      },
    );
    const client = new AgentManagerClient(
      { callTool } as unknown as MusterApi,
      'inst-1',
    );
    const argsOf = (tool: string) =>
      callTool.mock.calls
        .filter(([name]) => name === `x_agent-manager_${tool}`)
        .map(([, args]) => args);
    return { client, argsOf, callTool };
  }

  it.each([
    [
      'an organization namespace',
      'agents-payments',
      { organization: 'payments' },
    ],
    ['the platform namespace', 'kagent', { namespace: 'kagent' }],
    ['a namespace of no organization', 'team-x', { namespace: 'team-x' }],
    [
      "the person's organization's public namespace",
      PAYMENTS_PUBLIC,
      { organization: 'payments', public: true },
    ],
    [
      "another organization's public namespace",
      LUMEN_PUBLIC,
      { organization: 'lumen', public: true },
    ],
  ])('an agent tool in %s', async (_case, namespace, place) => {
    const { client, argsOf } = withPayments();
    await client.getAgent(namespace, 'helper');
    await client.startSession({ ...REQUEST, namespace });
    expect(argsOf('get_agent')).toEqual([{ ...place, name: 'helper' }]);
    expect(argsOf('start_session')[0]).toMatchObject(place);
    expect(argsOf('start_session')[0]).not.toHaveProperty(
      'organization' in place ? 'namespace' : 'organization',
    );
  });

  it.each<[string, string, (client: AgentManagerClient) => Promise<unknown>]>([
    ['create_agent', 'create_agent', client => client.createAgent(SPEC)],
    [
      'create_agent in mode commit',
      'create_agent',
      client => client.commitAgent(SPEC),
    ],
    ['validate_agent', 'validate_agent', client => client.validateAgent(SPEC)],
    [
      'validate_agent of an update',
      'validate_agent',
      client => client.validateUpdate(UPDATE, 'commit'),
    ],
    ['update_agent', 'update_agent', client => client.updateAgent(UPDATE)],
    [
      'update_agent in mode commit',
      'update_agent',
      client => client.commitUpdateAgent(UPDATE),
    ],
    [
      'the dry run of update_agent in mode commit',
      'update_agent',
      client => client.dryRunCommitUpdateAgent(UPDATE),
    ],
    [
      'delete_agent',
      'delete_agent',
      client => client.deleteAgent('agents-payments', 'helper'),
    ],
    [
      'delete_agent in mode commit',
      'delete_agent',
      client => client.commitDeleteAgent('agents-payments', 'helper'),
    ],
    [
      'get_agent_status',
      'get_agent_status',
      client => client.getAgentStatus('agents-payments', 'helper'),
    ],
    [
      'list_model_configs',
      'list_model_configs',
      client => client.listModelConfigs('agents-payments'),
    ],
    [
      'list_egress_policies',
      'list_egress_policies',
      client => client.listEgressPolicies('agents-payments'),
    ],
  ])(
    '%s names the organization, never its namespace',
    async (_case, tool, call) => {
      const { client, argsOf } = withPayments();
      await call(client);
      const [args] = argsOf(tool);
      expect(args).toMatchObject({ organization: 'payments' });
      expect(args).not.toHaveProperty('namespace');
    },
  );

  it.each<[string, string, (client: AgentManagerClient) => Promise<unknown>]>([
    [
      'get_agent',
      'get_agent',
      client => client.getAgent(LUMEN_PUBLIC, 'helper'),
    ],
    [
      'update_agent',
      'update_agent',
      client => client.updateAgent({ ...UPDATE, namespace: LUMEN_PUBLIC }),
    ],
    [
      'delete_agent',
      'delete_agent',
      client => client.deleteAgent(LUMEN_PUBLIC, 'helper'),
    ],
    [
      'start_session',
      'start_session',
      client => client.startSession({ ...REQUEST, namespace: LUMEN_PUBLIC }),
    ],
  ])(
    '%s in a public namespace names its organization and public, never the namespace',
    async (_case, tool, call) => {
      const { client, argsOf } = withPayments();
      await call(client);
      const [args] = argsOf(tool);
      expect(args).toMatchObject({ organization: 'lumen', public: true });
      expect(args).not.toHaveProperty('namespace');
    },
  );

  it('names the owner of a public namespace, and whether the person is a member', async () => {
    const { client } = withPayments();
    await expect(client.findPlace(PAYMENTS_PUBLIC)).resolves.toEqual({
      place: { organization: 'payments', public: true },
      owner: { organization: 'payments', member: true },
    });
    await expect(client.findPlace(LUMEN_PUBLIC)).resolves.toEqual({
      place: { organization: 'lumen', public: true },
      owner: { organization: 'lumen', member: false },
    });
    await expect(client.findPlace('agents-payments')).resolves.toEqual({
      place: { organization: 'payments' },
    });
  });

  it.each<[string, () => unknown]>([
    [
      'it fails',
      () => {
        throw new Error('backend_error: the API server did not answer');
      },
    ],
    [
      'agent-manager is older than public namespaces',
      () => ({ agents: [{ name: 'helper', namespace: 'kagent' }] }),
    ],
    [
      'agent-manager refuses the listing',
      () => {
        throw new Error(
          'unsupported: this installation serves no organizations',
        );
      },
    ],
  ])(
    'sends a namespace as it is where the public listing names none, because %s',
    async (_case, publicListing) => {
      // agent-manager then refuses a public namespace with its organization:
      // the portal never guesses one from the name.
      const { client, argsOf } = withPayments(undefined, publicListing);
      await client.getAgent(LUMEN_PUBLIC, 'helper');
      expect(argsOf('get_agent')).toEqual([
        { namespace: LUMEN_PUBLIC, name: 'helper' },
      ]);
    },
  );

  // The platform's namespace is the one get_info names: `kagent` before the
  // change-over, `public-agents` after it. An agent there is addressed by its
  // namespace without a read of the organizations; the other one is a
  // namespace like any other.
  it.each([
    ['kagent', 'public-agents'],
    ['public-agents', 'kagent'],
  ])(
    'an agent tool in %s, the platform namespace, reads no organizations; in %s it does',
    async (platform, other) => {
      const { client, argsOf } = withPayments(platform);
      await client.getAgent(platform, 'helper');
      expect(argsOf('list_organizations')).toEqual([]);
      await client.getAgent(other, 'helper');
      expect(argsOf('list_organizations')).toHaveLength(1);
      expect(argsOf('get_agent')).toEqual([
        { namespace: platform, name: 'helper' },
        { namespace: other, name: 'helper' },
      ]);
    },
  );

  it('fails an agent tool with the reason the organizations could not be read', async () => {
    const callTool = jest.fn(async (name: string) => {
      if (name === 'x_agent-manager_get_info') {
        throw new Error('backend_error: the API server did not answer in time');
      }
      return {};
    });
    const client = new AgentManagerClient(
      { callTool } as unknown as MusterApi,
      'inst-1',
    );
    await expect(client.getAgent('agents-payments', 'helper')).rejects.toThrow(
      'the API server did not answer in time',
    );
    expect(callTool).not.toHaveBeenCalledWith(
      'x_agent-manager_get_agent',
      expect.anything(),
      expect.anything(),
    );
  });

  it('a model tool names the organization, or none for the installation, and refuses any other namespace', async () => {
    const { client, argsOf } = withPayments('kagent');
    await client.deleteModel('agents-payments', 'claude', { dryRun: true });
    await client.deleteModel('kagent', 'claude', { dryRun: true });
    await expect(client.deleteModel('team-x', 'claude')).rejects.toThrow(
      /team-x is neither/,
    );
    expect(argsOf('delete_organization_object')).toEqual([
      { organization: 'payments', name: 'claude', kind: 'model', dryRun: true },
      { name: 'claude', kind: 'model', dryRun: true },
    ]);
  });

  it("takes the installation's models in the platform namespace get_info names, and refuses kagent there", async () => {
    const { client, argsOf } = withPayments('platform-ai');
    await client.deleteModel('platform-ai', 'sonnet', { dryRun: true });
    // Without an organization agent-manager would delete platform-ai/sonnet.
    await expect(
      client.deleteModel('kagent', 'sonnet', { dryRun: true }),
    ).rejects.toThrow(/kagent is neither/);
    expect(argsOf('delete_organization_object')).toEqual([
      { name: 'sonnet', kind: 'model', dryRun: true },
    ]);
  });

  it('reads the platform namespace afresh for a model write, not from a cached get_info', async () => {
    const { argsOf, callTool } = withPayments('platform-next');
    // The cache still holds the configuration of a minute ago.
    const client = new AgentManagerClient(
      { callTool } as unknown as MusterApi,
      'inst-1',
      {
        info: async () => ({
          capabilities: { organizations: true },
          namespaces: { default: 'platform-ai' },
        }),
        listing: async () => ({ organizations: [] }),
      },
    );
    await expect(client.deleteModel('platform-ai', 'sonnet')).rejects.toThrow(
      /platform-ai is neither/,
    );
    expect(argsOf('delete_organization_object')).toEqual([]);
  });

  it('the member and connector tools take the organization only', async () => {
    const { client, argsOf } = withPayments();
    await client.listOrganizationMembers('payments');
    await client.addOrganizationMember({
      organization: 'payments',
      group: 'reviewers',
      role: 'user',
    });
    await client.listOrganizationConnectors('payments');
    expect(argsOf('list_organization_members')).toEqual([
      { organization: 'payments' },
    ]);
    expect(argsOf('add_organization_member')).toEqual([
      { organization: 'payments', group: 'reviewers', role: 'user' },
    ]);
    expect(argsOf('list_organization_connectors')).toEqual([
      { organization: 'payments' },
    ]);
  });

  it("creates in the person's organization's public namespace while it is still empty, live and by pull request", async () => {
    // The public listing names no empty public namespace: list_organizations'
    // publicNamespace does.
    const { client, argsOf } = withPayments();
    await client.createAgent({ ...SPEC, namespace: PAYMENTS_PUBLIC });
    await client.commitAgent({ ...SPEC, namespace: PAYMENTS_PUBLIC });
    const [live, committed] = argsOf('create_agent');
    expect(live).toMatchObject({ organization: 'payments', public: true });
    expect(committed).toMatchObject({
      organization: 'payments',
      public: true,
      mode: 'commit',
    });
    expect(live).not.toHaveProperty('namespace');
    expect(committed).not.toHaveProperty('namespace');
  });

  it("writes the public namespace's model and key with public, said by the caller or found in list_organizations", async () => {
    const { client, argsOf } = withPayments('kagent');
    await client.setOrganizationModel({
      namespace: PAYMENTS_PUBLIC,
      organization: 'payments',
      public: true,
      name: 'sonnet',
      requestId: 'r-1',
    });
    await client.replaceOrganizationCredential({
      namespace: PAYMENTS_PUBLIC,
      organization: 'payments',
      public: true,
      secret: 'sonnet-model-key',
      key: 'ANTHROPIC_API_KEY',
      requestId: 'r-2',
    });
    // The model's own page knows the namespace alone.
    await client.deleteModel(PAYMENTS_PUBLIC, 'sonnet', { dryRun: true });
    expect(argsOf('set_organization_model')).toEqual([
      {
        organization: 'payments',
        public: true,
        name: 'sonnet',
        requestId: 'r-1',
      },
    ]);
    expect(argsOf('replace_organization_credential')).toEqual([
      {
        organization: 'payments',
        public: true,
        secret: 'sonnet-model-key',
        key: 'ANTHROPIC_API_KEY',
        requestId: 'r-2',
      },
    ]);
    expect(argsOf('delete_organization_object')).toEqual([
      {
        organization: 'payments',
        public: true,
        name: 'sonnet',
        kind: 'model',
        dryRun: true,
      },
    ]);
  });

  it('lists either namespace of an organization by its name, and moves an agent with to alone', async () => {
    const { client, argsOf } = withPayments();
    await client.listOrganizationAgents('payments', false);
    await client.listOrganizationAgents('payments', true);
    await client.moveAgent({
      organization: 'payments',
      name: 'helper',
      to: 'public',
      dryRun: true,
    });
    await client.moveAgent({
      organization: 'payments',
      name: 'helper',
      to: 'private',
      mode: 'commit',
    });
    expect(argsOf('list_agents')).toEqual([
      { organization: 'payments' },
      { organization: 'payments', public: true },
    ]);
    expect(argsOf('move_agent')).toEqual([
      { organization: 'payments', name: 'helper', to: 'public', dryRun: true },
      {
        organization: 'payments',
        name: 'helper',
        to: 'private',
        mode: 'commit',
      },
    ]);
  });
});

describe('AgentManagerClient split updates (tool approval)', () => {
  function splitting(
    describe: jest.Mock,
    answers: Record<string, (args: Record<string, unknown>) => unknown> = {},
  ) {
    const callTool = jest.fn(
      async (name: string, args: Record<string, unknown>) => {
        const tool = name.replace('x_agent-manager_', '');
        if (answers[tool]) {
          return answers[tool](args);
        }
        return {
          agent: { name: 'helper', namespace: 'kagent', generation: 8 },
          before: {},
          after: {},
          changed: [tool],
          manifests: { ociRepository: '', helmRelease: '', values: {} },
        };
      },
    );
    const api = {
      callTool: answeringInfo(callTool),
      describeTool: describe,
    } as unknown as MusterApi;
    return { client: new AgentManagerClient(api, 'inst-1'), callTool };
  }

  it('reads a tool muster does not know as an older agent-manager', async () => {
    const { client } = splitting(
      jest.fn(async () => {
        throw new Error('Tool not found: x_agent-manager_update_agent_access');
      }),
    );
    await expect(client.takesSplitUpdates()).resolves.toBe(false);
  });

  it('never remembers a transient failure as an older agent-manager', async () => {
    const describe = jest
      .fn()
      .mockRejectedValueOnce(new Error('muster answered 503'))
      .mockResolvedValue({ name: 'x_agent-manager_update_agent_access' });
    const { client } = splitting(describe);
    await expect(client.takesSplitUpdates()).rejects.toThrow('503');
    await expect(client.takesSplitUpdates()).resolves.toBe(true);
  });

  it('writes what the agent is, then what it reaches, each with the generation the write before left', async () => {
    const { client, callTool } = splitting(jest.fn(async () => ({})));
    await client.updateAgent({
      namespace: 'kagent',
      name: 'helper',
      description: 'New.',
      skills: [],
      expectedGeneration: 7,
    });
    expect(callTool.mock.calls.map(([name, args]) => [name, args])).toEqual([
      [
        'x_agent-manager_update_agent',
        {
          namespace: 'kagent',
          name: 'helper',
          description: 'New.',
          expectedGeneration: 7,
        },
      ],
      [
        'x_agent-manager_update_agent_access',
        {
          namespace: 'kagent',
          name: 'helper',
          skills: [],
          expectedGeneration: 8,
        },
      ],
    ]);
  });

  it('chains the etag the write before left, never a generation', async () => {
    const written = (args: Record<string, unknown>) => ({
      agent: {
        name: 'helper',
        namespace: 'kagent',
        generation: 8,
        etag: 'W/"8"',
      },
      before: {},
      after: {},
      changed: [String(args.description ?? 'skills')],
      manifests: { ociRepository: '', helmRelease: '', values: {} },
    });
    const { client, callTool } = splitting(
      jest.fn(async () => ({})),
      {
        update_agent: written,
      },
    );
    await client.updateAgent({
      namespace: 'kagent',
      name: 'helper',
      description: 'New.',
      skills: [],
      etag: 'W/"7"',
    });
    expect(callTool.mock.calls.map(([, args]) => args)).toEqual([
      {
        namespace: 'kagent',
        name: 'helper',
        description: 'New.',
        etag: 'W/"7"',
      },
      { namespace: 'kagent', name: 'helper', skills: [], etag: 'W/"8"' },
    ]);
  });

  describe('the access write after the description write', () => {
    /** Runs a split save; `update_agent` answers `version` on its agent. */
    async function save(
      read: { etag?: string },
      version: { etag?: string; generation?: number },
    ) {
      const { client, callTool } = splitting(
        jest.fn(async () => ({})),
        {
          update_agent: () => ({
            agent: { name: 'helper', namespace: 'kagent', ...version },
            before: {},
            after: {},
            changed: ['agent.description'],
            manifests: { ociRepository: '', helmRelease: '', values: {} },
          }),
        },
      );
      const write = client.updateAgent({
        namespace: 'kagent',
        name: 'helper',
        description: 'New.',
        skills: [],
        ...read,
      });
      return { write, callTool };
    }
    const accessArgs = (callTool: jest.Mock) =>
      callTool.mock.calls
        .filter(([name]) => name === 'x_agent-manager_update_agent_access')
        .map(([, args]) => args);

    it.each([
      [{}, { etag: 'W/"8"', generation: 8 }, { etag: 'W/"8"' }],
      [{}, { generation: 8 }, { expectedGeneration: 8 }],
      [{ etag: 'W/"7"' }, { generation: 8 }, { expectedGeneration: 8 }],
    ])('read %j, written %j: carries %j', async (read, version, carried) => {
      const { write, callTool } = await save(read, version);
      await write;
      expect(accessArgs(callTool)).toEqual([
        { namespace: 'kagent', name: 'helper', skills: [], ...carried },
      ]);
    });

    it('is refused when the save was conditioned and the write before named no version', async () => {
      const { write, callTool } = await save({ etag: 'W/"7"' }, {});
      await expect(write).rejects.toMatchObject({ code: 'conflict' });
      await expect(write).rejects.toThrow(/^Saved: .*may have changed since/);
      expect(accessArgs(callTool)).toEqual([]);
    });

    it('goes out as before when neither the read nor the write named a version', async () => {
      const { write, callTool } = await save({}, {});
      await write;
      expect(accessArgs(callTool)).toEqual([
        { namespace: 'kagent', name: 'helper', skills: [] },
      ]);
    });
  });

  it.each([{ etag: 'W/"7"' }, { expectedGeneration: 7 }])(
    'proposes each pull request with the precondition it read: %j',
    async precondition => {
      const { client, callTool } = splitting(jest.fn(async () => ({})));
      await client.commitUpdateAgent({
        namespace: 'kagent',
        name: 'helper',
        description: 'New.',
        skills: [],
        ...precondition,
      });
      expect(callTool.mock.calls.map(([, args]) => args)).toEqual([
        {
          namespace: 'kagent',
          name: 'helper',
          description: 'New.',
          ...precondition,
          mode: 'commit',
        },
        {
          namespace: 'kagent',
          name: 'helper',
          skills: [],
          ...precondition,
          mode: 'commit',
        },
      ]);
    },
  );

  it('says what was saved when the second write is refused', async () => {
    const { client } = splitting(
      jest.fn(async () => ({})),
      {
        update_agent_access: () => {
          throw new Error('invalid_request: skills: not pinned');
        },
      },
    );
    const write = client.updateAgent({
      namespace: 'kagent',
      name: 'helper',
      description: 'New.',
      skills: [],
    });
    await expect(write).rejects.toBeInstanceOf(AgentManagerError);
    await expect(write).rejects.toThrow(
      /Saved: the agent's name, description, instructions and model\. Not saved \(update_agent_access refused it\).*skills: not pinned/,
    );
  });

  it('hands back the pull request it opened when the second proposal finds agent-manager not connected', async () => {
    const { client } = splitting(
      jest.fn(async () => ({})),
      {
        update_agent: () => ({
          ...committedTo('https://github.com/acme/agents/pull/41'),
          agent: { name: 'helper', namespace: 'kagent', generation: 7 },
        }),
        update_agent_access: () => {
          throw new Error(
            'failed to connect to server agent-manager: user not authenticated to server agent-manager',
          );
        },
      },
    );
    const write = client.commitUpdateAgent({
      namespace: 'kagent',
      name: 'helper',
      description: 'New.',
      skills: [],
      etag: 'W/"7"',
    });
    const error = await write.catch(e => e);
    // Still what it is, so the page offers the sign-in…
    expect(error).toBeInstanceOf(AgentManagerNotConnectedError);
    // …with the pull request already open.
    expect(openedBefore(error)).toEqual([
      expect.objectContaining({
        commit: expect.objectContaining({
          pullRequest: 'https://github.com/acme/agents/pull/41',
        }),
      }),
    ]);
  });

  it('hands back the pull request it opened when the second proposal is refused', async () => {
    const { client } = splitting(
      jest.fn(async () => ({})),
      {
        update_agent: () => ({
          agent: { name: 'helper', namespace: 'kagent', generation: 7 },
          before: {},
          after: {},
          changed: ['agent.description'],
          manifests: { ociRepository: '', helmRelease: '', values: {} },
          mode: 'commit',
          commit: {
            repository: 'acme/agents',
            base: 'main',
            branch: 'agent-manager/helper',
            pullRequest: 'https://github.com/acme/agents/pull/41',
            number: 41,
          },
        }),
        update_agent_access: () => {
          throw new Error(
            'conflict: Operation cannot be fulfilled: the object has been modified',
          );
        },
      },
    );
    const write = client.commitUpdateAgent({
      namespace: 'kagent',
      name: 'helper',
      description: 'New.',
      skills: [],
      etag: 'W/"7"',
    });
    await expect(write).rejects.toBeInstanceOf(PartialProposalError);
    await expect(write).rejects.toMatchObject({
      code: 'conflict',
      opened: [
        {
          commit: {
            pullRequest: 'https://github.com/acme/agents/pull/41',
          },
        },
      ],
    });
    await expect(write).rejects.toThrow(
      /^Proposed: one pull request with part of the change.*nothing changed live\. Not proposed \(update_agent_access refused it\): the rest of the change\. This agent changed since you opened it: someone changed it since it was read\.$/,
    );
  });
});
