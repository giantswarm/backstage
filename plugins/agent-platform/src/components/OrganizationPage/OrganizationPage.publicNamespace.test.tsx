import { Route, Routes, useLocation } from 'react-router-dom';
import { analyticsApiRef, toastApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  kubernetesApiRef,
  type KubernetesApi,
} from '@backstage/plugin-kubernetes-react';
import {
  createFixtureDataSet,
  FIXTURE_MODEL_CONFIG,
  type FixtureOrganization,
  type OrganizationRole,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- Organization requests use the Muster API.
import {
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster';
import { PageHeaderActionsProvider } from '@giantswarm/backstage-plugin-ui-react';
import { mockPhoneLayout } from '@giantswarm/backstage-plugin-ui-react/testUtils';

import { AgentManagerClient } from '../../apis/AgentManagerClient';
import {
  AgentManagerFixtureState,
  RETIRED_MODEL_CONFIG,
} from '../../apis/fixtures/agentManagerFixtureState';
import { agentManagerFixtureServer } from '../../apis/fixtures/mcpServers/agentManager';
import { musterApiOf } from '../../lib/__testUtils__/musterApiOf';
import { saveFixtureModel } from '../../lib/__testUtils__/saveFixtureModel';
import type { ListedOrganization } from '../../lib/organizations';
import { publicAgentTargetOf } from '../../lib/publicNamespaces';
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
  const target = publicAgentTargetOf(location.state);
  return (
    <div data-testid="location">
      {location.pathname}
      {target ? ` public=${target.organization}/${target.namespace}` : ''}
    </div>
  );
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
            <Route path="/customize/agents/new" element={<LocationProbe />} />
            <Route
              path="/organizations/:installation/:name/*"
              element={
                <OrganizationPage
                  installation={INSTALLATION}
                  name={organization.name}
                />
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
    agentsIn: (namespace: string) =>
      state.listAgentsIn(INSTALLATION, namespace).map(agent => agent.name),
  };
}

/** A section of the page, by its heading. */
async function section(name: string) {
  return (await screen.findByRole('region', { name })) as HTMLElement;
}

beforeEach(() => {
  analyticsApi.captureEvent.mockClear();
  toasts = mockApis.toast();
});

describe("OrganizationPage: the organization's public namespace", () => {
  it("shows an admin the public agents with the Public badge, apart from the organization's own", async () => {
    const { agentsIn, namespace, publicNamespace } = await renderPage(
      'admin',
      '/agents',
    );

    const own = await section('Organization agents');
    const shared = await section('Public agents');
    const [ownAgent] = agentsIn(namespace);
    expect(await within(own).findByText(ownAgent)).toBeInTheDocument();
    expect(within(own).queryByText('Public')).toBeNull();
    expect(await within(shared).findByText('Triage desk')).toBeInTheDocument();
    expect(within(shared).getByText('Public')).toBeInTheDocument();
    expect(within(shared).queryByText(ownAgent)).toBeNull();
    expect(agentsIn(publicNamespace)).toEqual(['triage-desk']);
  });

  it('leaves the description out at phone width, and says under the name where an agent is on its way', async () => {
    const layout = mockPhoneLayout();
    try {
      const { state, namespace } = await renderPage('admin', '/agents');
      const own = await section('Organization agents');
      await within(own).findAllByRole('button', { name: /^Move to public: / });

      expect(
        within(own).queryByRole('columnheader', { name: 'Description' }),
      ).toBeNull();
      // The data set's agent whose release has not rendered it yet.
      const pending = state
        .listAgentsIn(INSTALLATION, namespace)
        .filter(agent => agent.exists === false);
      expect(pending).not.toHaveLength(0);
      expect(within(own).getAllByText('Not running yet')).toHaveLength(
        pending.length,
      );
    } finally {
      layout.restore();
    }
  });

  it('shows a person who is no admin no public agents, no move and no public model', async () => {
    const { callTool } = await renderPage('user', '/agents');

    await section('Organization agents');
    expect(await screen.findAllByRole('row')).not.toHaveLength(0);
    expect(screen.queryByRole('region', { name: 'Public agents' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: /^Move to public/ }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'New public agent' }),
    ).toBeNull();

    await userEvent.setup().click(screen.getByRole('tab', { name: 'Models' }));
    await section('Models');
    expect(screen.queryByRole('region', { name: 'Public models' })).toBeNull();
    expect(screen.queryByText('No public model yet')).toBeNull();
    // Nothing of the public namespace is read for them.
    expect(
      callTool.mock.calls.filter(
        ([name, args]) =>
          (name === 'x_agent-manager_list_model_configs' ||
            name === 'x_agent-manager_list_agents') &&
          args.organization !== undefined &&
          args.public === true,
      ),
    ).toEqual([]);
  });

  it('moves an agent to the public namespace after its dry run, and Cancel moves nothing', async () => {
    const user = userEvent.setup();
    const { data, state, callTool, agentsIn, namespace, publicNamespace } =
      await renderPage('admin', '/agents');
    const sessionsOf = (name: string) =>
      data.sessions.filter(
        session =>
          session.installation === INSTALLATION &&
          session.agent.namespace === namespace &&
          session.agent.name === name,
      );
    // One that runs on the model the public namespace holds too, with the
    // most sessions of the person's.
    const [first] = state
      .listAgentsIn(INSTALLATION, namespace)
      .filter(
        listed =>
          state.getAgent(INSTALLATION, namespace, listed.name).modelConfig ===
          'default',
      )
      .sort((a, b) => sessionsOf(b.name).length - sessionsOf(a.name).length);
    const sessions = sessionsOf(first.name);
    expect(sessions.length).toBeGreaterThan(1);
    const agent = first.name;
    const label = first.displayName ?? agent;
    const own = await section('Organization agents');
    const moveOf = async () =>
      within(own).findByRole('button', { name: `Move to public: ${label}` });

    await user.click(await moveOf());
    let dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText(
        /Every other person’s sessions with it end too/,
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(`Your ${sessions.length} sessions with it end.`),
    ).toBeInTheDocument();
    // Each of them by its name and state, before anything moves.
    for (const session of sessions) {
      expect(
        within(dialog).getByText(`${session.title} (${session.state})`),
      ).toBeInTheDocument();
    }
    expect(
      within(dialog).getByText(/Everyone on meadow can then find and run it/),
    ).toBeInTheDocument();
    // The public namespace holds its model: no word of a model change.
    expect(within(dialog).queryByText(/^Its model changes/)).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(
      callTool.mock.calls.filter(
        ([name, args]) => name === 'x_agent-manager_move_agent' && !args.dryRun,
      ),
    ).toEqual([]);
    expect(agentsIn(namespace)).toContain(agent);

    await user.click(await moveOf());
    dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(/Every other person’s sessions/);
    await user.click(
      within(dialog).getByRole('button', { name: 'Move agent' }),
    );

    await waitFor(() => expect(agentsIn(publicNamespace)).toContain(agent));
    expect(agentsIn(namespace)).not.toContain(agent);
    const shared = await section('Public agents');
    expect(await within(shared).findByText(label)).toBeInTheDocument();
    await waitFor(() => expect(within(own).queryByText(label)).toBeNull());
    expect(analyticsApi.captureEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'AgentPlatform.agentMoved',
        attributes: { to: 'public', mode: 'apply' },
      }),
    );
  });

  it('names the model change before a move to public, and the model the agent then runs on', async () => {
    const user = userEvent.setup();
    const { state, agentsIn, namespace, publicNamespace } = await renderPage(
      'admin',
      '/agents',
    );
    // The data set's failed agent runs on a model no namespace holds.
    const failed = state
      .listAgentsIn(INSTALLATION, namespace)
      .find(
        listed =>
          state.getAgent(INSTALLATION, namespace, listed.name).modelConfig ===
          RETIRED_MODEL_CONFIG,
      )!;
    const label = failed.displayName ?? failed.name;

    await user.click(
      await within(await section('Organization agents')).findByRole('button', {
        name: `Move to public: ${label}`,
      }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText(
        `Its model changes from ${RETIRED_MODEL_CONFIG} to ${FIXTURE_MODEL_CONFIG}`,
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        `There is no public model named ${RETIRED_MODEL_CONFIG}, so the move switches it to ${FIXTURE_MODEL_CONFIG}, the default public model.`,
      ),
    ).toBeInTheDocument();
    // agent-manager's note that says the same is not listed again.
    expect(
      within(dialog).queryByText(/does not exist in namespace/),
    ).toBeNull();
    await user.click(
      within(dialog).getByRole('button', { name: 'Move agent' }),
    );

    await waitFor(() =>
      expect(agentsIn(publicNamespace)).toContain(failed.name),
    );
    expect(
      state.getAgent(INSTALLATION, publicNamespace, failed.name).modelConfig,
    ).toBe(FIXTURE_MODEL_CONFIG);
    expect(toasts.getToasts()).toContainEqual(
      expect.objectContaining({
        title: `Moved ${label} to public`,
        description: `It now runs on ${FIXTURE_MODEL_CONFIG}.`,
      }),
    );
  });

  it('names the model change before a move back to the organization', async () => {
    const user = userEvent.setup();
    const { organization } = await renderPage(
      'admin',
      '/agents',
      'ready',
      async ({ client, state, organization: listed }) => {
        // A public model the organization namespace lacks, and an agent on it.
        await saveFixtureModel(client, state, INSTALLATION, {
          namespace: listed.publicNamespace!,
          organization: listed.name,
          public: true,
          name: 'public-sonnet',
          provider: 'OpenAI',
          model: 'gpt-5',
          requestId: 'request-public-sonnet',
        });
        await client.createAgent({
          namespace: listed.publicNamespace!,
          name: 'public-helper',
          displayName: 'Public helper',
          description: 'Runs on the public model.',
          modelConfig: 'public-sonnet',
          toolset: ['preset:read-only'],
        });
      },
    );
    const label = organization.displayName;

    await user.click(
      await within(await section('Public agents')).findByRole('button', {
        name: `Move to ${label}: Public helper`,
      }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText(
        `Its model changes from public-sonnet to ${FIXTURE_MODEL_CONFIG}`,
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        `${label} has no model named public-sonnet, so the move switches it to ${FIXTURE_MODEL_CONFIG}, the default model of ${label}.`,
      ),
    ).toBeInTheDocument();
  });

  it('says why a move is refused where the target has no model to switch to, and offers no Move agent', async () => {
    const user = userEvent.setup();
    // Missing from git: its public namespace has no model at all.
    const { state, callTool, agentsIn, namespace } = await renderPage(
      'admin',
      '/agents',
      'orphaned',
    );
    const agent = state
      .listAgentsIn(INSTALLATION, namespace)
      .find(
        listed =>
          state.getAgent(INSTALLATION, namespace, listed.name).modelConfig ===
          FIXTURE_MODEL_CONFIG,
      )!;
    const label = agent.displayName ?? agent.name;

    await user.click(
      await within(await section('Organization agents')).findByRole('button', {
        name: `Move to public: ${label}`,
      }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText(
        `Nothing was moved. It runs on ${FIXTURE_MODEL_CONFIG}, and there is no public model yet to switch it to. Add a public model on the Models tab, then try again.`,
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Move agent' }),
    ).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(
      callTool.mock.calls.filter(
        ([name, args]) => name === 'x_agent-manager_move_agent' && !args.dryRun,
      ),
    ).toEqual([]);
    expect(agentsIn(namespace)).toContain(agent.name);
  });

  it('moves a public agent back to the organization', async () => {
    const user = userEvent.setup();
    const { agentsIn, namespace, publicNamespace } = await renderPage(
      'admin',
      '/agents',
    );
    const shared = await section('Public agents');

    await user.click(
      await within(shared).findByRole('button', { name: /: Triage desk$/ }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText(/Only the members of .* can then run it/),
    ).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole('button', { name: 'Move agent' }),
    );

    await waitFor(() => expect(agentsIn(namespace)).toContain('triage-desk'));
    expect(agentsIn(publicNamespace)).toEqual([]);
    const own = await section('Organization agents');
    expect(await within(own).findByText('Triage desk')).toBeInTheDocument();
    expect(
      await within(shared).findByText(/shares no agent yet/),
    ).toBeInTheDocument();
  });

  it('shows the public model with its badge, linked to its page, and adds one there with public', async () => {
    const user = userEvent.setup();
    const { callTool, organization, publicNamespace } = await renderPage(
      'admin',
      '/models',
    );
    const shared = await section('Public models');
    // Its own page, where an admin edits it, makes it the default or
    // deletes it.
    expect(
      await within(shared).findByRole('link', { name: 'default' }),
    ).toHaveAttribute(
      'href',
      `/customize/models/${INSTALLATION}/${publicNamespace}/default`,
    );
    expect(
      within(within(shared).getByRole('row', { name: /^default/ })).getByText(
        'Public',
      ),
    ).toBeInTheDocument();

    await user.click(within(shared).getByRole('button', { name: 'Add model' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Add a public model',
    });
    await user.type(within(dialog).getByLabelText(/^Name/), 'Public Sonnet');
    await user.type(
      within(dialog).getByLabelText(/^Model/),
      'claude-sonnet-4-6',
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Continue to the key' }),
    );

    expect(await screen.findByTestId('location')).toHaveTextContent(
      `/customize/models/credentials/${INSTALLATION}/${publicNamespace}/`,
    );
    expect(callTool).toHaveBeenCalledWith(
      'x_agent-manager_set_organization_model',
      expect.objectContaining({
        organization: organization.name,
        public: true,
        name: 'public-sonnet',
      }),
      INSTALLATION,
      expect.anything(),
    );
  });

  it('holds New public agent while the empty public namespace has no model, and says why', async () => {
    // Missing from git: still its admins' to change; its public namespace
    // holds nothing yet.
    await renderPage('admin', '/agents', 'orphaned');
    const shared = await section('Public agents');

    expect(
      await within(shared).findByText(/shares no agent yet/),
    ).toBeInTheDocument();
    const create = within(shared).getByRole('button', {
      name: 'New public agent',
    });
    await waitFor(() =>
      expect(create).toHaveAccessibleDescription(
        'Add a public model on the Models tab first: public agents run on it.',
      ),
    );
    expect(create).toBeDisabled();
  });

  it('opens the New agent form for the public namespace', async () => {
    const user = userEvent.setup();
    const { organization, publicNamespace } = await renderPage(
      'admin',
      '/agents',
    );
    const create = await within(await section('Public agents')).findByRole(
      'button',
      { name: 'New public agent' },
    );
    await waitFor(() => expect(create).toBeEnabled());

    await user.click(create);

    expect(await screen.findByTestId('location')).toHaveTextContent(
      `/customize/agents/new public=${organization.name}/${publicNamespace}`,
    );
  });
});
