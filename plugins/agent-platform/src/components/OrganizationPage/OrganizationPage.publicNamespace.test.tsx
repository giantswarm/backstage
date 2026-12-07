import { Route, Routes, useLocation } from 'react-router-dom';
import { analyticsApiRef, toastApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import {
  kubernetesApiRef,
  type KubernetesApi,
} from '@backstage/plugin-kubernetes-react';
import {
  createFixtureDataSet,
  type FixtureOrganization,
  type OrganizationRole,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- Organization requests use the Muster API.
import {
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster';
import { PageHeaderActionsProvider } from '@giantswarm/backstage-plugin-ui-react';

import { AgentManagerClient } from '../../apis/AgentManagerClient';
import { AgentManagerFixtureState } from '../../apis/fixtures/agentManagerFixtureState';
import { agentManagerFixtureServer } from '../../apis/fixtures/mcpServers/agentManager';
import { musterApiOf } from '../../lib/__testUtils__/musterApiOf';
import type { ListedOrganization } from '../../lib/organizations';
import {
  agentsRouteRef,
  modelsRouteRef,
  organizationsRouteRef,
} from '../../routes';
import { OrganizationPage } from './OrganizationPage';

const INSTALLATION = 'meadow';
const NOW = Date.parse('2026-11-14T12:00:00Z');

const analyticsApi = mockApis.analytics.mock();
/** The toasts the page posted: test apps collect them without showing them. */
let toasts = mockApis.toast();

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

/** Where the page's own routes are, as the page's address. */
function PathProbe() {
  const location = useLocation();
  return <output aria-label="path">{location.pathname}</output>;
}

/**
 * The Kubernetes proxy answering the person's access reviews as the fixture
 * does: an organization's public namespace written by its admins only.
 */
function accessReviewsOf(state: AgentManagerFixtureState): KubernetesApi {
  const proxy = jest.fn(
    async ({ path, init }: { path: string; init?: RequestInit }) => {
      if (!path.endsWith('/selfsubjectaccessreviews')) {
        throw new Error(`unexpected Kubernetes request ${path}`);
      }
      const attributes = JSON.parse(String(init?.body)).spec.resourceAttributes;
      const allowed = state.allows(INSTALLATION, attributes) ?? true;
      return new Response(JSON.stringify({ status: { allowed } }), {
        status: 201,
      });
    },
  );
  return { proxy } as unknown as KubernetesApi;
}

/**
 * The organization page of the person's organization of `role` on the
 * fixture agent-manager, at `tab`, after `prepare` wrote what a test needs
 * through agent-manager's tools.
 */
async function renderPage(
  role: OrganizationRole,
  tab: string,
  organizationState: FixtureOrganization['state'] = 'ready',
  prepare?: (fixture: {
    client: AgentManagerClient;
    state: AgentManagerFixtureState;
    organization: ListedOrganization;
  }) => Promise<void>,
) {
  const data = createFixtureDataSet({ now: NOW });
  const state = new AgentManagerFixtureState(data, () => NOW);
  const fixture = musterApiOf(agentManagerFixtureServer(() => state));
  const callTool = jest.fn(fixture.callTool);
  const musterApi = {
    ...fixture,
    callTool,
    listInstallations: jest.fn(async () => ({
      installations: [{ name: INSTALLATION, requiresAuth: true }],
    })),
    listServers: jest.fn(async () => ({
      mcpServers: [{ name: 'agent-manager' }],
    })),
  } as unknown as MusterApi;
  const organization = data.organizations.find(
    candidate =>
      candidate.installation === INSTALLATION &&
      candidate.state === organizationState &&
      candidate.role === role,
  )!;
  const { organizations } = state.listOrganizations(INSTALLATION);
  const listed = organizations.find(
    candidate => candidate.name === organization.name,
  )!;
  await prepare?.({
    client: new AgentManagerClient(fixture, INSTALLATION),
    state,
    organization: listed,
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  await renderInTestApp(
    <TestApiProvider
      apis={[
        [musterApiRef, musterApi],
        [kubernetesApiRef, accessReviewsOf(state)],
        [analyticsApiRef, analyticsApi],
        [toastApiRef, toasts],
      ]}
    >
      <QueryClientProvider client={queryClient}>
        <PageHeaderActionsProvider>
          <Routes>
            <Route
              path="/customize/models/credentials/:installation/:namespace/:operation"
              element={<LocationProbe />}
            />
            <Route
              path="/organizations/:installation/:name/*"
              element={
                <>
                  <OrganizationPage
                    installation={INSTALLATION}
                    name={organization.name}
                  />
                  <PathProbe />
                </>
              }
            />
          </Routes>
        </PageHeaderActionsProvider>
      </QueryClientProvider>
    </TestApiProvider>,
    {
      initialRouteEntries: [
        `/organizations/${INSTALLATION}/${organization.name}${tab}`,
      ],
      mountedRoutes: {
        '/organizations': organizationsRouteRef,
        '/customize/models': modelsRouteRef,
        '/customize/agents': agentsRouteRef,
      },
    },
  );
  return {
    data,
    state,
    callTool,
    organization,
    namespace: listed.namespace!,
    publicNamespace: listed.publicNamespace!,
  };
}

beforeEach(() => {
  analyticsApi.captureEvent.mockClear();
  toasts = mockApis.toast();
});

describe("OrganizationPage: its public namespace's former tabs", () => {
  // The public namespace's agents and models were on these tabs; both are
  // on Customize now, filtered by Owner.
  it.each(['/agents', '/models'])(
    'has no tab at %s, and sends its old address to Members',
    async tab => {
      const { organization, callTool } = await renderPage('admin', tab);

      await waitFor(() =>
        expect(screen.getByRole('status', { name: 'path' })).toHaveTextContent(
          new RegExp(`^/organizations/${INSTALLATION}/${organization.name}$`),
        ),
      );
      expect(
        (await screen.findAllByRole('tab')).map(item => item.textContent),
      ).toEqual(['Members', 'Connectors', 'Egress']);
      // Nothing of the public namespace is read on the page any more.
      expect(
        callTool.mock.calls.filter(call =>
          JSON.stringify(call).includes('"public":true'),
        ),
      ).toEqual([]);
    },
  );
});
