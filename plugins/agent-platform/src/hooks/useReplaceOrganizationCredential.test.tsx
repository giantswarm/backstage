import { analyticsApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  musterApiRef,
  MusterInputNotAcceptedError,
} from '@giantswarm/backstage-plugin-muster-react';
import { ModelConfig } from '@giantswarm/backstage-plugin-kubernetes-react';

import {
  fakeOrganizationAccess,
  fakeOrganizationsMuster,
  toolCalls,
} from '../lib/__fixtures__/agentManagerOrganizations';
import { useReplaceOrganizationCredential } from './useReplaceOrganizationCredential';

const PAYMENTS = {
  namespace: 'agents-payments-x7k2q',
  organization: 'payments',
};

/** Asks for a new value of one Secret's key on each click. */
function Replace() {
  const request = useReplaceOrganizationCredential('gazelle', PAYMENTS);
  return (
    <>
      {request.error ? <p>{request.error.message}</p> : null}
      <button
        onClick={() =>
          request.mutate({
            kind: 'credential',
            secret: 'tenant-credential-jira',
            key: 'token',
          })
        }
      >
        Replace
      </button>
    </>
  );
}

function renderReplace(
  scenario: Parameters<typeof fakeOrganizationsMuster>[0],
  analyticsApi = mockApis.analytics.mock(),
) {
  const muster = fakeOrganizationsMuster(scenario);
  renderInTestApp(
    <TestApiProvider
      apis={[
        [musterApiRef, muster.api],
        [kubernetesApiRef, fakeOrganizationAccess()],
        [analyticsApiRef, analyticsApi],
      ]}
    >
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { mutations: { retry: false } },
          })
        }
      >
        <Replace />
      </QueryClientProvider>
    </TestApiProvider>,
  );
  return muster;
}

describe('useReplaceOrganizationCredential', () => {
  // A refused replacement is started again from the tab: with the same
  // requestId agent-manager would answer the old write, so every request
  // has its own.
  it('sends a fresh requestId with each request', async () => {
    const user = userEvent.setup();
    const { callTool } = renderReplace({
      mine: { organizations: [PAYMENTS] },
    });

    await user.click(screen.getByRole('button', { name: 'Replace' }));
    await waitFor(() =>
      expect(
        toolCalls(callTool, 'replace_organization_credential'),
      ).toHaveLength(1),
    );
    await user.click(screen.getByRole('button', { name: 'Replace' }));
    await waitFor(() =>
      expect(
        toolCalls(callTool, 'replace_organization_credential'),
      ).toHaveLength(2),
    );

    const [first, second] = toolCalls(
      callTool,
      'replace_organization_credential',
    ).map(args => args.requestId);
    expect(first).toEqual(expect.any(String));
    expect(second).toEqual(expect.any(String));
    expect(second).not.toBe(first);
  });

  it('tracks the saved credential once the call answers', async () => {
    const user = userEvent.setup();
    const analyticsApi = mockApis.analytics.mock();
    renderReplace({ mine: { organizations: [PAYMENTS] } }, analyticsApi);

    await user.click(screen.getByRole('button', { name: 'Replace' }));
    await waitFor(() =>
      expect(analyticsApi.captureEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'AgentPlatform.organizationCredentialSaved',
          attributes: { mode: 'apply' },
        }),
      ),
    );
  });

  it('reports cancellation without recording a save', async () => {
    const user = userEvent.setup();
    const analyticsApi = mockApis.analytics.mock();
    renderReplace(
      { mine: { organizations: [PAYMENTS] }, keyNotSaved: true },
      analyticsApi,
    );

    await user.click(screen.getByRole('button', { name: 'Replace' }));
    expect(
      await screen.findByText(
        'Credential request cancelled. No changes were made.',
      ),
    ).toBeInTheDocument();
    expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
  });

  it("refreshes the model's own read after a new key is saved", async () => {
    const user = userEvent.setup();
    const key = { secret: 'tenant-credential-claude-sonnet', key: 'apiKey' };
    const { api } = fakeOrganizationsMuster({
      mine: { organizations: [PAYMENTS] },
    });
    const queryClient = new QueryClient({
      defaultOptions: { mutations: { retry: false } },
    });
    // The model page's read, as useResource keys it.
    const modelRead = [
      'cluster',
      'gazelle',
      'get',
      ModelConfig.group,
      'v1alpha3',
      ModelConfig.plural,
      PAYMENTS.namespace,
      'claude-sonnet',
    ];
    queryClient.setQueryData(modelRead, {});
    function ReplaceKey() {
      const request = useReplaceOrganizationCredential('gazelle', PAYMENTS);
      return (
        <button
          onClick={() =>
            request.mutate({ kind: 'model-key', name: 'claude-sonnet' })
          }
        >
          Replace key
        </button>
      );
    }
    await renderInTestApp(
      <TestApiProvider
        apis={[
          [musterApiRef, api],
          [
            kubernetesApiRef,
            fakeOrganizationAccess(undefined, { 'claude-sonnet': key }),
          ],
          [analyticsApiRef, mockApis.analytics.mock()],
        ]}
      >
        <QueryClientProvider client={queryClient}>
          <ReplaceKey />
        </QueryClientProvider>
      </TestApiProvider>,
    );

    expect(queryClient.getQueryState(modelRead)?.isInvalidated).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Replace key' }));
    await waitFor(() =>
      expect(queryClient.getQueryState(modelRead)?.isInvalidated).toBe(true),
    );
  });
});

