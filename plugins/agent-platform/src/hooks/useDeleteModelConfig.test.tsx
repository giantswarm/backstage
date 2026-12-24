import { PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { analyticsApiRef } from '@backstage/core-plugin-api';
import { mockApis, TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ModelConfig,
  ModelConfigInterface,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { AgentManagerError } from '../lib/agentManager';
import { ModelManagerNotConnectedError } from '../lib/modelManagerBackends';
import type { OrganizationListing } from '../lib/organizations';
import {
  AgentManagerUnavailableError,
  useDeleteModelConfig,
} from './useDeleteModelConfig';

// The reads and writes are mocked; the provenance/ownership helpers and the
// resource classes are the real ones, so the label reading and GVK resolution
// under test are the real thing.
const mockDeleteResource = jest.fn();
const mockDeleteModel = jest.fn();
let mockWithoutClient = false;
jest.mock('./useAgentManager', () => ({
  ...jest.requireActual('./useAgentManager'),
  useAgentManagerClient: () =>
    mockWithoutClient ? undefined : { deleteModel: mockDeleteModel },
}));
// agent-manager's get_info and list_organizations, which decide the mode of
// an organization's delete; the installation's namespace reads neither.
const mockCallTool = jest.fn();
const mockDescribeTool = jest.fn();
jest.mock('@giantswarm/backstage-plugin-muster-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-muster-react'),
  useMusterPluginApi: () => ({
    callTool: mockCallTool,
    describeTool: mockDescribeTool,
  }),
}));
let mockPlatform: string | undefined = 'kagent';
let mockPlatformLoading = false;
// The person's organizations on gazelle (`list_organizations`), where a case
// names them.
let mockListing: OrganizationListing | undefined;
const ORGANIZATION_NAMESPACE = 'agents-payments-x7k2q';
jest.mock('../components/OrganizationDirectoryProvider', () => ({
  ...jest.requireActual('../components/OrganizationDirectoryProvider'),
  useOrganizationDirectory: () => ({
    directory: new Map([
      [
        'agents-payments-x7k2q',
        {
          namespace: 'agents-payments-x7k2q',
          organization: 'payments',
        },
      ],
    ]),
    organizationsOf: () => mockListing,
    installations: ['gazelle'],
    // The platform's namespace gazelle's get_info names, unless a case says
    // it is still read or could not be read.
    platformNamespaceOf: () => mockPlatform,
    isLoadingOf: () => mockPlatformLoading,
    failureOf: () => undefined,
    discoveryFailureOf: () => undefined,
  }),
}));
const mockFetchResourceList = jest.fn();

jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-kubernetes-react'),
  deleteResource: (...args: unknown[]) => mockDeleteResource(...args),
  fetchResourceList: (...args: unknown[]) => mockFetchResourceList(...args),
}));

const CLUSTER = 'gazelle';
const NAMESPACE = 'kagent';

const analyticsApi = mockApis.analytics.mock();

function makeModelConfig({
  labels,
  apiKeySecret = 'kagent-qwen3',
  namespace = NAMESPACE,
}: {
  labels?: Record<string, string>;
  apiKeySecret?: string;
  namespace?: string;
} = {}): ModelConfig {
  return new ModelConfig(
    {
      apiVersion: 'api.kagent.dev/v1alpha3',
      kind: 'ModelConfig',
      metadata: { name: 'qwen3', namespace, labels },
      spec: {
        provider: 'OpenAI',
        model: 'qwen3-8-27b',
        apiKeySecret,
        apiKeySecretKey: 'OPENAI_API_KEY',
      },
    } as ModelConfigInterface,
    CLUSTER,
  );
}

function makeAgentJson(modelConfig: string) {
  return {
    apiVersion: 'api.kagent.dev/v1alpha3',
    kind: 'Agent',
    metadata: { name: `agent-on-${modelConfig}`, namespace: NAMESPACE },
    spec: {
      harnessRef: { name: 'kagent' },
      template: { modelConfig: { name: modelConfig } },
    },
  };
}

