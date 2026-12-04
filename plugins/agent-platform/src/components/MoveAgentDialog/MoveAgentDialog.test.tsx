import { analyticsApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createFixtureDataSet } from '@giantswarm/backstage-plugin-gs-common/fixtures';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- agent-manager is reached through muster.
import {
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster';

import { AgentManagerFixtureState } from '../../apis/fixtures/agentManagerFixtureState';
import { agentManagerFixtureServer } from '../../apis/fixtures/mcpServers/agentManager';
import { musterApiOf } from '../../lib/__testUtils__/musterApiOf';
import { MoveAgentDialog, type AgentMoveTarget } from './MoveAgentDialog';

const INSTALLATION = 'meadow';
const NOW = Date.parse('2026-11-14T12:00:00Z');

const analyticsApi = mockApis.analytics.mock();

/**
 * The dialog on the fixture agent-manager for an agent of the person's
 * organization they are an admin of, moving `to`.
 */
async function renderDialog(to: 'public' | 'private') {
  const data = createFixtureDataSet({ now: NOW });
  const state = new AgentManagerFixtureState(data, () => NOW);
  const fixture = musterApiOf(agentManagerFixtureServer(() => state));
  const callTool = jest.fn(fixture.callTool);
  const musterApi = { ...fixture, callTool } as unknown as MusterApi;
  const listed = state
    .listOrganizations(INSTALLATION)
    .organizations.find(
      organization =>
        organization.permissions.manage &&
        organization.namespace &&
        organization.publicNamespace &&
        state.listAgentsIn(INSTALLATION, organization.publicNamespace).length >
          0 &&
        !organization.deleting,
    )!;
  const namespace = listed.namespace!;
  const publicNamespace = listed.publicNamespace!;
  const [agent] = state.listAgentsIn(
    INSTALLATION,
    to === 'public' ? namespace : publicNamespace,
  );
  const target: AgentMoveTarget = {
    organization: listed.name,
    name: agent.name,
    to,
    label: agent.displayName ?? agent.name,
  };
  const onClose = jest.fn();
  const onMoved = jest.fn();
  await renderInTestApp(
    <TestApiProvider
      apis={[
        [musterApiRef, musterApi],
        [analyticsApiRef, analyticsApi],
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
          organizationLabel={listed.displayName ?? listed.name}
          target={target}
          onClose={onClose}
          onMoved={onMoved}
        />
      </QueryClientProvider>
    </TestApiProvider>,
  );
  return {
    state,
    callTool,
    target,
    namespace,
    publicNamespace,
    onClose,
    onMoved,
    agentsIn: (where: string) =>
      state
        .listAgentsIn(INSTALLATION, where)
        .map(listedAgent => listedAgent.name),
  };
}

const liveMoves = (callTool: jest.Mock) =>
  callTool.mock.calls.filter(
    ([name, args]) => name === 'x_agent-manager_move_agent' && !args.dryRun,
  );

beforeEach(() => {
  analyticsApi.captureEvent.mockClear();
});

describe('MoveAgentDialog', () => {
  it('says what a move to public ends after its dry run, and Cancel moves nothing', async () => {
    const { callTool, target, namespace, onClose, onMoved, agentsIn } =
      await renderDialog('public');

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAccessibleName(
      `Move agent "${target.label}" to public?`,
    );
    expect(
      await within(dialog).findByText(
        /Every other person’s sessions with it end too/,
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        new RegExp(`Everyone on ${INSTALLATION} can then find and run it`),
      ),
    ).toBeInTheDocument();

    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    );

    expect(onClose).toHaveBeenCalled();
    expect(onMoved).not.toHaveBeenCalled();
    expect(liveMoves(callTool)).toEqual([]);
    expect(agentsIn(namespace)).toContain(target.name);
  });

  it('moves the agent to public, and says where it went', async () => {
    const { target, namespace, publicNamespace, onMoved, agentsIn } =
      await renderDialog('public');
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(/Every other person’s sessions/);

    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Move agent' }),
    );

    await waitFor(() =>
      expect(onMoved).toHaveBeenCalledWith(
        expect.objectContaining({
          name: target.name,
          to: expect.objectContaining({ namespace: publicNamespace }),
        }),
      ),
    );
    expect(agentsIn(publicNamespace)).toContain(target.name);
    expect(agentsIn(namespace)).not.toContain(target.name);
    expect(analyticsApi.captureEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'AgentPlatform.agentMoved',
        attributes: { to: 'public', mode: 'apply' },
      }),
    );
  });

  it('moves a public agent back to the organization', async () => {
    const { target, namespace, onMoved, agentsIn } =
      await renderDialog('private');
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText(/Only the members of .* can then run it/),
    ).toBeInTheDocument();

    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Move agent' }),
    );

    await waitFor(() =>
      expect(onMoved).toHaveBeenCalledWith(
        expect.objectContaining({
          to: expect.objectContaining({ namespace }),
        }),
      ),
    );
    expect(agentsIn(namespace)).toContain(target.name);
  });
});