describe("a model's key through model-manager", () => {
  const REPLACE_KEY = 'x_model-manager_replace_model_key';

  function ReplaceModelKey() {
    const request = useReplaceOrganizationCredential('gazelle', {
      ...PAYMENTS,
      public: true,
    });
    return (
      <>
        {request.error ? <p>{request.error.message}</p> : null}
        <button
          onClick={() =>
            request.mutate({ kind: 'model-key', name: 'claude-sonnet' })
          }
        >
          Replace key
        </button>
      </>
    );
  }

  async function replaceKey({
    namespace = PAYMENTS.namespace,
    answer = async (): Promise<unknown> => ({ mode: 'apply', dryRun: false }),
    fields = ['name', 'requestId', 'organization', 'public'],
  } = {}) {
    const muster = fakeOrganizationsMuster({
      mine: { organizations: [PAYMENTS] },
    });
    const callTool = jest.fn(async (tool: string, ...rest: unknown[]) => {
      switch (tool) {
        case 'x_model-manager_list_models':
          return { namespace, models: [] };
        case REPLACE_KEY:
          return answer();
        default:
          return (muster.callTool as jest.Mock)(tool, ...rest);
      }
    });
    const describeTool = jest.fn(async (name: string) => ({
      name,
      inputSchema: {
        properties: Object.fromEntries(fields.map(field => [field, {}])),
      },
    }));
    const analyticsApi = mockApis.analytics.mock();
    renderInTestApp(
      <TestApiProvider
        apis={[
          [musterApiRef, { ...muster.api, callTool, describeTool }],
          [
            kubernetesApiRef,
            fakeOrganizationAccess(undefined, {
              'claude-sonnet': {
                secret: 'tenant-credential-claude-sonnet',
                key: 'apiKey',
              },
            }),
          ],
          [analyticsApiRef, analyticsApi],
        ]}
      >
        <QueryClientProvider
          client={
            new QueryClient({ defaultOptions: { mutations: { retry: false } } })
          }
        >
          <ReplaceModelKey />
        </QueryClientProvider>
      </TestApiProvider>,
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Replace key' }),
    );
    return { callTool, analyticsApi };
  }

  it('asks model-manager with the key page declared, not agent-manager', async () => {
    const { callTool, analyticsApi } = await replaceKey();

    await waitFor(() =>
      expect(analyticsApi.captureEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'AgentPlatform.organizationCredentialSaved',
        }),
      ),
    );
    expect(callTool).toHaveBeenCalledWith(
      REPLACE_KEY,
      {
        name: 'claude-sonnet',
        organization: 'payments',
        public: true,
        requestId: expect.any(String),
      },
      'gazelle',
      expect.objectContaining({ urlElicitation: true }),
    );
    expect(
      toolCalls(callTool as jest.Mock, 'replace_organization_credential'),
    ).toHaveLength(0);
  });

  it.each([
    [
      'a cancelled page',
      new MusterInputNotAcceptedError('cancel'),
      'Credential request cancelled. No changes were made.',
    ],
    [
      "a cancel on credential-api's page",
      new Error(
        'conflict: key entry was cancelled. Use a new request ID to start over',
      ),
      'Credential request cancelled. No changes were made.',
    ],
    [
      'a refusal',
      new Error('forbidden: you may not update modelconfigs'),
      'forbidden: you may not update modelconfigs',
    ],
  ])('says what happened after %s', async (_, error, message) => {
    const { analyticsApi } = await replaceKey({
      answer: async () => {
        throw error;
      },
    });

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(analyticsApi.captureEvent).not.toHaveBeenCalled();
  });

  it('goes through agent-manager where the tool takes no requestId', async () => {
    const { callTool } = await replaceKey({
      fields: ['name', 'organization'],
    });

    await waitFor(() =>
      expect(
        toolCalls(callTool as jest.Mock, 'replace_organization_credential'),
      ).toHaveLength(1),
    );
    expect(callTool.mock.calls.map(([tool]) => tool)).not.toContain(
      REPLACE_KEY,
    );
  });

  it('asks for no key when model-manager resolves another namespace', async () => {
    const { callTool } = await replaceKey({ namespace: 'elsewhere' });

    expect(
      await screen.findByText(/resolved the namespace elsewhere/),
    ).toBeInTheDocument();
    expect(callTool.mock.calls.map(([tool]) => tool)).not.toContain(
      REPLACE_KEY,
    );
  });
});