function setup({
  modelConfig = makeModelConfig(),
  allowed = true,
  checkFailure,
  agents = [] as ReturnType<typeof makeAgentJson>[],
  didReadAgents = true,
}: {
  modelConfig?: ModelConfig | undefined;
  allowed?: boolean;
  /** The dry run fails with this, which is no refusal. */
  checkFailure?: Error;
  agents?: ReturnType<typeof makeAgentJson>[];
  didReadAgents?: boolean;
} = {}) {
  // The referenced-by check reads a fresh list at mutation time, so it is a
  // promise here rather than a hook return.
  mockFetchResourceList.mockImplementation(async () => {
    if (!didReadAgents) {
      const error = new Error('agents is forbidden');
      error.name = 'ForbiddenError';
      throw error;
    }
    return agents;
  });

  // agent-manager's dry run answers whether this person may delete it.
  mockDeleteModel.mockImplementation(
    async (
      _namespace: string,
      _name: string,
      options?: { dryRun?: boolean },
    ) => {
      if (options?.dryRun && checkFailure) {
        throw checkFailure;
      }
      if (options?.dryRun && !allowed) {
        throw new AgentManagerError(
          'forbidden',
          'forbidden: needs agent-platform:admin',
        );
      }
      return { deleted: !options?.dryRun };
    },
  );

  const wrapper = ({ children }: PropsWithChildren<{}>) => (
    <TestApiProvider
      apis={[
        [kubernetesApiRef, { proxy: jest.fn() }],
        [analyticsApiRef, analyticsApi],
      ]}
    >
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { mutations: { retry: false } } })
        }
      >
        {children}
      </QueryClientProvider>
    </TestApiProvider>
  );

  return renderHook(() => useDeleteModelConfig(modelConfig), { wrapper });
}

beforeEach(() => {
  jest.mocked(analyticsApi.captureEvent).mockClear();
  mockDeleteResource.mockReset();
  mockDeleteModel.mockReset();
  mockDeleteResource.mockResolvedValue(undefined);
  mockFetchResourceList.mockReset();
  mockWithoutClient = false;
  mockCallTool.mockReset();
  mockDescribeTool.mockReset();
  mockDescribeTool.mockRejectedValue(
    new Error('tool not found: x_model-manager_delete_model'),
  );
  mockPlatform = 'kagent';
  mockPlatformLoading = false;
  mockListing = undefined;
});

