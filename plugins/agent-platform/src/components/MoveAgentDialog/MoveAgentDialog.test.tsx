import { useState } from 'react';
import { analyticsApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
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
 * The dialog as the agent page holds it: Withdraw takes its target away, as
 * the page does when its move offer goes.
 */
function Harness({
  target,
  ...props
}: Omit<Parameters<typeof MoveAgentDialog>[0], 'target'> & {
  target: AgentMoveTarget;
}) {
  const [withdrawn, setWithdrawn] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setWithdrawn(true)}>
        Withdraw
      </button>
      <MoveAgentDialog {...props} target={withdrawn ? undefined : target} />
    </>
  );
}

/**
 * The dialog on the fixture agent-manager for an agent of the person's
 * organization they are an admin of, moving `to`. `holdMove`: the live move
 * waits until the test calls `answerMove`.
 */
async function renderDialog(
  to: 'public' | 'private',
  { holdMove = false }: { holdMove?: boolean } = {},
) {
  const data = createFixtureDataSet({ now: NOW });
  const state = new AgentManagerFixtureState(data, () => NOW);
  const fixture = musterApiOf(agentManagerFixtureServer(() => state));
  let answerMove = () => {};
  const held = new Promise<void>(resolve => {
    answerMove = resolve;
  });
  const callTool = jest.fn(
    (name: string, args: Record<string, unknown>, installation: string) =>
      holdMove && name === 'x_agent-manager_move_agent' && !args.dryRun
        ? held.then(() => fixture.callTool(name, args, installation))
        : fixture.callTool(name, args, installation),
  );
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
        <Harness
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
    answerMove,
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

  it('closes when the page takes the move away before it starts', async () => {
    const { callTool, onClose } = await renderDialog('public');
    await screen.findByRole('dialog');

    // Behind the modal, as the page's own reading changes.
    fireEvent.click(screen.getByText('Withdraw'));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(liveMoves(callTool)).toEqual([]);
  });

  it('finishes a move in progress when the page takes it away, and still says where it went', async () => {
    const { target, publicNamespace, onMoved, answerMove } = await renderDialog(
      'public',
      { holdMove: true },
    );
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(/Every other person’s sessions/);
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Move agent' }),
    );

    // Behind the modal, as the page's own reading changes.
    fireEvent.click(screen.getByText('Withdraw'));
    expect(screen.getByRole('dialog')).toHaveAccessibleName(
      `Move agent "${target.label}" to public?`,
    );
    answerMove();

    await waitFor(() =>
      expect(onMoved).toHaveBeenCalledWith(
        expect.objectContaining({
          to: expect.objectContaining({ namespace: publicNamespace }),
        }),
      ),
    );
  });
});
