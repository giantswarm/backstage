import { analyticsApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { musterApiRef } from '@giantswarm/backstage-plugin-muster-react';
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
