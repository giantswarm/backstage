import type { PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { analyticsApiRef } from '@backstage/core-plugin-api';
import { mockApis, TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ModelConfig,
  type ModelConfigInterface,
} from '@giantswarm/backstage-plugin-kubernetes-react';

import type { OrganizationListing } from '../lib/organizations';
import { useSetDefaultModelConfig } from './useSetDefaultModelConfig';

const mockCallTool = jest.fn();
const mockDescribeModelManagerTool = jest.fn();
const analyticsApi = mockApis.analytics.mock();
const mockDescribeTool = jest.fn(async () => ({
  inputSchema: {
    // The tool takes create: a write of an existing model still never sends it.
    properties: Object.fromEntries(
      [
        'projectID',
        'location',
        'endpoint',
        'displayName',
        'noCredential',
        'create',
      ].map(field => [field, {}]),
    ),
  },
}));
jest.mock('@giantswarm/backstage-plugin-muster-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-muster-react'),
  useMusterPluginApi: () => ({
    // get_info names gazelle's platform namespace beside what a case answers.
    callTool: async (name: string, ...rest: unknown[]) => {
      const answer = await mockCallTool(name, ...rest);
      return name === 'x_agent-manager_get_info'
        ? { namespaces: { default: 'kagent', managed: [] }, ...answer }
        : answer;
    },
    describeTool: async (...args: unknown[]) =>
      args[0] === 'x_model-manager_set_default_model'
        ? mockDescribeModelManagerTool(...args)
        : (mockDescribeTool as jest.Mock)(...args),
  }),
}));
let mockDirectoryFailure: string | undefined;
// The person's organizations on gazelle (`list_organizations`), where a case
// names them.
let mockListing: OrganizationListing | undefined;
jest.mock('../components/OrganizationDirectoryProvider', () => ({
  ...jest.requireActual('../components/OrganizationDirectoryProvider'),
  useOrganizationDirectory: () => ({
    directory: new Map(),
    installations: ['gazelle'],
    organizationsOf: () => mockListing,
    // The platform's namespace gazelle's get_info names.
    platformNamespaceOf: () => 'kagent',
    isLoadingOf: () => false,
    failureOf: () => mockDirectoryFailure,
    discoveryFailureOf: () => undefined,
  }),
}));

function setup() {
  const wrapper = ({ children }: PropsWithChildren) => (
    <TestApiProvider apis={[[analyticsApiRef, analyticsApi]]}>
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { mutations: { retry: false } } })
        }
      >
        {children}
      </QueryClientProvider>
    </TestApiProvider>
  );
  return renderHook(() => useSetDefaultModelConfig(), { wrapper });
}

const model = new ModelConfig(
  {
    apiVersion: 'api.kagent.dev/v1alpha3',
    kind: 'ModelConfig',
    metadata: { name: 'sonnet', namespace: 'kagent' },
    spec: { provider: 'Anthropic', model: 'claude-sonnet' },
  } as ModelConfigInterface,
  'gazelle',
);

beforeEach(() => {
  mockDirectoryFailure = undefined;
  mockListing = undefined;
  mockCallTool.mockReset();
  mockDescribeModelManagerTool.mockReset();
  analyticsApi.captureEvent.mockClear();
});

it('sets the installation default through agent-manager without a credential value', async () => {
  mockCallTool.mockResolvedValue({ defaultModel: 'sonnet' });
  const { result } = setup();
  await act(async () => {
    await result.current.setDefault({ modelConfig: model });
  });
  expect(mockCallTool).toHaveBeenCalledWith(
    'x_agent-manager_set_organization_model',
    // The installation's models: no organization.
    {
      name: 'sonnet',
      default: true,
      requestId: expect.any(String),
    },
    'gazelle',
    {
      urlElicitation: true,
      pagePurpose: expect.any(Function),
    },
  );
  expect(analyticsApi.captureEvent).toHaveBeenCalledTimes(1);
  expect(analyticsApi.captureEvent).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'AgentPlatform.defaultModelSet',
      attributes: {},
    }),
  );
});

