import { analyticsApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import {
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { EgressPolicyTarget } from './useEgressPolicyAccess';
import { useSaveEgressPolicy } from './useSaveEgressPolicy';

const mockContentMode = jest.fn();
jest.mock('./useOrganizationContentMode', () => ({
  useOrganizationContentMode: () => mockContentMode,
}));

const TARGET: EgressPolicyTarget = {
  installation: 'gazelle',
  namespace: 'agents-payments',
  kind: 'organization',
  owner: 'agents-payments',
  ownerName: 'Payments',
  organization: { organization: 'payments', namespace: 'agents-payments' },
};
const ORIGINAL = [{ origin: 'https://old.example.com' }];
const DESTINATIONS = [{ origin: 'https://new.example.com' }];
const PR_URL = 'https://github.com/example/proof/pull/42';

function SavePolicy({ edit }: { edit: boolean }) {
  const request = useSaveEgressPolicy();
  return (
    <button
      onClick={() =>
        request.mutate({
          target: TARGET,
          name: 'outbound',
          destinations: DESTINATIONS,
          original: edit ? ORIGINAL : undefined,
        })
      }
    >
      Save policy
    </button>
  );
}

it.each([
  { operation: 'create', mode: 'apply' },
  { operation: 'edit', mode: 'commit' },
] as const)(
  'reports a successful $operation in $mode mode',
  async ({ operation, mode }) => {
    const edit = operation === 'edit';
    mockContentMode.mockResolvedValue(mode);
    const analytics = mockApis.analytics.mock();
    const callTool = jest
      .fn()
      .mockResolvedValue(
        edit ? { commit: { pullRequest: PR_URL } } : { created: true },
      );
    const muster = {
      callTool,
      describeTool: jest.fn().mockResolvedValue({
        inputSchema: {
          properties: { mode: {}, create: {}, expectedDestinations: {} },
        },
      }),
    } as unknown as MusterApi;
    const queryClient = new QueryClient();

    renderInTestApp(
      <TestApiProvider
        apis={[
          [musterApiRef, muster],
          [analyticsApiRef, analytics],
        ]}
      >
        <QueryClientProvider client={queryClient}>
          <SavePolicy edit={edit} />
        </QueryClientProvider>
      </TestApiProvider>,
    );
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Save policy' }));

    await waitFor(() => {
      expect(analytics.captureEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'AgentPlatform.organizationEgressPolicySaved',
          attributes: { operation, mode },
        }),
      );
    });
    expect(callTool).toHaveBeenCalledTimes(1);
    expect(callTool).toHaveBeenCalledWith(
      'x_agent-manager_set_organization_egress_policy',
      {
        organization: 'payments',
        name: 'outbound',
        destinations: DESTINATIONS,
        requestId: expect.any(String),
        ...(edit
          ? { mode: 'commit', expectedDestinations: ORIGINAL }
          : { create: true }),
      },
      'gazelle',
      expect.objectContaining({ urlElicitation: true, waitForPage: true }),
    );
  },
);
