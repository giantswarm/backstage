import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  declaredStyle,
  mockDesktopLayout,
  mockPhoneLayout,
  type MockedLayout,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';
import type { AgentRow } from '../AgentsDataProvider';
import {
  AgentManagerNotConnectedError,
  classifyAgentManagerError,
} from '../../lib/agentManager';
import { MusterUnauthorizedError } from '@giantswarm/backstage-plugin-muster-react';
import { MESSAGE_TEXT_MAX_LENGTH } from '../SessionComposer';
import { mockImageEncoding, pngFile } from '../../lib/__fixtures__/images';
import {
  agentOptionLabel,
  isStartableAgent,
  modelWarningFor,
  NewSessionComposer,
} from './NewSessionComposer';

const mockBuildAvatarUrl = jest.fn(
  (installation: string, name: string) =>
    `https://avatars.${installation}.example/v1/48/${name}.png`,
);
jest.mock('../../hooks/useAgentAvatarUrl', () => ({
  useAgentAvatarUrl: () => mockBuildAvatarUrl,
}));

const onStart = jest.fn();

function agentRow(overrides: Partial<AgentRow> = {}): AgentRow {
  return {
    id: 'gazelle/kagent/sre-agent',
    installation: 'gazelle',
    namespace: 'kagent',
    name: 'SRE Agent',
    technicalName: 'sre-agent',
    description: 'Investigates incidents',
    tags: [],
    skillCount: 3,
    readiness: 'ready',
    ...overrides,
  };
}

const sre = agentRow();
const platform = agentRow({
  id: 'golem/kagent/platform-agent',
  installation: 'golem',
  name: 'Platform Agent',
  technicalName: 'platform-agent',
  description: 'Answers platform questions',
});
const broken = agentRow({
  id: 'gazelle/kagent/broken-agent',
  name: 'Broken Agent',
  technicalName: 'broken-agent',
  readiness: 'notReady',
  readinessMessage: '0/1 pods are ready',
});
// A second ready agent on gazelle, so a test can exercise a real choice without
// dragging in a second installation's group heading.
const issues = agentRow({
  id: 'gazelle/kagent/issue-tracker',
  name: 'Issue Tracker',
  technicalName: 'issue-tracker',
  description: 'Manages GitHub issues',
});

function renderComposer(
  props: Partial<Parameters<typeof NewSessionComposer>[0]> = {},
) {
  return render(
    <NewSessionComposer
      agents={[sre]}
      isStarting={false}
      onStart={onStart}
      {...props}
    />,
  );
}

const field = () => screen.getByRole('textbox', { name: 'Prompt' });
const startButton = () => screen.getByRole('button', { name: 'Start' });
const agentPicker = () => screen.getByRole('button', { name: /Agent/ });
/** A sole agent, named rather than offered. */
const fixedAgent = () => screen.getByRole('group', { name: 'Agent' });

beforeEach(() => {
  onStart.mockReset();
});

jest.mock('@giantswarm/backstage-plugin-muster-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-muster-react'),
  // Its `onSignedIn` stands for muster reporting the sign-in landed: made
  // in this tab, or in another one.
  ServerSignIn: ({
    onSignedIn,
  }: {
    onSignedIn?: (signedIn: { here: boolean }) => void;
  }) => (
    <div data-testid="server-sign-in">
      {onSignedIn && (
        <>
          <button type="button" onClick={() => onSignedIn({ here: true })}>
            Sign-in lands
          </button>
          <button type="button" onClick={() => onSignedIn({ here: false })}>
            Sign-in lands in another tab
          </button>
        </>
      )}
    </div>
  ),
  useConnectorLabel: (_installation: string, name: string) =>
    name === 'agent-manager' ? 'Agent Manager' : name,
}));