it("moves the mark of an organization's public model by the organization's name with public", async () => {
  // Never the name alone: that acts on the organization namespace.
  mockListing = {
    organizations: [
      {
        name: 'payments',
        namespace: 'agents-payments-x7k2q',
        publicNamespace: 'payments-shared-x7k2q',
        permissions: { manage: false, member: true },
      },
    ],
  };
  mockCallTool.mockResolvedValue({ defaultModel: 'sonnet' });
  const publicModel = new ModelConfig(
    {
      apiVersion: 'api.kagent.dev/v1alpha3',
      kind: 'ModelConfig',
      metadata: { name: 'sonnet', namespace: 'payments-shared-x7k2q' },
      spec: { provider: 'Anthropic', model: 'claude-sonnet' },
    } as ModelConfigInterface,
    'gazelle',
  );
  const { result } = setup();
  await act(async () => {
    await result.current.setDefault({ modelConfig: publicModel });
  });
  expect(mockCallTool).toHaveBeenCalledWith(
    'x_agent-manager_set_organization_model',
    {
      organization: 'payments',
      public: true,
      name: 'sonnet',
      default: true,
      requestId: expect.any(String),
    },
    'gazelle',
    {
      urlElicitation: true,
      pagePurpose: expect.any(Function),
    },
  );
});

it('refuses a move whose missing key was not saved, saying nothing was written', async () => {
  mockCallTool.mockResolvedValue({
    pending: true,
    credentials: [
      { secret: 'tenant-credential-sonnet', key: 'apiKey', state: 'missing' },
    ],
  });
  const { result } = setup();
  await act(async () => {
    await expect(
      result.current.setDefault({ modelConfig: model }),
    ).rejects.toThrow('The key was not saved, so nothing was written.');
  });
  expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
});

it('refuses a manager without the model credential contract before issuing a write', async () => {
  mockDescribeTool.mockResolvedValueOnce({ inputSchema: { properties: {} } });
  const { result } = setup();
  await act(async () => {
    await expect(
      result.current.setDefault({ modelConfig: model }),
    ).rejects.toThrow('model credential operations');
  });
  expect(mockCallTool.mock.calls.map(([tool]) => tool)).toEqual([
    'x_model-manager_list_models',
  ]);
  expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
});

it('does not report a default change when the manager refuses it', async () => {
  mockCallTool.mockRejectedValue(new Error('forbidden'));
  const { result } = setup();
  await act(async () => {
    await expect(
      result.current.setDefault({ modelConfig: model }),
    ).rejects.toThrow();
  });
  expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
});

it('reads the installation tool schema once for consecutive writes', async () => {
  mockDescribeTool.mockClear();
  mockCallTool.mockResolvedValue({ defaultModel: 'sonnet' });
  const { result } = setup();
  await act(async () => {
    await result.current.setDefault({ modelConfig: model });
  });
  await act(async () => {
    await result.current.setDefault({ modelConfig: model });
  });
  expect(
    mockCallTool.mock.calls.filter(
      ([tool]) => tool === 'x_agent-manager_set_organization_model',
    ),
  ).toHaveLength(2);
  expect(mockDescribeTool).toHaveBeenCalledTimes(1);
  expect(mockDescribeTool).toHaveBeenCalledWith(
    'x_agent-manager_set_organization_model',
    'gazelle',
  );
});