describe('useDeleteModelConfig', () => {
  it('offers the deletion when agent-manager accepts it for this person', async () => {
    const { result } = setup();

    expect(result.current.isCheckingDeletable).toBe(true);
    expect(result.current.isDeletable).toBe(false);
    await waitFor(() => expect(result.current.isDeletable).toBe(true));
    expect(result.current.isCheckingDeletable).toBe(false);
  });

  it("asks agent-manager's dry run for the named model, not the cluster", async () => {
    const { result } = setup();

    await waitFor(() => expect(result.current.isDeletable).toBe(true));
    expect(mockDeleteModel).toHaveBeenCalledWith(NAMESPACE, 'qwen3', {
      dryRun: true,
    });
    expect(mockDeleteModel).toHaveBeenCalledTimes(1);
  });

  it('withholds the deletion when agent-manager refuses this person', async () => {
    const { result } = setup({ allowed: false });

    await waitFor(() => expect(result.current.isCheckingDeletable).toBe(false));
    expect(result.current.isDeletable).toBe(false);
    expect(result.current.checkError).toBeNull();
    expect(mockDeleteModel).toHaveBeenCalledWith(NAMESPACE, 'qwen3', {
      dryRun: true,
    });
  });

  // A model agent-manager wrote in kagent may be the installation's own: while
  // the platform's namespace is not known, it is neither offered nor
  // withheld as agent-manager's.
  const writtenByAgentManager = () =>
    makeModelConfig({
      labels: { 'app.kubernetes.io/managed-by': 'agent-manager' },
    });

  it('waits on an agent-manager model while the platform namespace is read', () => {
    mockPlatform = undefined;
    mockPlatformLoading = true;
    const { result } = setup({ modelConfig: writtenByAgentManager() });

    expect(result.current.isCheckingDeletable).toBe(true);
    expect(result.current.isDeletable).toBe(false);
    expect(result.current.owner).toBeUndefined();
    expect(result.current.checkError).toBeNull();
    expect(mockDeleteModel).not.toHaveBeenCalled();
  });

  it('says why an agent-manager model is not offered where the platform namespace could not be read', () => {
    mockPlatform = undefined;
    const { result } = setup({ modelConfig: writtenByAgentManager() });

    expect(result.current.isDeletable).toBe(false);
    expect(result.current.owner).toBeUndefined();
    expect(result.current.checkError?.message).toMatch(
      /^Could not tell whether this is one of .+'s own models/,
    );
    expect(mockDeleteModel).not.toHaveBeenCalled();
  });

  it('says why when the dry run fails without a refusal, and checks again', async () => {
    const failure = new Error('muster: request timed out');
    const { result } = setup({ checkFailure: failure });

    await waitFor(() => expect(result.current.checkError).toBe(failure));
    expect(result.current.isDeletable).toBe(false);

    mockDeleteModel.mockResolvedValue({ deleted: false });
    act(() => result.current.recheckDeletable());

    await waitFor(() => expect(result.current.isDeletable).toBe(true));
    expect(result.current.checkError).toBeNull();
  });

  it('says why Delete is not offered when the portal has no agent-manager client', () => {
    mockWithoutClient = true;
    const { result } = setup();

    expect(result.current.isDeletable).toBe(false);
    expect(result.current.checkError).toBeInstanceOf(
      AgentManagerUnavailableError,
    );
    expect(result.current.checkError?.message).toBe(
      'The portal cannot reach agent-manager on gazelle, which deletes models, so Delete is not offered.',
    );
    expect(mockDeleteModel).not.toHaveBeenCalled();
  });

  it.each([
    ['Helm-rendered', { 'app.kubernetes.io/managed-by': 'Helm' }, 'Helm'],
    [
      'agentlab-asserted',
      { 'app.kubernetes.io/managed-by': 'agentlab' },
      'agentlab',
    ],
    [
      'Kustomization-applied',
      { 'kustomize.toolkit.fluxcd.io/name': 'models' },
      'Flux',
    ],
  ])('withholds the affordance for a %s model', (_case, labels, owner) => {
    const { result } = setup({ modelConfig: makeModelConfig({ labels }) });

    expect(result.current.isDeletable).toBe(false);
    expect(result.current.owner).toBe(owner);
    expect(mockDeleteModel).not.toHaveBeenCalled();
  });

  it('refuses while an agent still references the model', async () => {
    const { result } = setup({ agents: [makeAgentJson('qwen3')] });

    await act(async () => {
      await expect(result.current.deleteModelConfig()).rejects.toThrow(
        /still used by agent agent-on-qwen3/,
      );
    });

    expect(mockDeleteResource).not.toHaveBeenCalled();
    expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
  });

  it('ignores agents on other models', async () => {
    const { result } = setup({ agents: [makeAgentJson('other-model')] });

    await act(async () => {
      await result.current.deleteModelConfig();
    });

    expect(mockDeleteModel).toHaveBeenCalledWith(NAMESPACE, 'qwen3', {});
    expect(mockDeleteResource).not.toHaveBeenCalled();
  });

  it('refuses when the referenced-by check cannot be read', async () => {
    // Unlike an agent's shared chart source (which agent-manager keeps when
    // it cannot tell), the unsafe direction here is proceeding: deleting a
    // referenced model breaks every agent on it. A failed read is a refusal.
    const { result } = setup({ didReadAgents: false });

    await act(async () => {
      await expect(result.current.deleteModelConfig()).rejects.toThrow(
        /Could not verify/,
      );
    });

    expect(mockDeleteResource).not.toHaveBeenCalled();
  });
});

it('deletes through agent-manager without a model or Secret write from the portal', async () => {
  const { result } = setup();
  await act(async () => {
    await result.current.deleteModelConfig();
  });
  expect(mockDeleteModel).toHaveBeenCalledWith(NAMESPACE, 'qwen3', {});
  expect(mockDeleteResource).not.toHaveBeenCalled();
  expect(analyticsApi.captureEvent).toHaveBeenCalledTimes(1);
  expect(analyticsApi.captureEvent).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'AgentPlatform.modelDeleted',
      attributes: {},
    }),
  );
});