describe('NewSessionComposer', () => {
  describe('collapsing', () => {
    it('shows the agent picker and Start before it is focused', () => {
      renderComposer({ collapsible: true });

      expect(startButton()).toBeInTheDocument();
      expect(fixedAgent()).toBeInTheDocument();
    });

    it('shows a prompt it starts with whole', () => {
      renderComposer({ collapsible: true, initialPrompt: 'Kept from before' });

      expect(field()).toHaveValue('Kept from before');
      expect(field()).toHaveAttribute('rows', '3');
    });

    it('shows a single line until focused, then grows', async () => {
      renderComposer({ collapsible: true });
      expect(field()).toHaveAttribute('rows', '1');

      await userEvent.click(field());

      expect(field()).toHaveAttribute('rows', '3');
    });

    it('stays grown after losing focus', async () => {
      // One-way on purpose: shrinking on blur would move the controls under
      // the cursor, which reads as a glitch.
      renderComposer({ collapsible: true });

      await userEvent.click(field());
      await userEvent.tab();

      expect(field()).toHaveAttribute('rows', '3');
    });

    it('starts grown when not collapsible, as the dialog uses it', () => {
      renderComposer();

      expect(field()).toHaveAttribute('rows', '3');
    });
  });

  describe('where the picker sits', () => {
    const follows = (first: Element, second: Element) =>
      Boolean(
        first.compareDocumentPosition(second) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      );

    it('puts the picker in the controls row under the text by default', () => {
      renderComposer({
        agents: [sre, issues],
        pickerLabel: () => 'Select agent',
      });

      expect(follows(field(), agentPicker())).toBe(true);
      // The label belongs to the picker-first row only.
      expect(screen.queryByText('Select agent')).not.toBeInTheDocument();
    });

    it('heads the box with the picker and its label when placed on top', async () => {
      renderComposer({
        agents: [sre, issues],
        pickerPlacement: 'top',
        pickerLabel: () => 'Select agent',
        renderPickerAccessory: agent =>
          agent ? null : <span>Required to start</span>,
      });

      const label = screen.getByText('Select agent');
      expect(follows(label, agentPicker())).toBe(true);
      expect(follows(agentPicker(), field())).toBe(true);
      expect(
        follows(agentPicker(), screen.getByText('Required to start')),
      ).toBe(true);
      // Start stays at the bottom, after the text.
      expect(follows(field(), startButton())).toBe(true);

      await userEvent.click(agentPicker());
      await userEvent.click(screen.getByRole('option', { name: /SRE Agent/ }));

      expect(screen.getByText('Select agent')).toBeInTheDocument();
      expect(screen.queryByText('Required to start')).not.toBeInTheDocument();
    });
  });

  describe('what makes Start available', () => {
    it('is disabled with no prompt, even with an agent selected', () => {
      renderComposer({ defaultAgent: sre });

      expect(startButton()).toBeDisabled();
    });

    it('says an agent is missing rather than starting without one', async () => {
      // Unlike the prototype there is no canonical default agent, and a wrong
      // guess starts a paid turn against something that can act on a cluster.
      // But a refusal has to be said: Start stays pressable, and pressing it
      // names the gap and moves focus to the picker.
      // Two agents, because a sole agent is preselected — see the picker tests.
      renderComposer({ agents: [sre, issues] });

      await userEvent.type(field(), 'why is the ingress failing?');
      expect(startButton()).toBeEnabled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      await userEvent.click(startButton());

      expect(onStart).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Choose an agent to start.',
      );
      expect(agentPicker()).toHaveFocus();
    });

    it('says an agent is missing on Enter too', async () => {
      renderComposer({ agents: [sre, issues] });

      await userEvent.type(field(), 'why is the ingress failing?{Enter}');

      expect(onStart).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Choose an agent to start.',
      );
    });

    it('drops the message once a late default is adopted', async () => {
      // The remembered agent can arrive after the user has already pressed
      // Enter; adopting it is not a pick, but it answers the message all the same.
      const { rerender } = renderComposer({ agents: [sre, issues] });

      await userEvent.type(field(), 'check{Enter}');
      expect(screen.getByRole('alert')).toBeInTheDocument();

      rerender(
        <NewSessionComposer
          agents={[sre, issues]}
          defaultAgent={issues}
          isStarting={false}
          onStart={onStart}
        />,
      );

      expect(agentPicker()).toHaveTextContent('Issue Tracker');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('keeps the agent shown while the person types when another default arrives', async () => {
      const { rerender } = renderComposer({
        agents: [sre, issues],
        defaultAgent: sre,
      });

      await userEvent.type(field(), 'check');
      rerender(
        <NewSessionComposer
          agents={[sre, issues]}
          defaultAgent={issues}
          isStarting={false}
          onStart={onStart}
        />,
      );

      expect(agentPicker()).toHaveTextContent('SRE Agent');
    });

    it('drops the message once an agent is chosen', async () => {
      renderComposer({ agents: [sre, issues] });

      await userEvent.type(field(), 'check{Enter}');
      await userEvent.click(agentPicker());
      await userEvent.click(
        screen.getByRole('option', { name: /Issue Tracker/ }),
      );

      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('is disabled for a prompt of pure whitespace', async () => {
      renderComposer({ defaultAgent: sre });

      await userEvent.type(field(), '   ');

      expect(startButton()).toBeDisabled();
    });

    it('is enabled once both are in hand', async () => {
      renderComposer({ defaultAgent: sre });

      await userEvent.type(field(), 'why is the ingress failing?');

      expect(startButton()).toBeEnabled();
    });

    it('is disabled while a create is in flight', () => {
      renderComposer({ defaultAgent: sre, isStarting: true });

      // Pending, react-aria names the button "Start Loading".
      expect(screen.getByRole('button', { name: /^Start\b/ })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
    });
  });

  describe('submitting', () => {
    it('hands over the chosen agent and the trimmed prompt', async () => {
      renderComposer({ defaultAgent: sre });

      await userEvent.type(field(), '  why is the ingress failing?  ');
      await userEvent.click(startButton());

      expect(onStart).toHaveBeenCalledWith(
        sre,
        'why is the ingress failing?',
        [],
        undefined,
        undefined,
      );
    });

    it('starts on Enter', async () => {
      renderComposer({ defaultAgent: sre });

      await userEvent.type(field(), 'check the cluster{Enter}');

      expect(onStart).toHaveBeenCalledWith(
        sre,
        'check the cluster',
        [],
        undefined,
        undefined,
      );
    });

    it('still starts on Cmd/Ctrl+Enter, the key it used to be', async () => {
      renderComposer({ defaultAgent: sre });

      await userEvent.type(field(), 'check the cluster');
      await userEvent.keyboard('{Meta>}{Enter}{/Meta}');

      expect(onStart).toHaveBeenCalledWith(
        sre,
        'check the cluster',
        [],
        undefined,
        undefined,
      );
    });

    it('breaks the line on Shift+Enter', async () => {
      renderComposer({ defaultAgent: sre });

      await userEvent.type(field(), 'line one{Shift>}{Enter}{/Shift}line two');

      expect(onStart).not.toHaveBeenCalled();
      expect(field()).toHaveValue('line one\nline two');
    });

    it('does nothing on Enter without an agent to start — no newline either', async () => {
      // Two agents and no default, so nothing is preselected.
      renderComposer({ agents: [sre, issues] });

      await userEvent.type(field(), 'check the cluster{Enter}');

      expect(onStart).not.toHaveBeenCalled();
      expect(field()).toHaveValue('check the cluster');
    });

    it('keeps the prompt after submitting, so a failed create does not lose it', async () => {
      // The caller clears it by navigating away once the session exists.
      renderComposer({ defaultAgent: sre });

      await userEvent.type(field(), 'check the cluster');
      await userEvent.click(startButton());

      expect(field()).toHaveValue('check the cluster');
    });

    it('refuses a prompt over the message limit and says how long it is', async () => {
      renderComposer({ defaultAgent: sre });

      await userEvent.click(field());
      // Typing 32k characters is far too slow; paste instead.
      await userEvent.paste('x'.repeat(MESSAGE_TEXT_MAX_LENGTH + 1));

      expect(startButton()).toBeDisabled();
      expect(
        screen.getByText(
          `That prompt is ${MESSAGE_TEXT_MAX_LENGTH + 1} characters; the limit is ${MESSAGE_TEXT_MAX_LENGTH}.`,
        ),
      ).toBeInTheDocument();
    });
  });

  describe('the agent picker', () => {
    it('preselects the default agent', () => {
      renderComposer({ agents: [sre, platform], defaultAgent: platform });

      expect(agentPicker()).toHaveTextContent('Platform Agent');
    });

    it('asks for a choice when there is no default', () => {
      renderComposer({ agents: [sre, platform] });

      expect(agentPicker()).toHaveTextContent('Select an agent');
    });

    it('ignores a default that is not on offer', async () => {
      // A remembered agent can have been deleted, stopped being ready, or simply
      // not have arrived yet from a slower installation.
      renderComposer({ agents: [sre, issues], defaultAgent: platform });

      await userEvent.type(field(), 'check');
      await userEvent.click(startButton());

      expect(agentPicker()).toHaveTextContent('Select an agent');
      expect(onStart).not.toHaveBeenCalled();
    });

    it('falls back to a sole agent when the default is not on offer', async () => {
      // Otherwise this is a dead end: one agent available, none selected, and
      // nothing to choose.
      renderComposer({ agents: [sre], defaultAgent: platform });

      await userEvent.type(field(), 'check');

      expect(fixedAgent()).toHaveTextContent('SRE Agent');
      expect(startButton()).toBeEnabled();
    });

    it('bounds a description to one short line', async () => {
      // Descriptions are free text and a couple on gazelle run to several
      // sentences, which would push the other options off the screen.
      const chatty = agentRow({
        id: 'gazelle/kagent/chatty-agent',
        name: 'Chatty Agent',
        technicalName: 'chatty-agent',
        description: `First sentence.\nSecond one, at length: ${'x'.repeat(400)}`,
      });
      renderComposer({ agents: [sre, chatty] });

      await userEvent.click(agentPicker());

      const option = screen.getByRole('option', { name: /Chatty Agent/ });
      const description = option.textContent ?? '';
      expect(description.length).toBeLessThan(160);
      expect(description).not.toContain('\n');
      expect(description).toContain('…');
    });

    describe('a default that resolves after mount', () => {
      // The fleet-wide list resolves progressively: `useAgents().isLoading` goes
      // false as soon as the *first* installation answers, so a remembered agent on
      // a slower installation is routinely absent when the composer mounts.
      function rerenderWith(
        rerender: ReturnType<typeof renderComposer>['rerender'],
        props: Partial<Parameters<typeof NewSessionComposer>[0]>,
      ) {
        rerender(
          <NewSessionComposer
            agents={[sre]}
            isStarting={false}
            onStart={onStart}
            {...props}
          />,
        );
      }

      it('adopts it when it arrives, rather than ignoring it', () => {
        // Seeding `selectedId` only at mount left the picker saying "Select an
        // agent" whenever the remembered agent was not on the fastest installation
        // — defeating the whole point of remembering one.
        const { rerender } = renderComposer({
          agents: [],
          defaultAgent: undefined,
        });

        rerenderWith(rerender, { agents: [sre], defaultAgent: sre });

        expect(fixedAgent()).toHaveTextContent('SRE Agent');
      });

      it('does not overwrite an agent the user already chose', async () => {
        renderComposer({ agents: [sre, platform] });
        await userEvent.click(agentPicker());
        await userEvent.click(
          screen.getByRole('option', { name: /Platform Agent/ }),
        );

        // A late-arriving default must lose to a deliberate choice.
        expect(agentPicker()).toHaveTextContent('Platform Agent');
      });

      it('keeps a picked agent over a default that arrives later', async () => {
        const { rerender } = renderComposer({
          agents: [sre, platform, issues],
          defaultAgent: sre,
        });
        await userEvent.click(agentPicker());
        await userEvent.click(
          screen.getByRole('option', { name: /Platform Agent/ }),
        );

        // A pick marks the selection as the person's: another default,
        // resolved later, does not replace it.
        rerenderWith(rerender, {
          agents: [sre, platform, issues],
          defaultAgent: issues,
        });

        expect(agentPicker()).toHaveTextContent('Platform Agent');
      });

      it('selects the sole agent left after the picked one has gone', async () => {
        // The picked agent stops being ready: what remains is no choice, and a
        // disabled picker with nothing in it would be a dead end.
        const { rerender } = renderComposer({ agents: [sre, platform] });
        await userEvent.click(agentPicker());
        await userEvent.click(
          screen.getByRole('option', { name: /Platform Agent/ }),
        );

        rerenderWith(rerender, { agents: [sre] });
        await userEvent.type(field(), 'check');

        expect(fixedAgent()).toHaveTextContent('SRE Agent');
        expect(startButton()).toBeEnabled();
      });
    });

    it('omits a non-ready agent entirely', async () => {
      // A picker is for choosing, and an entry that cannot be chosen is noise in
      // it. Readiness and its reason live on the Agents tab and the agent's page.
      renderComposer({ agents: [sre, issues, broken] });

      await userEvent.click(agentPicker());

      expect(
        screen.queryByRole('option', { name: /Broken Agent/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('option', { name: /Issue Tracker/ }),
      ).toBeInTheDocument();
    });

    it('never selects a non-ready agent, even as the only one on the fleet', async () => {
      // It must not be preselected into a Start that would fail at the first
      // message, and the picker must stay usable rather than disabled-and-empty.
      renderComposer({ agents: [broken] });

      await userEvent.type(field(), 'check');
      await userEvent.click(startButton());

      expect(agentPicker()).toHaveTextContent('Select an agent');
      expect(onStart).not.toHaveBeenCalled();
    });

    describe('a picker with nothing to choose', () => {
      it('names a sole agent instead of offering a picker', () => {
        // A dropdown with a single item is not a choice. The agent is still
        // named, which is what confirms the target inside the agent-page
        // dialog.
        renderComposer({ agents: [sre] });

        expect(fixedAgent()).toHaveTextContent('SRE Agent');
        expect(
          screen.queryByRole('button', { name: /Agent/ }),
        ).not.toBeInTheDocument();
      });

      it('keeps a disabled picker while more agents may come', () => {
        // Named now, it would turn into a picker as the others are read.
        renderComposer({ agents: [sre], isLoadingAgents: true });

        expect(agentPicker()).toBeDisabled();
        expect(agentPicker()).toHaveTextContent('SRE Agent');
      });

      it('stays enabled once there is a real choice', () => {
        renderComposer({ agents: [sre, issues] });

        expect(agentPicker()).toBeEnabled();
      });

      it('counts only startable agents when deciding that', () => {
        // Two agents but one non-ready is still no choice at all.
        renderComposer({ agents: [sre, broken] });

        expect(fixedAgent()).toHaveTextContent('SRE Agent');
      });
    });

    it('groups by installation when the fleet has more than one', async () => {
      renderComposer({ agents: [sre, platform] });

      await userEvent.click(agentPicker());

      expect(screen.getByText('gazelle')).toBeInTheDocument();
      expect(screen.getByText('golem')).toBeInTheDocument();
    });

    it('does not repeat a single installation as a group heading', async () => {
      renderComposer({ agents: [sre, issues] });

      await userEvent.click(agentPicker());

      expect(screen.queryByText('gazelle')).not.toBeInTheDocument();
    });

    it('selects an agent from the list', async () => {
      renderComposer({ agents: [sre, platform] });

      await userEvent.click(agentPicker());
      await userEvent.click(screen.getByRole('option', { name: /SRE Agent/ }));
      await userEvent.type(field(), 'check');
      await userEvent.click(startButton());

      expect(onStart).toHaveBeenCalledWith(
        sre,
        'check',
        [],
        undefined,
        undefined,
      );
    });
  });

  it('reports the prompt as it is typed, for a caller that keeps a draft', async () => {
    const onPromptChange = jest.fn();
    renderComposer({ onPromptChange });

    await userEvent.type(field(), 'Hi');

    expect(onPromptChange).toHaveBeenLastCalledWith('Hi');
  });

  it('shows the prompt a caller holds, and hands it every edit', async () => {
    const onPromptChange = jest.fn();
    const view = renderComposer({ prompt: 'Kept', onPromptChange });
    expect(field()).toHaveValue('Kept');

    await userEvent.type(field(), '!');
    expect(onPromptChange).toHaveBeenLastCalledWith('Kept!');
    // Held by the caller, which has not taken the edit.
    expect(field()).toHaveValue('Kept');

    view.rerender(
      <NewSessionComposer
        agents={[sre]}
        isStarting={false}
        onStart={onStart}
        prompt="Restored"
        onPromptChange={onPromptChange}
      />,
    );
    expect(field()).toHaveValue('Restored');
  });

  it('says whether the person picked the agent or it was preselected', async () => {
    const onSelectedAgentChange = jest.fn();
    renderComposer({
      agents: [sre, issues],
      defaultAgent: sre,
      onSelectedAgentChange,
    });
    expect(onSelectedAgentChange).toHaveBeenLastCalledWith(sre, {
      byPerson: false,
    });

    await userEvent.click(agentPicker());
    await userEvent.click(
      await screen.findByRole('option', { name: /Issue Tracker/ }),
    );

    expect(onSelectedAgentChange).toHaveBeenLastCalledWith(issues, {
      byPerson: true,
    });
  });

  it('says the fleet is still being read while installations respond', () => {
    renderComposer({ isLoadingAgents: true });

    expect(
      screen.getByText('Still checking the remaining environments for agents…'),
    ).toBeInTheDocument();
  });

  it('shows a failed create above the prompt', () => {
    renderComposer({ error: 'kagent did not accept the agent' });

    expect(screen.getByText('Session not started')).toBeInTheDocument();
    expect(
      screen.getByText('kagent did not accept the agent'),
    ).toBeInTheDocument();
  });

  it("offers muster's sign-in when agent-manager is not connected", () => {
    renderComposer({
      defaultAgent: sre,
      error: new AgentManagerNotConnectedError('tool not found'),
    });

    // Not muster's request for a sign-in: its answer stays in sight.
    expect(screen.getByText('Connect to Agent Manager')).toBeInTheDocument();
    expect(screen.getByText('tool not found')).toBeInTheDocument();
    expect(screen.getByTestId('server-sign-in')).toBeInTheDocument();
    expect(screen.queryByText('Session not started')).not.toBeInTheDocument();
  });

  // giantswarm/giantswarm#39050: muster's own text names the server by its
  // technical name; the composer says it in the portal's words.
  it("says muster's sign-in request in its own words, with the connector's display name", () => {
    renderComposer({
      defaultAgent: sre,
      error: classifyAgentManagerError(
        new MusterUnauthorizedError(
          "auth_required: server 'agent-manager' requires authentication; sign in to it to use its tools.",
          'server_sign_in_required',
          'agent-manager',
          'gazelle',
        ),
      ),
    });

    expect(screen.getByText('Sign in to Agent Manager')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Sessions are started through the Agent Manager connector, which acts as you. You have not signed in to it on gazelle yet.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/requires authentication/)).toBeNull();
    expect(screen.queryByText('Session not started')).not.toBeInTheDocument();
  });

  // The start's error belongs to the caller (`useCreateSession`'s mutation),
  // which keeps it until the next start: the alert used to stay up after the
  // sign-in, and a second click on its Sign in read muster's "already
  // authenticated".
  describe('once the sign-in to agent-manager lands', () => {
    const signInRequired = () =>
      classifyAgentManagerError(
        new MusterUnauthorizedError(
          "auth_required: server 'agent-manager' requires authentication; sign in to it to use its tools.",
          'server_sign_in_required',
          'agent-manager',
          'gazelle',
        ),
      );

    it('takes the alert away and starts the refused session again, for a sign-in made in this tab', async () => {
      const error = signInRequired();
      const { rerender } = renderComposer({ defaultAgent: sre });
      await userEvent.type(field(), 'check the ingress');
      await userEvent.click(startButton());
      onStart.mockClear();
      // The start was refused: the caller hands its error back.
      rerender(
        <NewSessionComposer
          agents={[sre]}
          defaultAgent={sre}
          isStarting={false}
          onStart={onStart}
          error={error}
        />,
      );
      expect(screen.getByText('Sign in to Agent Manager')).toBeInTheDocument();

      await userEvent.click(
        screen.getByRole('button', { name: 'Sign-in lands' }),
      );

      expect(
        screen.queryByText('Sign in to Agent Manager'),
      ).not.toBeInTheDocument();
      expect(onStart).toHaveBeenCalledTimes(1);
      expect(onStart).toHaveBeenCalledWith(
        sre,
        'check the ingress',
        [],
        undefined,
        undefined,
      );
      expect(field()).toHaveValue('check the ingress');
    });

    // Only the tab the person pressed Start in starts again: a sign-in made
    // in another tab clears the alert here and leaves Start to the person.
    it('only clears the alert for a sign-in made in another tab', async () => {
      const error = signInRequired();
      const { rerender } = renderComposer({ defaultAgent: sre });
      await userEvent.type(field(), 'check the ingress');
      await userEvent.click(startButton());
      rerender(
        <NewSessionComposer
          agents={[sre]}
          defaultAgent={sre}
          isStarting={false}
          onStart={onStart}
          error={error}
        />,
      );
      onStart.mockClear();

      await userEvent.click(
        screen.getByRole('button', { name: 'Sign-in lands in another tab' }),
      );

      expect(
        screen.queryByText('Sign in to Agent Manager'),
      ).not.toBeInTheDocument();
      expect(onStart).not.toHaveBeenCalled();
      expect(field()).toHaveValue('check the ingress');
    });

    // The start that was refused, not whatever the box holds by then.
    it('only clears the alert once the prompt changed since the refused start', async () => {
      const { rerender } = renderComposer({ defaultAgent: sre });
      await userEvent.type(field(), 'check the ingress');
      await userEvent.click(startButton());
      rerender(
        <NewSessionComposer
          agents={[sre]}
          defaultAgent={sre}
          isStarting={false}
          onStart={onStart}
          error={signInRequired()}
        />,
      );
      await userEvent.type(field(), ' and the egress');
      onStart.mockClear();

      await userEvent.click(
        screen.getByRole('button', { name: 'Sign-in lands' }),
      );

      expect(
        screen.queryByText('Sign in to Agent Manager'),
      ).not.toBeInTheDocument();
      expect(onStart).not.toHaveBeenCalled();
    });

    it('asks again when the start that followed is refused again', async () => {
      const { rerender } = renderComposer({
        defaultAgent: sre,
        error: signInRequired(),
      });
      await userEvent.click(
        screen.getByRole('button', { name: 'Sign-in lands' }),
      );
      expect(
        screen.queryByText('Sign in to Agent Manager'),
      ).not.toBeInTheDocument();

      rerender(
        <NewSessionComposer
          agents={[sre]}
          defaultAgent={sre}
          isStarting={false}
          onStart={onStart}
          error={signInRequired()}
        />,
      );

      expect(screen.getByText('Sign in to Agent Manager')).toBeInTheDocument();
    });
  });
});

describe('opt-in picker options', () => {
  const research = agentRow({
    id: 'gazelle/research/research-agent',
    namespace: 'research',
    name: 'Research Agent',
    technicalName: 'research-agent',
    description: 'Finds things out',
  });

  it('lists a non-ready agent as a disabled option that says why', async () => {
    renderComposer({ agents: [sre, issues, broken], showUnavailable: true });

    await userEvent.click(agentPicker());
    const option = screen.getByRole('option', { name: /Broken Agent/ });

    expect(option).toHaveAttribute('aria-disabled', 'true');
    expect(option).toHaveTextContent('Unavailable: 0/1 pods are ready');
  });

  it("leaves out a ready agent whose installation's agent-manager cannot start a session, and lists it disabled with the reason", async () => {
    const shared = {
      ...issues,
      sessionBlocker:
        'Muster on gazelle has no per-user sign-in in this portal.',
    };
    expect(isStartableAgent(shared)).toBe(false);

    renderComposer({ agents: [sre, shared], showUnavailable: true });

    await userEvent.click(agentPicker());
    const option = screen.getByRole('option', { name: /Issue Tracker/ });
    expect(option).toHaveAttribute('aria-disabled', 'true');
    expect(option).toHaveTextContent(
      'Unavailable: Muster on gazelle has no per-user sign-in in this portal.',
    );
  });

  it('never selects a disabled option', async () => {
    renderComposer({ agents: [sre, issues, broken], showUnavailable: true });

    // The option takes no pointer events, so the check would refuse the click.
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    await user.click(agentPicker());
    await user.click(screen.getByRole('option', { name: /Broken Agent/ }));
    await user.keyboard('{Escape}');

    expect(agentPicker()).not.toHaveTextContent('Broken Agent');
  });

  it('keeps the picker open to a sole startable agent beside unavailable ones', () => {
    renderComposer({ agents: [sre, broken], showUnavailable: true });

    expect(agentPicker()).toBeEnabled();
    expect(agentPicker()).toHaveTextContent('SRE Agent');
  });

  it('heads the groups with the namespaces', async () => {
    renderComposer({ agents: [sre, research, issues], groupByNamespace: true });

    await userEvent.click(agentPicker());
    const headings = screen
      .getAllByRole('presentation')
      .map(element => element.textContent)
      .filter(text => text === 'kagent' || text === 'research');

    expect(headings).toEqual(['kagent', 'research']);
    expect(
      within(screen.getByRole('group', { name: 'research' })).getByRole(
        'option',
        { name: /Research Agent/ },
      ),
    ).toBeInTheDocument();
  });

  it('keeps the namespace headings when the leading agent is alone in its namespace', async () => {
    renderComposer({
      // sre alone in kagent, research in research: two namespaces on offer.
      agents: [sre, research],
      groupByNamespace: true,
      leadingAgentId: sre.id,
    });

    await userEvent.click(agentPicker());

    expect(screen.getAllByRole('option')[0]).toHaveTextContent('SRE Agent');
    expect(
      within(screen.getByRole('group', { name: 'research' })).getByRole(
        'option',
        { name: /Research Agent/ },
      ),
    ).toBeInTheDocument();
  });

  it('lists the recent agents first, in their order', async () => {
    renderComposer({
      agents: [sre, research, issues],
      groupByNamespace: true,
      recentAgentIds: [research.id, sre.id],
    });

    await userEvent.click(agentPicker());
    const groups = screen.getAllByRole('group');

    expect(groups[0]).toHaveAccessibleName('Recent');
    expect(
      within(groups[0])
        .getAllByRole('option')
        .map(option => option.textContent),
    ).toEqual([
      expect.stringContaining('Research Agent'),
      expect.stringContaining('SRE Agent'),
    ]);
  });

  it('selects the agent behind a recent option', async () => {
    renderComposer({
      agents: [sre, research],
      groupByNamespace: true,
      recentAgentIds: [research.id],
    });

    await userEvent.click(agentPicker());
    await userEvent.click(
      within(screen.getByRole('group', { name: 'Recent' })).getByRole(
        'option',
        { name: /Research Agent/ },
      ),
    );
    await userEvent.type(field(), 'check');
    await userEvent.click(startButton());

    expect(onStart).toHaveBeenCalledWith(
      research,
      'check',
      [],
      undefined,
      undefined,
    );
  });

  it('lists the favorites second, after the recent agents, in display order', async () => {
    renderComposer({
      agents: [sre, issues, research],
      groupByNamespace: true,
      recentAgentIds: [research.id],
      favoriteAgentIds: [research.id, issues.id, sre.id],
    });

    await userEvent.click(agentPicker());
    const groups = screen.getAllByRole('group');

    ['Recent', 'Favorites', 'kagent', 'research'].forEach((name, index) =>
      expect(groups[index]).toHaveAccessibleName(name),
    );
    expect(groups).toHaveLength(4);
    // A recent favorite stays in both groups.
    expect(
      within(groups[1])
        .getAllByRole('option')
        .map(option => option.textContent),
    ).toEqual([
      expect.stringContaining('SRE Agent'),
      expect.stringContaining('Issue Tracker'),
      expect.stringContaining('Research Agent'),
    ]);
  });

  it('groups by favorites alone, and skips favorites not on offer', async () => {
    renderComposer({
      agents: [sre, issues],
      groupByNamespace: true,
      favoriteAgentIds: ['gazelle/kagent/deleted-agent', issues.id],
    });

    await userEvent.click(agentPicker());
    const groups = screen.getAllByRole('group');

    ['Favorites', 'kagent'].forEach((name, index) =>
      expect(groups[index]).toHaveAccessibleName(name),
    );
    expect(groups).toHaveLength(2);
    expect(
      within(groups[0])
        .getAllByRole('option')
        .map(option => option.textContent),
    ).toEqual([expect.stringContaining('Issue Tracker')]);
  });

  it('selects the agent behind a favorite option', async () => {
    renderComposer({
      agents: [sre, research],
      groupByNamespace: true,
      favoriteAgentIds: [research.id],
    });

    await userEvent.click(agentPicker());
    await userEvent.click(
      within(screen.getByRole('group', { name: 'Favorites' })).getByRole(
        'option',
        { name: /Research Agent/ },
      ),
    );
    await userEvent.type(field(), 'check');
    await userEvent.click(startButton());

    expect(onStart).toHaveBeenCalledWith(
      research,
      'check',
      [],
      undefined,
      undefined,
    );
  });

  it('moves from Recent into Favorites with the arrow keys', async () => {
    renderComposer({
      agents: [sre, issues, research],
      groupByNamespace: true,
      recentAgentIds: [research.id],
      favoriteAgentIds: [issues.id],
      // The plain list's keyboard path; the searchable one is tested below.
      searchable: false,
    });

    agentPicker().focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toHaveTextContent('Research Agent');
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toHaveTextContent('Issue Tracker');
    await userEvent.keyboard('{Enter}');

    expect(agentPicker()).toHaveTextContent('Issue Tracker');
  });

  it('lists every favorite, uncapped, in display order', async () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(letter =>
      agentRow({
        id: `gazelle/kagent/agent-${letter}`,
        name: `Agent ${letter.toUpperCase()}`,
        technicalName: `agent-${letter}`,
      }),
    );
    renderComposer({
      agents: many,
      groupByNamespace: true,
      // Stored oldest star first, which is not the order they are listed in.
      favoriteAgentIds: [many[6], many[0], ...many.slice(1, 6)].map(
        agent => agent.id,
      ),
    });

    await userEvent.click(agentPicker());

    expect(
      within(screen.getByRole('group', { name: 'Favorites' }))
        .getAllByRole('option')
        .map(option => option.textContent),
    ).toEqual(
      ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(letter =>
        expect.stringContaining(`Agent ${letter}`),
      ),
    );
  });

  it('keeps the groups as they were while the picker is open', async () => {
    const props = {
      agents: [sre, issues, research],
      groupByNamespace: true,
      isStarting: false,
      onStart,
    };
    const { rerender } = render(
      <NewSessionComposer {...props} recentAgentIds={[research.id]} />,
    );

    await userEvent.click(agentPicker());
    // The favorites arrive from the user-settings backend while it is open.
    rerender(
      <NewSessionComposer
        {...props}
        recentAgentIds={[research.id]}
        favoriteAgentIds={[issues.id]}
      />,
    );

    expect(
      screen.queryByRole('group', { name: 'Favorites' }),
    ).not.toBeInTheDocument();

    await userEvent.keyboard('{Escape}');
    await userEvent.click(agentPicker());

    expect(
      screen.getByRole('group', { name: 'Favorites' }),
    ).toBeInTheDocument();
  });

  it('checks the favorite row that was picked, not its namespace copy', async () => {
    renderComposer({
      agents: [sre, research],
      groupByNamespace: true,
      favoriteAgentIds: [research.id],
    });

    await userEvent.click(agentPicker());
    await userEvent.click(
      within(screen.getByRole('group', { name: 'Favorites' })).getByRole(
        'option',
        { name: /Research Agent/ },
      ),
    );
    await userEvent.click(agentPicker());

    expect(
      within(screen.getByRole('group', { name: 'Favorites' })).getByRole(
        'option',
        { name: /Research Agent/ },
      ),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      within(screen.getByRole('group', { name: 'research' })).getByRole(
        'option',
        { name: /Research Agent/ },
      ),
    ).toHaveAttribute('aria-selected', 'false');
  });

  it('offers a search box when asked, whatever the number of agents', async () => {
    renderComposer({
      agents: [sre, issues],
      groupByNamespace: true,
      searchable: true,
    });

    await userEvent.click(agentPicker());

    expect(
      screen.getByRole('searchbox', { name: 'Search 2 agents' }),
    ).toBeInTheDocument();
  });

  it('lists the matches as one group while searching', async () => {
    renderComposer({
      agents: [sre, research, issues],
      groupByNamespace: true,
      recentAgentIds: [research.id],
      favoriteAgentIds: [sre.id],
      searchable: true,
    });

    await userEvent.click(agentPicker());
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search 3 agents' }),
      'agent',
    );

    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(
      screen.getAllByRole('option').map(option => option.textContent),
    ).toEqual([
      expect.stringContaining('SRE Agent'),
      expect.stringContaining('Research Agent'),
    ]);
  });

  it('finds an agent by its description', async () => {
    const analyst = agentRow({
      id: 'gazelle/kagent/factory-analyst',
      name: 'Factory Analyst',
      technicalName: 'factory-analyst',
      description: 'Answers questions about production line output',
    });
    renderComposer({
      agents: [sre, research, analyst, issues],
      groupByNamespace: true,
      searchable: true,
    });

    await userEvent.click(agentPicker());
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search 4 agents' }),
      'question',
    );

    expect(
      screen.getAllByRole('option').map(option => option.textContent),
    ).toEqual([expect.stringContaining('Factory Analyst')]);
  });

  it('lists agents found by name before those found by description', async () => {
    const librarian = agentRow({
      id: 'gazelle/kagent/librarian',
      name: 'Librarian',
      technicalName: 'librarian',
      description: 'Summarises research papers',
    });
    renderComposer({
      agents: [librarian, sre, research],
      groupByNamespace: true,
      searchable: true,
    });

    await userEvent.click(agentPicker());
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search 3 agents' }),
      'research',
    );

    expect(
      screen.getAllByRole('option').map(option => option.textContent),
    ).toEqual([
      expect.stringContaining('Research Agent'),
      expect.stringContaining('Librarian'),
    ]);
  });

  it('matches the start of a word, not the middle of one', async () => {
    const meter = agentRow({
      id: 'gazelle/kagent/meter',
      name: 'Meter',
      technicalName: 'meter',
      description: 'Measures throughput',
    });
    renderComposer({
      agents: [meter, sre],
      groupByNamespace: true,
      searchable: true,
    });

    await userEvent.click(agentPicker());
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search 2 agents' }),
      'sure',
    );

    expect(screen.getByText('No results found.')).toBeInTheDocument();
  });

  it('matches a description written across lines as the option shows it', async () => {
    const analyst = agentRow({
      id: 'gazelle/kagent/factory-analyst',
      name: 'Factory Analyst',
      technicalName: 'factory-analyst',
      description: 'Reports production line\n  output',
    });
    renderComposer({
      agents: [sre, analyst],
      groupByNamespace: true,
      searchable: true,
    });

    await userEvent.click(agentPicker());
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search 2 agents' }),
      'line output',
    );

    expect(
      screen.getAllByRole('option').map(option => option.textContent),
    ).toEqual([expect.stringContaining('Factory Analyst')]);
  });

  it('matches an unavailable agent by the reason it shows, not its hidden description', async () => {
    const down = agentRow({
      ...broken,
      description: 'Answers questions about production line output',
    });
    renderComposer({
      agents: [sre, down],
      showUnavailable: true,
      groupByNamespace: true,
      searchable: true,
    });

    await userEvent.click(agentPicker());
    const search = screen.getByRole('searchbox', { name: 'Search 2 agents' });
    await userEvent.type(search, 'question');
    expect(screen.getByText('No results found.')).toBeInTheDocument();

    await userEvent.clear(search);
    await userEvent.type(search, 'pods');
    expect(
      screen.getAllByRole('option').map(option => option.textContent),
    ).toEqual([expect.stringContaining('Broken Agent')]);
  });

  it('finds an agent by its description without namespace groups', async () => {
    renderComposer({ agents: [sre, issues], searchable: true });

    await userEvent.click(agentPicker());
    await userEvent.type(screen.getByRole('searchbox'), 'github');

    expect(
      screen.getAllByRole('option').map(option => option.textContent),
    ).toEqual([expect.stringContaining('Issue Tracker')]);
  });

  it('shows Recent again when the picker reopens after a search', async () => {
    renderComposer({
      agents: [sre, research, issues],
      groupByNamespace: true,
      recentAgentIds: [research.id],
      searchable: true,
    });

    await userEvent.click(agentPicker());
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search 3 agents' }),
      'issue',
    );
    expect(
      screen.queryByRole('group', { name: 'Recent' }),
    ).not.toBeInTheDocument();
    await userEvent.click(document.body);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    await userEvent.click(agentPicker());

    expect(
      screen.getByRole('searchbox', { name: 'Search 3 agents' }),
    ).toHaveValue('');
    expect(screen.getByRole('group', { name: 'Recent' })).toBeInTheDocument();
  });

  it('clears the search once an agent is chosen', async () => {
    renderComposer({
      agents: [sre, research, issues],
      groupByNamespace: true,
      recentAgentIds: [research.id],
      searchable: true,
    });

    await userEvent.click(agentPicker());
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search 3 agents' }),
      'issue',
    );
    await userEvent.click(
      screen.getByRole('option', { name: /Issue Tracker/ }),
    );
    expect(agentPicker()).toHaveTextContent('Issue Tracker');

    await userEvent.click(agentPicker());

    expect(screen.getByRole('group', { name: 'Recent' })).toBeInTheDocument();
  });

  it('names the empty choice as asked', () => {
    renderComposer({
      agents: [sre, issues],
      pickerPlaceholder: 'Choose an agent',
    });

    expect(agentPicker()).toHaveTextContent('Choose an agent');
  });

  it('runs the footer action, last in the picker, without selecting it', async () => {
    const onAction = jest.fn();
    renderComposer({
      agents: [sre, research, issues],
      groupByNamespace: true,
      searchable: true,
      pickerFooterAction: { label: 'Manage agents', onAction },
    });

    await userEvent.click(agentPicker());
    const options = screen.getAllByRole('option');
    expect(options[options.length - 1]).toHaveAccessibleName('Manage agents');

    await userEvent.click(options[options.length - 1]);

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(agentPicker()).toHaveTextContent('Select an agent');
  });

  it('keeps the footer action reachable beside a sole agent', async () => {
    const onAction = jest.fn();
    renderComposer({
      agents: [sre],
      pickerFooterAction: { label: 'Manage agents', onAction },
    });

    expect(agentPicker()).toBeEnabled();
    expect(agentPicker()).toHaveTextContent('SRE Agent');
    await userEvent.click(agentPicker());
    await userEvent.click(
      screen.getByRole('option', { name: 'Manage agents' }),
    );

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(agentPicker()).toHaveTextContent('SRE Agent');
  });

  it('keeps a sole agent without a footer action as no choice', () => {
    renderComposer({ agents: [sre] });

    expect(fixedAgent()).toHaveTextContent('SRE Agent');
  });

  it('says nothing matches rather than offering only the footer action', async () => {
    renderComposer({
      agents: [sre, research, issues],
      groupByNamespace: true,
      searchable: true,
      pickerFooterAction: { label: 'Manage agents', onAction: jest.fn() },
    });

    await userEvent.click(agentPicker());
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search 3 agents' }),
      'zebra',
    );

    expect(
      screen.queryByRole('option', { name: 'Manage agents' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('No results found.')).toBeInTheDocument();
  });

  it('sets the footer action apart from the agents', async () => {
    renderComposer({
      agents: [sre, issues],
      pickerFooterAction: { label: 'Manage agents', onAction: jest.fn() },
    });

    await userEvent.click(agentPicker());

    const footer = screen.getByRole('option', { name: 'Manage agents' });
    expect(footer).toHaveStyle({
      borderTopWidth: '1px',
      borderTopStyle: 'solid',
    });
    // Declared, not computed: jsdom computes a `var()` to the initial color.
    expect(declaredStyle(footer, 'border-top-color')).toBe(
      'var(--bui-border-1)',
    );
  });

  it('starts with the initial prompt', () => {
    renderComposer({ initialPrompt: 'Which clusters still run 1.31?' });

    expect(field()).toHaveValue('Which clusters still run 1.31?');
  });

  it('uses the placeholder for the selected agent', async () => {
    renderComposer({
      agents: [sre, issues],
      promptPlaceholder: agent =>
        agent ? `What can ${agent.name} help you with?` : 'Choose an agent',
    });
    expect(field()).toHaveAttribute('placeholder', 'Choose an agent');

    await userEvent.click(agentPicker());
    await userEvent.click(screen.getByRole('option', { name: /SRE Agent/ }));

    expect(field()).toHaveAttribute(
      'placeholder',
      'What can SRE Agent help you with?',
    );
  });

  it('lets the footer select an agent and reports the selection', async () => {
    const onSelectedAgentChange = jest.fn();
    renderComposer({
      agents: [sre, issues],
      onSelectedAgentChange,
      renderFooter: ({ selectAgent }) => (
        <button type="button" onClick={() => selectAgent(issues)}>
          Pick Issue Tracker
        </button>
      ),
    });

    await userEvent.click(
      screen.getByRole('button', { name: 'Pick Issue Tracker' }),
    );

    expect(agentPicker()).toHaveTextContent('Issue Tracker');
    expect(onSelectedAgentChange).toHaveBeenLastCalledWith(issues, {
      byPerson: true,
    });
  });
});

