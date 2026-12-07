import { analyticsApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- Organization requests use the Muster API.
import { musterApiRef } from '@giantswarm/backstage-plugin-muster';
import { ModelConfig } from '@giantswarm/backstage-plugin-kubernetes-react';

import {
  fakeOrganizationAccess,
  fakeOrganizationsMuster,
  toolCalls,
} from '../lib/__fixtures__/agentManagerOrganizations';
import { organizationsRouteRef } from '../routes';
import { useOrganizationCredentialRequest } from './useOrganizationCredentialRequest';

const PAYMENTS = {
  namespace: 'agents-payments-x7k2q',
  organization: 'payments',
};

/** Asks for a new value of one Secret's key on each click. */
function Replace() {
  const request = useOrganizationCredentialRequest('gazelle', PAYMENTS);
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

describe('useOrganizationCredentialRequest', () => {
  // A replacement agent-manager refused at its save (its consumers changed)
  // is started again from the tab: with the same requestId agent-manager
  // would answer the old, stale operation, so every request has its own.
  it.each([true, false])(
    'sends a fresh requestId with each request (form route bound: %s)',
    async mounted => {
      const user = userEvent.setup();
      const { api, callTool } = fakeOrganizationsMuster({
        mine: { organizations: [PAYMENTS] },
      });
      await renderInTestApp(
        <TestApiProvider
          apis={[
            [musterApiRef, api],
            [kubernetesApiRef, fakeOrganizationAccess()],
            [analyticsApiRef, mockApis.analytics.mock()],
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
        mounted
          ? { mountedRoutes: { '/organizations': organizationsRouteRef } }
          : {},
      );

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
      await waitFor(() =>
        expect(
          Boolean(screen.queryByText(/The credential form is not configured/)),
        ).toBe(!mounted),
      );
    },
  );

  it("refreshes the model's own read after a new key finished at once", async () => {
    const user = userEvent.setup();
    const key = { secret: 'tenant-credential-claude-sonnet', key: 'apiKey' };
    const { api } = fakeOrganizationsMuster({
      mine: { organizations: [PAYMENTS] },
      replaceDone: true,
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
      const request = useOrganizationCredentialRequest('gazelle', PAYMENTS);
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