it('does not report a deletion when the manager refuses it', async () => {
  const { result } = setup();
  mockDeleteModel.mockRejectedValue(new Error('forbidden'));
  await act(async () => {
    await expect(result.current.deleteModelConfig()).rejects.toThrow(
      'forbidden',
    );
  });
  expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
  expect(mockDeleteResource).not.toHaveBeenCalled();
});

describe("an organization's model, deleted in the organization's mode", () => {
  const PULL_REQUEST = {
    repository: 'giantswarm/gazelle-configs',
    base: 'main',
    pullRequest: 'https://github.com/giantswarm/gazelle-configs/pull/7',
    number: 7,
  };
  /** The operator's condition on an organization Flux applies from git. */
  const IN_GIT = { status: 'False', reason: 'InInventory' };

  function agentManager(commit: boolean, orphaned?: typeof IN_GIT) {
    mockCallTool.mockImplementation(async (tool: string) => {
      if (tool === 'x_agent-manager_get_info') {
        return { capabilities: { organizations: true, commit } };
      }
      return {
        organizations: [
          {
            name: 'payments',
            namespace: ORGANIZATION_NAMESPACE,
            ...(orphaned ? { orphaned } : {}),
            permissions: { manage: false, member: true },
          },
        ],
      };
    });
  }

  it.each([
    ['from git, with commit mode', true, IN_GIT, 'commit'],
    ['created live, with commit mode', true, undefined, undefined],
    ['from git, without commit mode', false, IN_GIT, undefined],
  ] as const)(
    'deletes the model of an organization %s in that mode',
    async (_, commit, orphaned, mode) => {
      agentManager(commit, orphaned);
      const { result } = setup({
        modelConfig: makeModelConfig({ namespace: ORGANIZATION_NAMESPACE }),
      });
      await waitFor(() => expect(result.current.isDeletable).toBe(true));
      await act(async () => {
        await result.current.deleteModelConfig();
      });

      // The organization by its name, as the listing names it.
      const expected = {
        organization: 'payments',
        ...(mode ? { mode } : {}),
      };
      // The dry run asks as the delete will be made.
      expect(mockDeleteModel).toHaveBeenCalledWith(
        ORGANIZATION_NAMESPACE,
        'qwen3',
        { dryRun: true, ...expected },
      );
      expect(mockDeleteModel).toHaveBeenLastCalledWith(
        ORGANIZATION_NAMESPACE,
        'qwen3',
        expected,
      );
    },
  );

  it("checks and deletes a model agent-manager wrote in the organization's public namespace, by its name with public", async () => {
    const PUBLIC_NAMESPACE = 'payments-shared-x7k2q';
    agentManager(false);
    mockListing = {
      organizations: [
        {
          name: 'payments',
          namespace: ORGANIZATION_NAMESPACE,
          publicNamespace: PUBLIC_NAMESPACE,
          permissions: { manage: false, member: true },
        },
      ],
    };
    const { result } = setup({
      modelConfig: makeModelConfig({
        namespace: PUBLIC_NAMESPACE,
        labels: { 'app.kubernetes.io/managed-by': 'agent-manager' },
      }),
    });
    await waitFor(() => expect(result.current.isDeletable).toBe(true));
    await act(async () => {
      await result.current.deleteModelConfig();
    });

    // Never the name alone: that acts on the organization namespace.
    const place = { organization: 'payments', public: true };
    expect(mockDeleteModel).toHaveBeenCalledWith(PUBLIC_NAMESPACE, 'qwen3', {
      dryRun: true,
      ...place,
    });
    expect(mockDeleteModel).toHaveBeenLastCalledWith(
      PUBLIC_NAMESPACE,
      'qwen3',
      place,
    );
  });

  it('answers the pull request, and reports no deletion', async () => {
    agentManager(true, IN_GIT);
    const { result } = setup({
      modelConfig: makeModelConfig({ namespace: ORGANIZATION_NAMESPACE }),
    });
    await waitFor(() => expect(result.current.isDeletable).toBe(true));
    mockDeleteModel.mockResolvedValue({ deleted: false, commit: PULL_REQUEST });

    let answer;
    await act(async () => {
      answer = await result.current.deleteModelConfig();
    });

    expect(answer).toEqual({ commit: PULL_REQUEST });
    await waitFor(() =>
      expect(result.current.pullRequest).toEqual(PULL_REQUEST),
    );
    expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
  });

  const fromOrganizationPath = () =>
    makeModelConfig({
      namespace: ORGANIZATION_NAMESPACE,
      labels: {
        'kustomize.toolkit.fluxcd.io/name': 'payments',
        'app.kubernetes.io/managed-by': 'agent-manager',
      },
    });

  it('offers the delete of a model Flux applies from the organization in commit mode', async () => {
    agentManager(true, IN_GIT);
    const { result } = setup({ modelConfig: fromOrganizationPath() });

    await waitFor(() => expect(result.current.isDeletable).toBe(true));
    expect(result.current.owner).toBeUndefined();
  });

  it('withholds it, as before, without commit mode', async () => {
    agentManager(false, IN_GIT);
    const { result } = setup({ modelConfig: fromOrganizationPath() });

    // Once get_info answered: the mode is known, and no listing is read.
    await waitFor(() => expect(result.current.isCheckingDeletable).toBe(false));
    expect(mockCallTool).toHaveBeenCalledWith(
      'x_agent-manager_get_info',
      {},
      'gazelle',
    );
    expect(
      mockCallTool.mock.calls.filter(
        ([tool]) => tool === 'x_agent-manager_list_organizations',
      ),
    ).toEqual([]);
    expect(result.current.isDeletable).toBe(false);
    expect(result.current.owner).toBe('Flux');
  });

  it.each(['conflict', 'gitops_owned'] as const)(
    'keeps the delete offered when the dry run answers %s, for the confirm to show it',
    async code => {
      agentManager(true, IN_GIT);
      const { result } = setup({
        modelConfig: makeModelConfig({ namespace: ORGANIZATION_NAMESPACE }),
      });
      const sentence =
        "ModelConfig agents-payments-x7k2q/qwen3 was written live, not applied from git, so no file in the organization's content path defines it: change it with mode apply";
      mockDeleteModel.mockRejectedValue(new AgentManagerError(code, sentence));

      await waitFor(() => expect(result.current.isDeletable).toBe(true));
      expect(result.current.checkError).toBeNull();
      await act(async () => {
        await expect(result.current.deleteModelConfig()).rejects.toThrow(
          sentence,
        );
      });
    },
  );
});