describe('the model behind the agent', () => {
  const goneModel = agentRow({
    modelServing: {
      installation: 'gazelle',
      backend: 'ollama',
      readiness: 'notServing',
      name: 'qwen2.5:0.5b',
      message:
        'Ollama model qwen2.5:0.5b is not on the backend at 172.21.0.1 — deleted, or never pulled.',
    },
  });
  const failingModel = agentRow({
    modelServing: {
      installation: 'gazelle',
      backend: 'kserve',
      readiness: 'notReady',
      name: 'qwen3-14b',
      namespace: 'kserve',
      message: 'LLMInferenceService qwen3-14b is not ready.',
    },
  });
  const idleModel = agentRow({
    modelServing: {
      installation: 'gazelle',
      backend: 'ollama',
      readiness: 'idle',
      name: 'qwen3:0.6b',
      message: 'Downloaded; not loaded.',
    },
  });

  it('warns — without blocking — when the selected agent’s model is not serving', async () => {
    // Collapsed on purpose: the warning is worth seeing before typing at it.
    renderComposer({ agents: [goneModel], collapsible: true });

    expect(
      screen.getByText("SRE Agent's model is not serving"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Ollama model qwen2\.5:0\.5b: .* Its first turn fails until the model serves again/,
      ),
    ).toBeInTheDocument();

    await userEvent.type(field(), 'why is the ingress failing?');

    expect(startButton()).toBeEnabled();
  });

  it('warns when the model is failing', () => {
    renderComposer({ agents: [failingModel] });

    expect(
      screen.getByText("SRE Agent's model is not ready"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/LLMInferenceService kserve\/qwen3-14b: /),
    ).toBeInTheDocument();
  });

  it('says nothing for an idle model — the first turn loads it', () => {
    renderComposer({ agents: [idleModel] });

    expect(screen.queryByText(/'s model is/)).not.toBeInTheDocument();
  });

  it('says nothing when the serving layer has no word on the model', () => {
    renderComposer({ agents: [sre] });

    expect(screen.queryByText(/'s model is/)).not.toBeInTheDocument();
  });

  it('is decided by modelWarningFor, which only flags the states an agent would hit', () => {
    expect(modelWarningFor(goneModel)).toBe(goneModel.modelServing);
    expect(modelWarningFor(failingModel)).toBe(failingModel.modelServing);
    expect(modelWarningFor(idleModel)).toBeUndefined();
    expect(modelWarningFor(sre)).toBeUndefined();
    expect(modelWarningFor(undefined)).toBeUndefined();
  });
});

describe('NewSessionComposer installation labels', () => {
  it('names the installation in every option and in the selected value when the fleet has more than one', async () => {
    renderComposer({ agents: [sre, platform], defaultAgent: sre });

    // The selected value tells the installation too, not only the open list.
    expect(agentPicker()).toHaveTextContent('SRE Agent · gazelle');

    await userEvent.click(agentPicker());

    expect(
      screen.getByRole('option', { name: /SRE Agent · gazelle/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: /Platform Agent · golem/ }),
    ).toBeInTheDocument();
  });

  it('keeps plain names while every agent is on one installation', async () => {
    renderComposer({ agents: [sre, issues], defaultAgent: sre });

    expect(agentPicker()).toHaveTextContent('SRE Agent');
    expect(agentPicker()).not.toHaveTextContent('gazelle');
  });

  it('agentOptionLabel spells the two forms', () => {
    expect(agentOptionLabel(sre, true)).toBe('SRE Agent · gazelle');
    expect(agentOptionLabel(sre, false)).toBe('SRE Agent');
  });
});

describe('NewSessionComposer agent-first', () => {
  it('allows multiline drafts while Start waits for an agent', async () => {
    renderComposer({ agents: [sre, issues], agentFirst: true });

    expect(field()).toBeEnabled();
    await userEvent.type(field(), 'Check the cluster{Enter}and list the nodes');
    expect(field()).toHaveValue('Check the cluster\nand list the nodes');
    expect(onStart).not.toHaveBeenCalled();
    expect(startButton()).toBeDisabled();
    expect(screen.getByText('Choose an agent to start.')).toBeInTheDocument();

    await userEvent.click(agentPicker());
    await userEvent.click(screen.getByRole('option', { name: /SRE Agent/ }));

    expect(field()).toBeEnabled();
    expect(startButton()).toBeEnabled();
  });

  it('reserves the workspace and toolchain slots while agents load', () => {
    renderComposer({
      agents: [],
      agentFirst: true,
      isLoadingAgents: true,
      offersWorkspaces: true,
      pickerPlacement: 'top',
    });

    expect(field()).toBeEnabled();
    expect(startButton()).toBeDisabled();
    expect(
      screen.getByRole('status', { name: 'Loading workspace options' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('status', { name: 'Loading toolchain options' }),
    ).toBeInTheDocument();
  });

  it('marks the picker as the step to take while nothing is chosen', async () => {
    const { container } = renderComposer({
      agents: [sre, issues],
      agentFirst: true,
    });

    const attention = container.querySelector(
      '[class*="agentSelectAttention"]',
    );
    expect(attention).not.toBeNull();

    await userEvent.click(agentPicker());
    await userEvent.click(screen.getByRole('option', { name: /SRE Agent/ }));

    expect(
      container.querySelector('[class*="agentSelectAttention"]'),
    ).toBeNull();
  });

  it('never gates a preselected agent: a defaultAgent keeps the composer open', async () => {
    renderComposer({
      agents: [sre, issues],
      defaultAgent: sre,
      agentFirst: true,
    });

    expect(field()).toBeEnabled();
    await userEvent.type(field(), 'Check the cluster');
    expect(startButton()).toBeEnabled();
  });

  it('never gates a sole agent, which is preselected', async () => {
    renderComposer({ agents: [sre], agentFirst: true });

    expect(field()).toBeEnabled();
    await userEvent.type(field(), 'Check the cluster');
    await userEvent.click(startButton());
    expect(onStart).toHaveBeenCalledWith(
      sre,
      'Check the cluster',
      [],
      undefined,
      undefined,
    );
  });

  it('without the flag, an unchosen agent leaves the field open and is refused on submit', async () => {
    renderComposer({ agents: [sre, issues] });

    expect(field()).toBeEnabled();
    await userEvent.type(field(), 'Check the cluster');
    await userEvent.click(startButton());

    expect(onStart).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Choose an agent to start.',
    );
  });
});

describe('NewSessionComposer with touch input (T22 B2)', () => {
  let layout: MockedLayout;
  afterEach(() => layout.restore());

  it('breaks the line on Enter, starts from the arrow, and says so', async () => {
    layout = mockPhoneLayout();
    renderComposer({ defaultAgent: sre });

    await userEvent.type(field(), 'line one{Enter}line two');
    expect(onStart).not.toHaveBeenCalled();
    expect(field()).toHaveValue('line one\nline two');
    expect(field()).toHaveAttribute('enterkeyhint', 'enter');
    expect(
      screen.getByText('Tap the arrow to start the session with this message.'),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(onStart).toHaveBeenCalledWith(
      sre,
      'line one\nline two',
      [],
      undefined,
      undefined,
    );
  });

  it('names Enter and Shift+Enter with a keyboard', () => {
    layout = mockDesktopLayout();
    renderComposer({ defaultAgent: sre });

    // The keys are key caps; the words read as the caption does.
    expect(
      screen.getByText(/starts the session with this message/).textContent,
    ).toBe(
      'Enter starts the session with this message, Shift+Enter for a new line.',
    );
    expect(field()).toHaveAttribute('enterkeyhint', 'send');
  });
});

describe('NewSessionComposer — images', () => {
  // On the Go ADK runtime with an Anthropic model: one that takes images.
  const seer = agentRow({
    harnessRuntime: 'kagent',
    modelProvider: 'Anthropic',
  });
  let encoding: ReturnType<typeof mockImageEncoding>;
  beforeEach(() => {
    encoding = mockImageEncoding();
  });
  afterEach(() => {
    encoding.restore();
  });

  function paste(files: File[]) {
    fireEvent.paste(field(), {
      clipboardData: { files, types: ['Files'], getData: () => '' },
    });
  }

  it('starts with the pasted images as part of the first message', async () => {
    renderComposer({ agents: [seer], defaultAgent: seer, acceptsImages: true });

    paste([pngFile('image.png')]);
    expect(await screen.findByText('Pasted image.png')).toBeInTheDocument();
    await userEvent.type(field(), 'what is this?{Enter}');

    expect(onStart).toHaveBeenCalledWith(
      seer,
      'what is this?',
      [
        expect.objectContaining({
          name: 'Pasted image.png',
          mediaType: 'image/png',
        }),
      ],
      undefined,
      undefined,
    );
  });

  it('takes no images without acceptsImages', async () => {
    renderComposer({ defaultAgent: sre });

    paste([pngFile('a.png')]);

    await act(async () => {});
    expect(screen.queryByText('a.png')).not.toBeInTheDocument();
  });

  it('holds the start while the chosen agent cannot take the attached images', async () => {
    const coder = agentRow({
      id: 'gazelle/kagent/coder',
      name: 'Coder',
      technicalName: 'coder',
      harnessRuntime: 'claude',
    });
    renderComposer({ agents: [seer, coder], acceptsImages: true });
    await userEvent.click(screen.getByRole('button', { name: /Agent/ }));
    await userEvent.click(screen.getByRole('option', { name: /^SRE Agent/ }));
    paste([pngFile()]);
    await screen.findByText('Pasted image.png');

    await userEvent.click(screen.getByRole('button', { name: /Agent/ }));
    await userEvent.click(screen.getByRole('option', { name: /^Coder/ }));
    await userEvent.type(field(), 'fix it{Enter}');

    expect(onStart).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Coder cannot take images: its Claude Code runtime accepts text only. Remove the images, or choose another agent.',
    );

    await userEvent.click(
      screen.getByRole('button', { name: 'Remove Pasted image.png' }),
    );
    await userEvent.click(startButton());
    expect(onStart).toHaveBeenCalledWith(
      coder,
      'fix it',
      [],
      undefined,
      undefined,
    );
  });
});
