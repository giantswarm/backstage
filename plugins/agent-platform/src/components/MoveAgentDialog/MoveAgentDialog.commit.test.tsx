import { analyticsApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  createFixtureDataSet,
  FIXTURE_MODEL_CONFIG,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- agent-manager is reached through the Muster API.
import {
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster';

import { AgentManagerClient } from '../../apis/AgentManagerClient';
import {
  AgentManagerFixtureState,
  ORGANIZATION_PULL_REQUEST_INSTALLATION,
  RETIRED_MODEL_CONFIG,
} from '../../apis/fixtures/agentManagerFixtureState';
import { agentManagerFixtureServer } from '../../apis/fixtures/mcpServers/agentManager';
import { musterApiOf } from '../../lib/__testUtils__/musterApiOf';
import { saveFixtureModel } from '../../lib/__testUtils__/saveFixtureModel';
import { MoveAgentDialog } from './MoveAgentDialog';

// The installation whose agent-manager opens pull requests.
const INSTALLATION = ORGANIZATION_PULL_REQUEST_INSTALLATION;
const NOW = Date.parse('2026-11-14T12:00:00Z');

describe('MoveAgentDialog', () => {
  it('says by pull request which model the agent runs on once it is merged', async () => {
    const data = createFixtureDataSet({ now: NOW });
    const state = new AgentManagerFixtureState(data, () => NOW);
    const fixture = musterApiOf(agentManagerFixtureServer(() => state));
    const client = new AgentManagerClient(fixture, INSTALLATION);
    // Applied from git (Missing from git): its writes go by pull request.
    // Its empty public namespace gets its first model, the default.
    const { name } = data.organizations.find(
      organization =>
        organization.installation === INSTALLATION &&
        organization.state === 'orphaned' &&
        organization.role === 'admin',
    )!;
    const listed = (await client.listOrganizations()).organizations.find(
      organization => organization.name === name,
    )!;
    await saveFixtureModel(client, state, INSTALLATION, {
      namespace: listed.publicNamespace!,
      organization: name,
      public: true,
      name: FIXTURE_MODEL_CONFIG,
      provider: 'OpenAI',
      model: 'gpt-5',
      requestId: 'request-model',
    });
    // Its failed agent runs on a model no namespace holds.
    const failed = state
      .listAgentsIn(INSTALLATION, listed.namespace!)
      .find(
        agent =>
          state.getAgent(INSTALLATION, listed.namespace!, agent.name)
            .modelConfig === RETIRED_MODEL_CONFIG,
      )!;
    const musterApi = {
      ...fixture,
      listInstallations: jest.fn(async () => ({
        installations: [{ name: INSTALLATION, requiresAuth: true }],
      })),
      listServers: jest.fn(async () => ({
        mcpServers: [{ name: 'agent-manager' }],
      })),
    } as unknown as MusterApi;
    await renderInTestApp(
      <TestApiProvider
        apis={[
          [musterApiRef, musterApi],
          [analyticsApiRef, mockApis.analytics()],
        ]}
      >
        <QueryClientProvider
          client={
            new QueryClient({
              defaultOptions: {
                queries: { retry: false },
                mutations: { retry: false },
              },
            })
          }
        >
          <MoveAgentDialog
            installation={INSTALLATION}
            organizationLabel={listed.displayName ?? name}
            target={{
              organization: name,
              name: failed.name,
              to: 'public',
              mode: 'commit',
              label: failed.displayName ?? failed.name,
            }}
            onClose={jest.fn()}
          />
        </QueryClientProvider>
      </TestApiProvider>,
    );
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(
      `Its model changes from ${RETIRED_MODEL_CONFIG} to ${FIXTURE_MODEL_CONFIG}`,
    );

    await userEvent
      .setup()
      .click(within(dialog).getByRole('button', { name: 'Make public' }));

    expect(
      await within(dialog).findByText(
        `Once the pull request is merged, it runs on ${FIXTURE_MODEL_CONFIG}.`,
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog)
        .getAllByRole('link')
        .some(link => link.getAttribute('href')?.includes('/pull/')),
    ).toBe(true);
  });
});