describe('through model-manager', () => {
  const DELETE_MODEL = 'x_model-manager_delete_model';
  const agentModels = {
    inputSchema: {
      properties: {
        name: {},
        organization: {},
        public: {},
        dryRun: {},
        mode: {},
      },
    },
  };

  function modelManager({
    namespace = NAMESPACE,
    permissions = undefined as { deleteModelConfig?: boolean } | undefined,
    onDelete = async (args: { dryRun?: boolean }): Promise<unknown> => ({
      deleted: !args.dryRun,
    }),
  } = {}) {
    mockDescribeTool.mockResolvedValue(agentModels);
    mockCallTool.mockImplementation(async (tool: string, args) => {
      switch (tool) {
        case 'x_model-manager_get_model':
          return { namespace, permissions };
        case DELETE_MODEL:
          return onDelete(args);
        default:
          throw new Error(`unexpected call of ${tool}`);
      }
    });
  }
  const deletes = () =>
    mockCallTool.mock.calls
      .filter(([tool]) => tool === DELETE_MODEL)
      .map(([, args]) => args);

  it('checks with a dry run where get_model could not tell', async () => {
    modelManager();
    const { result } = setup();
    await waitFor(() => expect(result.current.isDeletable).toBe(true));
    await act(async () => {
      await result.current.deleteModelConfig();
    });

    expect(deletes()).toEqual([
      { name: 'qwen3', dryRun: true },
      { name: 'qwen3' },
    ]);
    expect(mockDeleteModel).not.toHaveBeenCalled();
    expect(analyticsApi.captureEvent).toHaveBeenCalledTimes(1);
  });

  it('checks by the permission of get_model, with no delete_model to approve', async () => {
    modelManager({ permissions: { deleteModelConfig: true } });
    const { result } = setup();
    await waitFor(() => expect(result.current.isDeletable).toBe(true));
    expect(deletes()).toEqual([]);

    await act(async () => {
      await result.current.deleteModelConfig();
    });
    expect(deletes()).toEqual([{ name: 'qwen3' }]);
    expect(mockDeleteModel).not.toHaveBeenCalled();
  });

  it('withholds the deletion when get_model says this person may not', async () => {
    modelManager({ permissions: { deleteModelConfig: false } });
    const { result } = setup();

    await waitFor(() => expect(result.current.isCheckingDeletable).toBe(false));
    expect(result.current.isDeletable).toBe(false);
    expect(result.current.checkError).toBeNull();
    expect(deletes()).toEqual([]);
  });

  it('asks a person who is signed out of it to sign in', async () => {
    mockCallTool.mockRejectedValue(
      new Error(
        "auth_required: server 'model-manager' requires authentication; sign in to it to use its tools.",
      ),
    );
    const { result } = setup();

    await waitFor(() =>
      expect(result.current.checkError).toBeInstanceOf(
        ModelManagerNotConnectedError,
      ),
    );
    // The page checks on its own: only a click may open a sign-in.
    expect(mockCallTool.mock.calls.length).toBeGreaterThan(0);
    for (const [, , , options] of mockCallTool.mock.calls) {
      expect(options?.urlElicitation).toBeFalsy();
    }
    expect(result.current.isDeletable).toBe(false);
    expect(mockDeleteModel).not.toHaveBeenCalled();
  });

  it('never calls the delete_model that deletes downloaded weights', async () => {
    modelManager();
    mockDescribeTool.mockResolvedValue({
      inputSchema: { properties: { model: {}, backend: {}, unwire: {} } },
    });
    const { result } = setup();
    await waitFor(() => expect(result.current.isDeletable).toBe(true));
    await act(async () => {
      await result.current.deleteModelConfig();
    });

    expect(deletes()).toEqual([]);
    expect(mockDeleteModel).toHaveBeenLastCalledWith(NAMESPACE, 'qwen3', {});
  });

  it('deletes nothing when it resolves another namespace', async () => {
    modelManager({ namespace: 'elsewhere' });
    const { result } = setup();

    await waitFor(() =>
      expect(result.current.checkError?.message).toMatch(
        /resolved the namespace elsewhere instead of kagent/,
      ),
    );
    await act(async () => {
      await expect(result.current.deleteModelConfig()).rejects.toThrow(
        /Nothing was changed/,
      );
    });
    expect(deletes()).toEqual([]);
    expect(mockDeleteModel).not.toHaveBeenCalled();
  });

  it('withholds the deletion when it refuses this person', async () => {
    modelManager({
      onDelete: async () => {
        throw new Error('forbidden: you may not delete modelconfigs');
      },
    });
    const { result } = setup();

    await waitFor(() => expect(result.current.isCheckingDeletable).toBe(false));
    expect(result.current.isDeletable).toBe(false);
    expect(result.current.checkError).toBeNull();
    expect(mockDeleteModel).not.toHaveBeenCalled();
  });

  it('asks to connect GitHub on the confirmed delete, not on the check', async () => {
    modelManager({
      onDelete: async args => {
        if (args.dryRun) {
          throw new Error('auth_required: connect GitHub to model-manager');
        }
        return { commit: { pullRequest: 'https://github.com/a/b/pull/7' } };
      },
    });
    const { result } = setup();
    await waitFor(() => expect(result.current.isDeletable).toBe(true));
    await act(async () => {
      await result.current.deleteModelConfig();
    });
    const options = mockCallTool.mock.calls
      .filter(([tool]) => tool === DELETE_MODEL)
      .map(([, , , callOptions]) => callOptions);
    expect(options).toEqual([
      undefined,
      expect.objectContaining({ urlElicitation: true }),
    ]);
  });

  it.each(['conflict', 'gitops_owned'])(
    'keeps the delete offered when the dry run answers %s',
    async code => {
      modelManager({
        onDelete: async () => {
          throw new Error(`${code}: ModelConfig kagent/qwen3`);
        },
      });
      const { result } = setup();

      await waitFor(() => expect(result.current.isDeletable).toBe(true));
      expect(result.current.checkError).toBeNull();
    },
  );
});