it('refuses a namespace it cannot tell from an organization, writing nothing', async () => {
  mockDirectoryFailure = 'Could not reach agent-manager on gazelle.';
  const { result } = setup();
  const elsewhere = new ModelConfig(
    {
      apiVersion: 'api.kagent.dev/v1alpha3',
      kind: 'ModelConfig',
      metadata: { name: 'sonnet', namespace: 'agents-payments-x7k2q' },
      spec: { provider: 'Anthropic', model: 'claude-sonnet' },
    } as ModelConfigInterface,
    'gazelle',
  );
  await act(async () => {
    await expect(
      result.current.setDefault({ modelConfig: elsewhere }),
    ).rejects.toThrow(
      "Could not tell whether agents-payments-x7k2q is an organization's namespace or the installation's",
    );
  });
  expect(mockCallTool).not.toHaveBeenCalled();
});

describe('in an organization applied from git, where agent-manager opens pull requests', () => {
  const NAMESPACE = 'agents-payments-x7k2q';
  const PULL_REQUEST = {
    repository: 'giantswarm/gazelle-configs',
    base: 'main',
    pullRequest: 'https://github.com/giantswarm/gazelle-configs/pull/7',
    number: 7,
  };
  const organizationModel = new ModelConfig(
    {
      apiVersion: 'api.kagent.dev/v1alpha3',
      kind: 'ModelConfig',
      metadata: { name: 'sonnet', namespace: NAMESPACE },
      spec: { provider: 'Anthropic', model: 'claude-sonnet' },
    } as ModelConfigInterface,
    'gazelle',
  );

  function answer(orphaned?: { status: string; reason: string }) {
    mockCallTool.mockImplementation(async (tool: string, args) => {
      switch (tool) {
        case 'x_agent-manager_get_info':
          return { capabilities: { organizations: true, commit: true } };
        case 'x_agent-manager_list_organizations':
          return {
            organizations: [
              {
                name: 'payments',
                namespace: NAMESPACE,
                ...(orphaned ? { orphaned } : {}),
                permissions: { manage: false, member: true },
              },
            ],
          };
        default:
          return args.mode === 'commit'
            ? { defaultModel: 'other', commit: PULL_REQUEST }
            : { defaultModel: 'sonnet' };
      }
    });
  }

  it('moves the mark by pull request, and reports no default set', async () => {
    answer({ status: 'False', reason: 'InInventory' });
    const { result } = setup();
    let saved;
    await act(async () => {
      saved = await result.current.setDefault({
        modelConfig: organizationModel,
      });
    });
    expect(mockCallTool).toHaveBeenCalledWith(
      'x_agent-manager_set_organization_model',
      expect.objectContaining({ default: true, mode: 'commit' }),
      'gazelle',
      {
        urlElicitation: true,
        pagePurpose: expect.any(Function),
      },
    );
    expect(saved).toEqual({ commit: PULL_REQUEST });
    await waitFor(() =>
      expect(result.current.pullRequest).toEqual(PULL_REQUEST),
    );
    expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
  });

  it('moves the mark of a live organization live', async () => {
    answer();
    const { result } = setup();
    await act(async () => {
      await result.current.setDefault({ modelConfig: organizationModel });
    });
    const [, args] = mockCallTool.mock.calls.find(
      ([tool]) => tool === 'x_agent-manager_set_organization_model',
    )!;
    expect(args).not.toHaveProperty('mode');
  });
});

it('sets the default through Model Manager when the model operation is available', async () => {
  mockDescribeModelManagerTool.mockResolvedValue({
    inputSchema: { properties: { name: {}, organization: {} } },
  });
  mockCallTool.mockImplementation(async (tool: string) =>
    tool === 'x_model-manager_get_model' ? { namespace: 'kagent' } : {},
  );
  const { result } = setup();
  await act(async () => {
    await result.current.setDefault({ modelConfig: model });
  });
  expect(mockCallTool).toHaveBeenCalledWith(
    'x_model-manager_set_default_model',
    { name: 'sonnet' },
    'gazelle',
    expect.objectContaining({ urlElicitation: true }),
  );
  expect(mockCallTool.mock.calls.map(([tool]) => tool)).not.toContain(
    'x_agent-manager_set_organization_model',
  );
});
