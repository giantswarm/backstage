import { useState } from 'react';
import { analyticsApiRef, toastApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  createFixtureDataSet,
  FIXTURE_MODEL_CONFIG,
  type FixtureOrganization,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- agent-manager is reached through muster.
import {
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster';

import { AgentManagerClient } from '../../apis/AgentManagerClient';
import {
  AgentManagerFixtureState,
  RETIRED_MODEL_CONFIG,
} from '../../apis/fixtures/agentManagerFixtureState';
import { agentManagerFixtureServer } from '../../apis/fixtures/mcpServers/agentManager';
import { musterApiOf } from '../../lib/__testUtils__/musterApiOf';
import { saveFixtureModel } from '../../lib/__testUtils__/saveFixtureModel';
import type { ListedOrganization } from '../../lib/organizations';
import { MoveAgentDialog, type AgentMoveTarget } from './MoveAgentDialog';

const INSTALLATION = 'meadow';
const NOW = Date.parse('2026-11-14T12:00:00Z');

const analyticsApi = mockApis.analytics.mock();
/** The toasts the dialog posted: test apps collect them without showing them. */
let toasts = mockApis.toast();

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
 * waits until the test calls `answerMove`. `organizationState` takes the
 * admin's organization in that state; `prepare` writes what a test needs
 * through agent-manager's tools; `agentOf` picks the agent among those of
 * the namespace it moves from (the first otherwise).
 */
async function renderDialog(
  to: 'public' | 'private',
  {
    holdMove = false,
    organizationState,
    prepare,
    agentOf,
  }: {
    holdMove?: boolean;
    organizationState?: FixtureOrganization['state'];
    prepare?: (fixture: {
      client: AgentManagerClient;
      state: AgentManagerFixtureState;
      organization: ListedOrganization;
    }) => Promise<void>;
    agentOf?: (state: AgentManagerFixtureState, from: string) => string;
  } = {},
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
  const { organizations } = state.listOrganizations(INSTALLATION);
  const listed = organizationState
    ? organizations.find(
        organization =>
          organization.name ===
          data.organizations.find(
            candidate =>
              candidate.installation === INSTALLATION &&
              candidate.state === organizationState &&
              candidate.role === 'admin',
          )!.name,
      )!
    : organizations.find(
        organization =>
          organization.permissions.manage &&
          organization.namespace &&
          organization.publicNamespace &&
          state.listAgentsIn(INSTALLATION, organization.publicNamespace)
            .length > 0 &&
          !organization.deleting,
      )!;
  await prepare?.({
    client: new AgentManagerClient(fixture, INSTALLATION),
    state,
    organization: listed,
  });
  const namespace = listed.namespace!;
  const publicNamespace = listed.publicNamespace!;
  const from = to === 'public' ? namespace : publicNamespace;
  const agentName = agentOf?.(state, from);
  const agent = state
    .listAgentsIn(INSTALLATION, from)
    .find(candidate => !agentName || candidate.name === agentName)!;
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
        [toastApiRef, toasts],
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
    listed,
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
  toasts = mockApis.toast();
});

describe('MoveAgentDialog', () => {
  it('says what a move to public ends after its dry run, and Cancel moves nothing', async () => {
    const { callTool, target, namespace, onClose, onMoved, agentsIn } =
      await renderDialog('public');

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAccessibleName(`Make "${target.label}" public?`);
    expect(
      await within(dialog).findByText(
        /Every other person’s sessions with it end too/,
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        new RegExp(
          `Everyone on ${INSTALLATION} can then use it, each person as themselves`,
        ),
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
      within(dialog).getByRole('button', { name: 'Make public' }),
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

  it('limits a public agent to the organization again', async () => {
    const { target, namespace, onMoved, agentsIn, listed } =
      await renderDialog('private');
    const organizationLabel = listed.displayName ?? listed.name;
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAccessibleName(
      `Limit "${target.label}" to ${organizationLabel}?`,
    );
    expect(
      await within(dialog).findByText(
        `Only the members of ${organizationLabel} can then use it.`,
      ),
    ).toBeInTheDocument();

    await userEvent.click(
      within(dialog).getByRole('button', {
        name: `Limit to ${organizationLabel}`,
      }),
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
      within(dialog).getByRole('button', { name: 'Make public' }),
    );

    // Behind the modal, as the page's own reading changes.
    fireEvent.click(screen.getByText('Withdraw'));
    expect(screen.getByRole('dialog')).toHaveAccessibleName(
      `Make "${target.label}" public?`,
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

  it('names the model change before a move to public, and the model the agent then runs on', async () => {
    const { state, target, publicNamespace, agentsIn } = await renderDialog(
      'public',
      {
        // The data set's failed agent runs on a model no namespace holds.
        agentOf: (fixtureState, from) =>
          fixtureState
            .listAgentsIn(INSTALLATION, from)
            .find(
              listed =>
                fixtureState.getAgent(INSTALLATION, from, listed.name)
                  .modelConfig === RETIRED_MODEL_CONFIG,
            )!.name,
      },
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
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Make public' }),
    );

    await waitFor(() =>
      expect(agentsIn(publicNamespace)).toContain(target.name),
    );
    expect(
      state.getAgent(INSTALLATION, publicNamespace, target.name).modelConfig,
    ).toBe(FIXTURE_MODEL_CONFIG);
    await waitFor(() =>
      expect(toasts.getToasts()).toContainEqual(
        expect.objectContaining({
          title: `Made ${target.label} public`,
          description: `It now runs on ${FIXTURE_MODEL_CONFIG}.`,
        }),
      ),
    );
  });

  it('names the model change before a move back to the organization', async () => {
    const { listed } = await renderDialog('private', {
      prepare: async ({ client, state, organization }) => {
        // A public model the organization namespace lacks, and an agent on it.
        await saveFixtureModel(client, state, INSTALLATION, {
          namespace: organization.publicNamespace!,
          organization: organization.name,
          public: true,
          name: 'public-sonnet',
          provider: 'OpenAI',
          model: 'gpt-5',
          requestId: 'request-public-sonnet',
        });
        await client.createAgent({
          namespace: organization.publicNamespace!,
          name: 'public-helper',
          displayName: 'Public helper',
          description: 'Runs on the public model.',
          modelConfig: 'public-sonnet',
          toolset: ['preset:read-only'],
        });
      },
      agentOf: () => 'public-helper',
    });
    const label = listed.displayName ?? listed.name;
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

  it('says why a move is refused where the target has no model to switch to, and offers no Make public', async () => {
    // Missing from git: its public namespace has no model at all.
    const { callTool, target, namespace, onClose, agentsIn } =
      await renderDialog('public', {
        organizationState: 'orphaned',
        agentOf: (fixtureState, from) =>
          fixtureState
            .listAgentsIn(INSTALLATION, from)
            .find(
              listed =>
                fixtureState.getAgent(INSTALLATION, from, listed.name)
                  .modelConfig === FIXTURE_MODEL_CONFIG,
            )!.name,
      });
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText(
        `Nothing was moved. It runs on ${FIXTURE_MODEL_CONFIG}, and there is no public model yet to switch it to. Add a public model under Customize → Models, then try again.`,
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Make public' }),
    ).toBeDisabled();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    );

    expect(onClose).toHaveBeenCalled();
    expect(liveMoves(callTool)).toEqual([]);
    expect(agentsIn(namespace)).toContain(target.name);
  });
});
