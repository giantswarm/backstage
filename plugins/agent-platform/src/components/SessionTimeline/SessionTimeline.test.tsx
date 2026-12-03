import { renderInTestApp } from '@backstage/frontend-test-utils';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import {
  buildTimeline,
  SessionTimeline as Timeline,
  TimelineItem,
} from '../../lib/kagentTimeline';
import { normalizeTaskList } from '@giantswarm/backstage-plugin-agent-platform-common';
import {
  RECENT_TURNS,
  STATUS_ROW_ATTRIBUTE,
  SessionTimeline,
} from './SessionTimeline';
import { applyStreamEvent, createStreamTurn } from '../../lib/kagentStreamTurn';
import {
  NOTICE_STALE,
  sessionWithNotices,
} from '../../lib/__fixtures__/workspaceNotice';
import { TimelineEntry } from './TimelineEntry';
import { groupIntoTurns } from './helpers';

import {
  attachmentPngV2,
  tasksApproval,
  tasksAskUser,
  tasksAskUserPending,
  tasksEmptyNoData as tasksEmpty,
  tasksFailed,
  tasksRuntimeLost,
  tasksV099,
} from '@giantswarm/backstage-plugin-agent-platform-common/testFixtures';
import {
  mockCollapsibleLayout,
  type MockedCollapsibleLayout,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';
import {
  DateTimeZoneProvider,
  formatLocalDateFull,
} from '@giantswarm/backstage-plugin-ui-react';

function timelineFor(fixture: unknown) {
  return buildTimeline(normalizeTaskList(fixture).tasks);
}

async function render(
  fixture: unknown,
  agentName = 'Issue tracker',
  isAgentWorking = false,
) {
  await renderInTestApp(
    <SessionTimeline
      timeline={timelineFor(fixture)}
      agentName={agentName}
      isAgentWorking={isAgentWorking}
    />,
  );
}

/** The accordion trigger for the fixture's first tool call. */
function toolTrigger(): HTMLElement {
  return screen.getByRole('button', { name: /github_search_issues/ });
}

/** The fixture's first turn folds its two tool calls under one summary. */
function workSummary(): HTMLElement {
  return screen.getByRole('button', { name: /Used 2 tools/ });
}

/**
 * The disclosure panel a trigger controls, found through `aria-controls` — the
 * same association assistive tech follows.
 */
function panelFor(trigger: HTMLElement): HTMLElement {
  const id = trigger.getAttribute('aria-controls');
  const panel = id ? document.getElementById(id) : null;
  if (!(panel instanceof HTMLElement)) {
    throw new Error('no disclosure panel found for the trigger');
  }
  return panel;
}

describe('SessionTimeline', () => {
  // The technical-details preference persists through the StorageApi, which the
  // test app backs with localStorage — shared across tests in this file.
  beforeEach(() => window.localStorage.clear());

  it('renders the conversation', async () => {
    await render(tasksV099);

    expect(
      screen.getByText(/Which GitHub issues are assigned to me/),
    ).toBeInTheDocument();
    expect(screen.getByText(/You have two open issues/)).toBeInTheDocument();
  });

  it('captions only the first user message when the portal prepared it', async () => {
    const timeline = timelineFor(tasksV099);
    await renderInTestApp(
      <SessionTimeline
        timeline={timeline}
        agentName="Issue tracker"
        firstMessageCaption="Prepared by the portal"
      />,
    );

    const captions = screen.getAllByTestId('timeline-user-message-caption');
    expect(captions).toHaveLength(1);
    expect(captions[0]).toHaveTextContent('Prepared by the portal');
    expect(screen.getAllByTestId('timeline-user-message')[0]).toContainElement(
      captions[0],
    );
  });

  it('labels the user and the resolved agent', async () => {
    await render(tasksV099);

    expect(screen.getAllByText('You').length).toBeGreaterThan(0);
    // The display name from the Agent CR, not the raw `issue_tracker` identifier.
    expect(screen.getAllByText('Issue tracker').length).toBeGreaterThan(0);
  });

  it('folds a turn’s work into one summary line, collapsed once the turn is done', async () => {
    // The prototype's "✓ Used 3 tools ›": the turn's calls stand behind one
    // line, and the reply is what the reader sees first.
    await render(tasksV099);

    expect(workSummary()).toHaveAttribute('aria-expanded', 'false');
    // Folded means not mounted (T39): a long session's folded traces were most
    // of the page's DOM. The trigger points at no panel while there is none.
    expect(workSummary()).not.toHaveAttribute('aria-controls');
    expect(
      screen.queryByRole('button', { name: /github_search_issues/ }),
    ).not.toBeInTheDocument();
    // The conversation around the work stays where it was said.
    expect(screen.getByText(/You have two open issues/)).toBeVisible();
  });

  it('opens the summary straight onto the technical trace', async () => {
    // Clicking "Used N tools" is the decision to learn more, so there is no
    // second "show technical details" step: the exact names and the argument
    // summary are right there, each call folding out its payloads.
    await render(tasksV099);

    await userEvent.click(workSummary());

    expect(workSummary()).toHaveAttribute('aria-expanded', 'true');
    const work = panelFor(workSummary());
    expect(work).toBeVisible();
    expect(work).toHaveTextContent('2 steps · 2 tool calls');
    expect(toolTrigger()).toBeVisible();
    expect(
      screen.queryByRole('button', { name: /technical details/i }),
    ).not.toBeInTheDocument();

    // Each call's payloads are its own fold-out — a wall of expanded payloads
    // is unreadable. Asserted on `aria-expanded`, not absence from the DOM: a
    // collapsed panel is rendered and hidden, so its text is present throughout.
    expect(toolTrigger()).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toolTrigger());

    expect(toolTrigger()).toHaveAttribute('aria-expanded', 'true');
    const panel = panelFor(toolTrigger());
    expect(panel).toBeVisible();
    expect(panel).toHaveTextContent('Arguments');
    expect(panel).toHaveTextContent('Result');
  });

  it('folds the summary away again', async () => {
    await render(tasksV099);

    await userEvent.click(workSummary());
    await userEvent.click(workSummary());

    expect(workSummary()).toHaveAttribute('aria-expanded', 'false');
    // And unmounts the trace once the fold-away animation has run.
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: /github_search_issues/ }),
      ).not.toBeInTheDocument(),
    );
  });

  it('has no view-wide technical switch', async () => {
    // Technical detail is a fold-out in place, never a page-level toggle.
    await render(tasksV099);

    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByText('Timeline')).not.toBeInTheDocument();
  });

  it('folds a lone call like many: summary, then a list of one, then its details', async () => {
    // T40: no lone-call special case. "Asked 1 agent" behaves exactly like
    // "Used 2 tools" — folded once the turn is done, opening onto the list.
    await render(tasksV099);

    const summary = screen.getByRole('button', { name: /Asked 1 agent/ });
    expect(summary).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByRole('button', { name: /Delegated to sre-agent/ }),
    ).not.toBeInTheDocument();

    await userEvent.click(summary);

    expect(summary).toHaveAttribute('aria-expanded', 'true');
    expect(panelFor(summary)).toHaveTextContent('1 step · 1 tool call');
    const delegation = screen.getByRole('button', {
      name: /Delegated to sre-agent/,
    });
    expect(delegation).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(delegation);

    expect(delegation).toHaveAttribute('aria-expanded', 'true');
    expect(panelFor(delegation)).toBeVisible();
  });

  it('folds a lone skill load under "Loaded 1 skill", one click from its call', async () => {
    const base = timelineFor(tasksV099);
    const items: TimelineItem[] = [
      { kind: 'user-message', id: 'u', taskIndex: 0, text: 'Triage it' },
      {
        kind: 'tool-call',
        id: 's',
        taskIndex: 0,
        toolName: 'load_skill',
        args: { name: 'cluster-triage' },
        result: '# Cluster triage',
        isPending: false,
      },
      { kind: 'agent-message', id: 'm', taskIndex: 0, text: 'Done.' },
    ] as TimelineItem[];
    await renderInTestApp(
      <SessionTimeline timeline={{ ...base, items }} agentName="SRE" />,
    );

    const summary = screen.getByRole('button', { name: /Loaded 1 skill/ });
    expect(summary).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(summary);

    const call = screen.getByRole('button', { name: /load_skill/ });
    await userEvent.click(call);
    expect(panelFor(call)).toHaveTextContent('cluster-triage');
  });

  it('keeps the summary folded while the agent works on it, counting its steps', async () => {
    const timeline = timelineFor(tasksV099);
    const work = timeline.items.filter(
      item =>
        item.taskIndex === 0 &&
        item.id !== '0:6:5' &&
        (item.kind === 'reasoning' ||
          item.kind === 'tool-call' ||
          item.kind === 'agent-call'),
    );
    const prompt = timeline.items.filter(
      item => item.taskIndex === 0 && item.kind === 'user-message',
    );
    // Up to the first call: the first moment the run folds.
    const first = work.findIndex(item => item.kind === 'tool-call') + 1;
    let update: (count: number, working: boolean) => void = () => {};
    function Harness() {
      const [state, setState] = useState({ count: first, working: true });
      update = (count, working) => setState({ count, working });
      return (
        <SessionTimeline
          timeline={{
            ...timeline,
            items: [...prompt, ...work.slice(0, state.count)],
          }}
          agentName="Issue tracker"
          isAgentWorking={state.working}
        />
      );
    }
    await renderInTestApp(<Harness />);
    const summary = () =>
      screen.getByTestId('timeline-work-summary').firstChild;

    expect(summary()).toHaveAttribute('aria-expanded', 'false');
    expect(summary()).toHaveTextContent(`· ${first} step`);

    // The count moves as the agent's steps land, still folded.
    expect(work.length).toBeGreaterThan(first);
    act(() => update(work.length, true));
    expect(summary()).toHaveAttribute('aria-expanded', 'false');
    expect(summary()).toHaveTextContent(`· ${work.length} steps`);

    // Opened mid-run, it shows the calls so far.
    await userEvent.click(summary() as HTMLElement);
    expect(summary()).toHaveAttribute('aria-expanded', 'true');
    expect(toolTrigger()).toBeVisible();

    // The turn ends: the count goes, and the reader's choice stays.
    act(() => update(work.length, false));
    expect(summary()).toHaveAttribute('aria-expanded', 'true');
    expect(summary()).not.toHaveTextContent('step');
  });

  it('renders an approval readably, with its proposed call one fold-out away', async () => {
    await render(tasksApproval);

    // The proposed tool as words, and the user's decision.
    expect(screen.getByText('Approval requested')).toBeInTheDocument();
    expect(screen.getByText('Flux reconcile')).toBeInTheDocument();
    expect(screen.getByText('Approved')).toBeInTheDocument();
    // The raw payload is a disclosure on the row, collapsed.
    expect(
      screen.getByRole('button', { name: /Approval requested/ }),
    ).toHaveAttribute('aria-expanded', 'false');
  });

  describe('ask_user, which ADK wraps like an approval', () => {
    it('asks for input rather than approval', async () => {
      // Same `adk_request_confirmation` envelope as a permission request, but it
      // puts a question to the user — so "Approval requested" describes the wrong
      // thing. kagent's own UI branches at the same point.
      await render(tasksAskUser, 'SRE Agent');

      expect(screen.getByText('User input requested')).toBeInTheDocument();
      expect(screen.queryByText('Approval requested')).not.toBeInTheDocument();
    });

    it('reports that the user responded, not that they approved', async () => {
      // ADK records the reply as an "approve" decision, but "Approved" says nothing
      // about a question — the user simply answered it.
      await render(tasksAskUser, 'SRE Agent');

      expect(screen.getByText('Responded')).toBeInTheDocument();
      expect(screen.queryByText('Approved')).not.toBeInTheDocument();
    });

    it('shows the question as prose, with nothing to expand', async () => {
      // The question is the last thing the agent said, so it belongs in the
      // conversation rather than behind an expander as a JSON payload. With the
      // questions on the row there is nothing left to reveal, so the row offers
      // no expander at all.
      await render(tasksAskUser, 'SRE Agent');

      expect(
        screen.getByText('Which management cluster should I look at?'),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /User input requested/ }),
      ).not.toBeInTheDocument();
      // `ask_user` on every such row carries no information.
      expect(screen.queryByText('ask_user')).not.toBeInTheDocument();
    });

    it('shows a question the session is still waiting on', async () => {
      // The unanswered confirmation lives only on `task.status.message`, and the
      // raw `ask_user` call in history is skipped as ADK plumbing — so a session
      // ending in a question used to render as if the agent had stopped talking
      // mid-conversation.
      await render(tasksAskUserPending, 'SRE Agent');

      expect(
        screen.getByText(
          'What would you like to investigate next on the management cluster?',
        ),
      ).toBeInTheDocument();
      expect(screen.getByText('Awaiting a reply')).toBeInTheDocument();
    });

    it('shows what the user actually replied', async () => {
      // The reply rides on the same message as the `decision_type` data part.
      // Bailing out of that message discarded it, so the page showed the question
      // and the agent's follow-up with the user's words missing in between.
      await render(tasksAskUser, 'SRE Agent');

      expect(
        screen.getByText(/Still no reply to messages with image/),
      ).toBeInTheDocument();
    });

    it('reads the reply as conversation, in order', async () => {
      await render(tasksAskUser, 'SRE Agent');

      const order = [
        ...document.querySelectorAll('[data-testid^="timeline-"]'),
      ].map(el => el.getAttribute('data-testid'));
      expect(order).toEqual([
        'timeline-user-message',
        'timeline-approval',
        'timeline-user-message',
        'timeline-agent-message',
      ]);
    });

    it('does not show the reply twice, though the payload carries it twice', async () => {
      // It is in both the text part and `ask_user_answers`. The text part wins.
      await render(tasksAskUser, 'SRE Agent');

      expect(
        screen.getAllByText(/Still no reply to messages with image/),
      ).toHaveLength(1);
    });

    it('recovers the reply from ask_user_answers when there is no text part', async () => {
      // kagent's own UI reads only the structured field, so a session may exist
      // where it is the sole carrier — this one came through a Slack gateway that
      // writes both.
      const structuredOnly = structuredClone(
        tasksAskUser,
      ) as typeof tasksAskUser;
      const decision = structuredOnly.data[0].history.find(
        item => item.messageId === 'm-decision-1',
      ) as { parts: unknown[] };
      decision.parts = decision.parts.filter(
        part => (part as { kind?: string }).kind !== 'text',
      );

      await render(structuredOnly, 'SRE Agent');

      expect(
        screen.getByText(/Still no reply to messages with image/),
      ).toBeInTheDocument();
    });

    it('recovers the reply when the text part is present but blank', async () => {
      // A blank text part is not the user's words: the text run trims to nothing
      // and renders no message at all, so treating it as "there is text" skipped
      // the structured fallback and lost the reply entirely.
      const blankText = structuredClone(tasksAskUser) as typeof tasksAskUser;
      const decision = blankText.data[0].history.find(
        item => item.messageId === 'm-decision-1',
      ) as { parts: unknown[] };
      decision.parts = decision.parts.map(part =>
        (part as { kind?: string }).kind === 'text'
          ? { kind: 'text', text: '   ' }
          : part,
      );

      await render(blankText, 'SRE Agent');

      expect(
        screen.getByText(/Still no reply to messages with image/),
      ).toBeInTheDocument();
    });

    it('reports an unanswered question as awaiting a reply', async () => {
      const pending = structuredClone(tasksAskUser) as typeof tasksAskUser;
      pending.data[0].history = pending.data[0].history.filter(
        item => item.messageId !== 'm-decision-1',
      );

      await render(pending, 'SRE Agent');

      expect(screen.getByText('Awaiting a reply')).toBeInTheDocument();
    });
  });

  describe('a turn that failed', () => {
    it('shows why, under the agent’s name', async () => {
      // The reason lives only on the failed task's status.message. Before it was
      // read, this session rendered as two user messages with nothing under them.
      await render(tasksFailed, 'gpt6');

      expect(
        screen.getAllByText('Could not get an answer from the model'),
      ).toHaveLength(2);
      expect(
        screen.getAllByText(
          /Try again, or ask your platform team for help if this continues/,
        ),
      ).toHaveLength(2);
      expect(screen.getAllByText('gpt6').length).toBeGreaterThan(0);
    });

    it('is not trace, so there is nothing to fold away or expand', async () => {
      // A failed turn is the turn's outcome: always in view, never behind a
      // summary or an expander.
      await render(tasksFailed);

      expect(
        screen.queryByTestId('timeline-work-summary'),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', {
          name: /Could not get an answer from the model/,
        }),
      ).not.toBeInTheDocument();
    });
  });

  it('offers no expander for an entry with nothing behind it', async () => {
    // The approval in this fixture carries proposed arguments, so in the
    // technical register it *is* expandable. Strip them and it must render as a
    // plain row even there: an accordion that opens onto an empty panel invites
    // a click and answers with nothing.
    const timeline = timelineFor(tasksApproval);
    const stripped = {
      ...timeline,
      items: timeline.items.map(item =>
        item.kind === 'approval' ? { ...item, args: undefined } : item,
      ),
    };

    await renderInTestApp(
      <SessionTimeline timeline={stripped} agentName="Issue tracker" />,
    );

    // Still shown, and still carries its verdict.
    expect(screen.getByText('Approval requested')).toBeInTheDocument();
    expect(screen.getByText('Approved')).toBeInTheDocument();
    // But not as something you can open.
    expect(
      screen.queryByRole('button', { name: /Approval requested/ }),
    ).not.toBeInTheDocument();
  });

  it('folds out an approval’s exact proposed call in place', async () => {
    await render(tasksApproval);

    const trigger = screen.getByRole('button', { name: /Approval requested/ });
    await userEvent.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const panel = panelFor(trigger);
    // The exact identifier the plain header put in words.
    expect(panel).toHaveTextContent('flux_reconcile');
    // Labelled "proposed", because these are arguments the agent asked to run —
    // not something it did.
    expect(panel).toHaveTextContent('Proposed arguments');
  });

  it('names a delegation and its token cost', async () => {
    await render(tasksV099);

    // The lone delegation folds under its summary (T40); the row is inside.
    await userEvent.click(
      screen.getByRole('button', { name: /Asked 1 agent/ }),
    );

    expect(screen.getByText('Delegated to sre-agent')).toBeInTheDocument();
    expect(screen.getByText('3.1k tokens')).toBeInTheDocument();
  });

  it('shows one relative timestamp per turn, not per item', async () => {
    // A2A messages carry no time of their own and kagent's events cannot be
    // correlated with them, so a task's timestamp is the finest granularity there
    // is. Two turns in the fixture means two markers, not one per item. The
    // exact time is the marker's hover.
    await render(tasksV099);

    const markers = screen.getAllByText(/ ago$/);
    expect(markers).toHaveLength(2);
    // Labelled, so the first one under the header's "Started …" does not read
    // as an unexplained second timestamp.
    expect(
      markers.map(m => m.closest('[class*="turnTime"]')?.textContent),
    ).toEqual([
      expect.stringMatching(/^Turn 1 · .+ ago$/),
      expect.stringMatching(/^Turn 2 · .+ ago$/),
    ]);
  });

  describe('a stalled turn', () => {
    const since = Date.parse('2026-09-13T13:52:00Z');

    it('replaces the working row with when progress last came, and a cancel', async () => {
      // Relative to the real clock, which the row reads: taken as the test
      // runs, not when the file is collected.
      const stalledSince = Date.now() - 12 * 60 * 1000;
      const onCancelTurn = jest.fn();
      await renderInTestApp(
        <DateTimeZoneProvider timeZone="local">
          <SessionTimeline
            timeline={timelineFor(tasksV099)}
            agentName="Issue tracker"
            // The page never passes both; if it did, the stall must win — a
            // spinner next to "no progress" contradicts itself.
            isAgentWorking
            stalledSince={stalledSince}
            onCancelTurn={onCancelTurn}
          />
        </DateTimeZoneProvider>,
      );

      expect(screen.queryByText('Working…')).not.toBeInTheDocument();
      // Relative, so a stall from yesterday does not read as today; the
      // date and time on hover.
      expect(screen.getByText(/last reported progress/)).toHaveTextContent(
        'The agent last reported progress 12 minutes ago.',
      );
      const time = screen.getByText('12 minutes ago');
      expect(time).toHaveAttribute(
        'title',
        formatLocalDateFull(new Date(stalledSince)),
      );
      // It ticks every minute: kept out of the status's announcements, so
      // the stall is announced once.
      expect(time.closest('[role="status"]')).not.toBeNull();
      expect(time).toHaveAttribute('aria-live', 'off');

      await userEvent.click(
        screen.getByRole('button', { name: 'Stop the turn' }),
      );
      expect(onCancelTurn).toHaveBeenCalledTimes(1);
    });

    it('states the stall without a cancel when the turn is not known', async () => {
      await renderInTestApp(
        <SessionTimeline
          timeline={timelineFor(tasksV099)}
          agentName="Issue tracker"
          stalledSince={since}
        />,
      );

      expect(screen.getByText(/last reported progress/)).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Stop the turn' }),
      ).not.toBeInTheDocument();
    });

    it('shows the stall on a session whose only message is the stalled one', async () => {
      // The reply to a session's first message has an empty conversation to
      // appear into — the stall row must not be lost with the empty state.
      await renderInTestApp(
        <SessionTimeline
          timeline={timelineFor(tasksEmpty)}
          agentName="Issue tracker"
          stalledSince={since}
          onCancelTurn={jest.fn()}
        />,
      );

      expect(screen.getByText(/last reported progress/)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Stop the turn' }),
      ).toBeInTheDocument();
    });
  });

  it('renders an empty state for a session that never ran', async () => {
    await render(tasksEmpty);

    expect(
      screen.getByText('This session has no messages yet.'),
    ).toBeInTheDocument();
    // No control to offer when there is no activity to govern.
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('warns when messages could not be read', async () => {
    const timeline = timelineFor(tasksV099);
    await renderInTestApp(
      <SessionTimeline
        timeline={{ ...timeline, skippedMessages: 2 }}
        agentName="Issue tracker"
      />,
    );

    expect(
      screen.getByText('Could not read some messages'),
    ).toBeInTheDocument();
    expect(screen.getByText(/2 messages/)).toBeInTheDocument();
  });

  it('warns when *every* message could not be read', async () => {
    // The case the warning exists for. A session whose entire history fails to
    // parse yields no items at all, so an empty-state early return would swallow
    // the warning and report total data loss as an ordinary empty session.
    await renderInTestApp(
      <SessionTimeline
        timeline={{
          items: [],
          tokens: { total: 0, prompt: 0, completion: 0 },
          skippedMessages: 3,
        }}
      />,
    );

    expect(
      screen.getByText('Could not read some messages'),
    ).toBeInTheDocument();
    expect(screen.getByText(/3 messages/)).toBeInTheDocument();
    // And it must not claim there were none.
    expect(
      screen.queryByText('This session has no messages yet.'),
    ).not.toBeInTheDocument();
  });

  it('renders every turn when a task index repeats non-contiguously', async () => {
    // `groupIntoTurns` deliberately groups on runs rather than on the index, so
    // this input produces two separate turns numbered 0. Both must render, and
    // must not collide: React would then be free to reconcile the second against
    // the first and render one turn's entries under the other's timestamp.
    const consoleError = jest.spyOn(console, 'error').mockImplementation();

    await renderInTestApp(
      <SessionTimeline
        timeline={{
          items: [
            {
              kind: 'user-message',
              id: '0:0:0',
              taskIndex: 0,
              at: '2026-07-23T16:05:00Z',
              text: 'first turn',
            },
            {
              kind: 'user-message',
              id: '1:0:1',
              taskIndex: 1,
              at: '2026-07-23T16:06:00Z',
              text: 'second turn',
            },
            {
              kind: 'user-message',
              id: '0:1:2',
              taskIndex: 0,
              at: '2026-07-23T16:07:00Z',
              text: 'back to the first index',
            },
          ],
          tokens: { total: 0, prompt: 0, completion: 0 },
          skippedMessages: 0,
        }}
      />,
    );

    expect(screen.getByText('first turn')).toBeInTheDocument();
    expect(screen.getByText('second turn')).toBeInTheDocument();
    expect(screen.getByText('back to the first index')).toBeInTheDocument();
    expect(screen.getAllByText(/ ago$/)).toHaveLength(3);

    // Filtered to the duplicate-key warning: rendering here also trips MUI v4's
    // pre-existing `findDOMNode` deprecation notice, which is not ours.
    const duplicateKeyWarnings = consoleError.mock.calls.filter(([first]) =>
      String(first).includes('same key'),
    );
    expect(duplicateKeyWarnings).toHaveLength(0);
    consoleError.mockRestore();
  });

  describe('the working indicator', () => {
    it('is absent unless the agent is working', async () => {
      await render(tasksV099);

      expect(screen.queryByText('Working…')).not.toBeInTheDocument();
    });

    it('ends the conversation with it while the agent works', async () => {
      // Where the reply will appear, which is the point: without it a sent
      // message sits there with nothing to say anything is happening.
      await render(tasksV099, 'Issue tracker', true);

      expect(screen.getByText('Working…')).toBeInTheDocument();
    });

    it('shows it on a session with no messages yet', async () => {
      // The reply to a session's first message has an empty conversation to
      // appear into, which is exactly when there is least other evidence.
      await render(tasksEmpty, 'Issue tracker', true);

      expect(
        screen.getByText('This session has no messages yet.'),
      ).toBeInTheDocument();
      expect(screen.getByText('Working…')).toBeInTheDocument();
    });
  });
});

describe('SessionTimeline — with tool activity hidden (S9)', () => {
  function timelineOf(items: TimelineItem[]): Timeline {
    return {
      items,
      tokens: { total: 0, prompt: 0, completion: 0 },
      skippedMessages: 0,
    };
  }

  const turn = [
    { kind: 'user-message', id: 'u', taskIndex: 0, text: 'Reconcile it' },
    { kind: 'reasoning', id: 'r', taskIndex: 0, text: 'Thinking it over' },
    {
      kind: 'tool-call',
      id: 't',
      taskIndex: 0,
      toolName: 'flux_reconcile',
      isPending: false,
    },
    {
      kind: 'agent-call',
      id: 'd',
      taskIndex: 0,
      agentId: 'sre_agent',
      isPending: false,
    },
    {
      kind: 'approval',
      id: 'a1',
      taskIndex: 0,
      asks: 'approval',
      toolName: 'flux_suspend',
      verdict: 'approved',
    },
    { kind: 'agent-message', id: 'm', taskIndex: 0, text: 'Reconciled.' },
  ] as TimelineItem[];

  it('leaves only the conversation', async () => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineOf(turn)}
        agentName="SRE"
        showToolActivity={false}
      />,
    );

    expect(screen.getByText('Reconcile it')).toBeInTheDocument();
    expect(screen.getByText('Reconciled.')).toBeInTheDocument();
    expect(
      screen.queryByTestId('timeline-work-summary'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Reasoning')).not.toBeInTheDocument();
    // A permission already decided is how the work went, not conversation.
    expect(screen.queryByText('Approval requested')).not.toBeInTheDocument();
    // The agent still speaks under its name.
    expect(screen.getByText('SRE')).toBeInTheDocument();
  });

  it('shows everything when on, as before', async () => {
    await renderInTestApp(
      <SessionTimeline timeline={timelineOf(turn)} agentName="SRE" />,
    );

    expect(screen.getByTestId('timeline-work-summary')).toBeInTheDocument();
    expect(screen.getByText('Approval requested')).toBeInTheDocument();
  });

  const unanswered = {
    kind: 'approval',
    id: 'a2',
    taskIndex: 0,
    asks: 'approval',
    toolName: 'flux_suspend',
  } as TimelineItem;

  it('keeps the request the session waits on the person for', async () => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineOf([turn[0], turn[2], unanswered])}
        agentName="SRE"
        showToolActivity={false}
        isAwaitingPerson
      />,
    );

    expect(screen.getByText('Approval requested')).toBeInTheDocument();
    expect(screen.getByText('Awaiting a decision')).toBeInTheDocument();
    expect(
      screen.queryByTestId('timeline-work-summary'),
    ).not.toBeInTheDocument();
  });

  it('hides an unanswered request the session no longer waits on', async () => {
    // A verdict in words the parser does not know, or a turn that failed or
    // was canceled after the request, leaves no verdict; it waits on nobody.
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineOf([
          turn[0],
          unanswered,
          { kind: 'agent-message', id: 'm2', taskIndex: 0, text: 'Done.' },
        ] as TimelineItem[])}
        agentName="SRE"
        showToolActivity={false}
      />,
    );

    expect(screen.queryByText('Approval requested')).not.toBeInTheDocument();
    expect(screen.getByText('Done.')).toBeInTheDocument();
  });

  it('keeps only the newest unanswered request while the person is asked', async () => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineOf([
          turn[0],
          { ...unanswered, id: 'stale' } as TimelineItem,
          { kind: 'user-message', id: 'u2', taskIndex: 1, text: 'Go on' },
          { ...unanswered, id: 'open', taskIndex: 1 } as TimelineItem,
        ] as TimelineItem[])}
        agentName="SRE"
        showToolActivity={false}
        isAwaitingPerson
      />,
    );

    expect(screen.getAllByText('Approval requested')).toHaveLength(1);
    expect(screen.getAllByTestId('timeline-approval')).toHaveLength(1);
  });

  it('leaves no marker over a turn of nothing but work', async () => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineOf([
          turn[0],
          { ...turn[2], id: 't2', taskIndex: 1 } as TimelineItem,
          { kind: 'user-message', id: 'u3', taskIndex: 2, text: 'Thanks' },
        ] as TimelineItem[])}
        agentName="SRE"
        showToolActivity={false}
      />,
    );

    expect(screen.getByText(/^Turn 1/)).toBeInTheDocument();
    expect(screen.queryByText(/^Turn 2/)).not.toBeInTheDocument();
    // The turns around it keep their numbers.
    expect(screen.getByText(/^Turn 3/)).toBeInTheDocument();
  });

  it('keeps a question the person answered, so the reply answers something', async () => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineFor(tasksAskUser)}
        agentName="SRE Agent"
        showToolActivity={false}
      />,
    );

    expect(
      screen.getByText('Which management cluster should I look at?'),
    ).toBeInTheDocument();
    expect(screen.getByText('Responded')).toBeInTheDocument();
  });

  it('keeps a pending question', async () => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineFor(tasksAskUserPending)}
        agentName="SRE Agent"
        showToolActivity={false}
      />,
    );

    expect(screen.getByText('User input requested')).toBeInTheDocument();
    expect(screen.getByText('Awaiting a reply')).toBeInTheDocument();
  });

  it('names no agent over a turn whose agent side is all activity', async () => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineOf(turn.slice(0, 4))}
        agentName="SRE"
        showToolActivity={false}
      />,
    );

    expect(screen.getByText('Reconcile it')).toBeInTheDocument();
    expect(screen.queryByText('SRE')).not.toBeInTheDocument();
  });

  it('still says the agent is working', async () => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineOf([
          turn[0],
          { ...turn[2], isPending: true } as TimelineItem,
        ])}
        agentName="SRE"
        isAgentWorking
        showToolActivity={false}
      />,
    );

    expect(screen.getByText('Working…')).toBeInTheDocument();
    expect(
      screen.queryByTestId('timeline-work-summary'),
    ).not.toBeInTheDocument();
  });
});

describe('a lost stream', () => {
  it('says the stream is being picked up again, in place of Working…', async () => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineFor(tasksV099)}
        agentName="Issue tracker"
        isAgentWorking
        streamLost="reconnecting"
      />,
    );

    expect(screen.queryByText('Working…')).not.toBeInTheDocument();
    expect(
      screen.getByText('The live view was interrupted. Reconnecting…'),
    ).toBeInTheDocument();
  });

  it('says the result is being checked, in place of Working…', async () => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineFor(tasksV099)}
        agentName="Issue tracker"
        isAgentWorking
        streamLost="checking"
      />,
    );

    expect(screen.queryByText('Working…')).not.toBeInTheDocument();
    expect(
      screen.getByText('Could not restore the live view. Checking the result…'),
    ).toBeInTheDocument();
  });

  it('says the turn is followed without its preview', async () => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineFor(tasksV099)}
        agentName="Issue tracker"
        isAgentWorking
        streamLost="following"
      />,
    );

    expect(screen.queryByText('Working…')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        /Could not restore the live view. The agent is still working/,
      ),
    ).toBeInTheDocument();
  });

  it('says nothing about the stream when the agent is not working', async () => {
    // The row exists to describe a turn in progress; a finished turn has no
    // row, whatever became of its stream.
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineFor(tasksV099)}
        agentName="Issue tracker"
        streamLost="following"
      />,
    );

    expect(screen.queryByText(/live view/)).not.toBeInTheDocument();
  });

  it('yields to a stall', async () => {
    // The page passes at most one of the two; if both arrive the stall wins,
    // as it does over the plain working row.
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineFor(tasksV099)}
        agentName="Issue tracker"
        isAgentWorking
        streamLost="following"
        stalledSince={Date.parse('2026-09-13T13:52:00Z')}
      />,
    );

    expect(screen.queryByText(/live view/)).not.toBeInTheDocument();
    expect(screen.getByText(/last reported progress/)).toBeInTheDocument();
  });
});

describe('status rows', () => {
  // The session page's jump button skips these when it measures where the
  // conversation ends: a spinner is not something new to read.
  it.each([
    ['Working…', { isAgentWorking: true }, 'Working…'],
    [
      'a lost stream',
      { isAgentWorking: true, streamLost: 'reconnecting' as const },
      /Reconnecting/,
    ],
    [
      'a stall',
      { stalledSince: Date.parse('2026-09-13T13:52:00Z') },
      /last reported progress/,
    ],
  ])('marks %s as a status row', async (_row, props, text) => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineFor(tasksV099)}
        agentName="Issue tracker"
        {...props}
      />,
    );

    const row = document.querySelector(`[${STATUS_ROW_ATTRIBUTE}]`);
    expect(row).toContainElement(screen.getByText(text));
    // Only the row: no content of the conversation is inside it.
    expect(document.querySelectorAll(`[${STATUS_ROW_ATTRIBUTE}]`)).toHaveLength(
      1,
    );
    expect(row?.querySelector('[data-turn-index]')).toBeNull();
  });
});

describe('SessionTimeline — a turn the runtime failed', () => {
  it('says the runtime could not be reached, in the portal’s words', async () => {
    // On gazelle the person read `actor "ai-…" request timed out` and nothing
    // else — an actor name and "timed out". The entry now says whose failure it
    // is and keeps the runtime's words as the evidence.
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineFor(tasksRuntimeLost)}
        agentName="Grill master"
      />,
    );

    expect(
      screen.getAllByText('Could not reach the agent’s runtime'),
    ).toHaveLength(2);
    expect(
      screen.getAllByText(
        /could not bring the agent’s runtime back to answer this message/,
      ),
    ).toHaveLength(2);
    expect(
      screen.getAllByText(/The runtime said: actor "ai-01a09e86/),
    ).toHaveLength(2);
    expect(screen.queryByText('This turn failed')).not.toBeInTheDocument();
    for (const entry of screen.getAllByTestId('timeline-turn-failed')) {
      expect(entry).toHaveAttribute('data-runtime-lost', 'true');
    }
  });

  it('leaves the agent’s own failure worded as before', async () => {
    await renderInTestApp(
      <TimelineEntry
        item={{
          kind: 'turn-failed',
          id: '0:ended:1',
          taskIndex: 0,
          state: 'failed',
          reason: 'Harness runtime execution failed',
        }}
      />,
    );

    expect(screen.getByText('This turn failed')).toBeInTheDocument();
    expect(
      screen.getByText('Harness runtime execution failed'),
    ).toBeInTheDocument();
    const entry = screen.getByTestId('timeline-turn-failed');
    expect(entry).not.toHaveAttribute('data-runtime-lost');
    expect(entry).not.toHaveAttribute('data-model-unavailable');
  });
});

describe('SessionTimeline — a turn the model provider failed', () => {
  const INVALID_KEY =
    'llm error response (code STREAM_ERROR): "POST \\"http://agentgateway.agent-platform.svc:8081/v1/messages\\": 401 Unauthorized (Request-ID: req_011CgszuDCqiu7fWDhLTw29G) {\\"type\\":\\"error\\",\\"error\\":{\\"type\\":\\"authentication_error\\",\\"message\\":\\"invalid x-api-key\\"},\\"request_id\\":\\"req_011CgszuDCqiu7fWDhLTw29G\\"}"';

  function providerFailedTurn(reason: string): TimelineItem {
    return {
      kind: 'turn-failed',
      id: '0:ended:1',
      taskIndex: 0,
      state: 'failed',
      reason,
    };
  }

  it('says the provider refused the credentials, in the portal’s words', async () => {
    await renderInTestApp(
      <TimelineEntry item={providerFailedTurn(INVALID_KEY)} />,
    );

    expect(
      screen.getByText('Could not get an answer from the model'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'The agent could not access its model. Ask your platform team to check the model’s credentials and permissions.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('This turn failed')).not.toBeInTheDocument();
    expect(screen.getByTestId('timeline-turn-failed')).toHaveAttribute(
      'data-model-unavailable',
      'true',
    );
  });

  it('keeps kagent’s words folded under Technical details', async () => {
    await renderInTestApp(
      <TimelineEntry item={providerFailedTurn(INVALID_KEY)} />,
    );

    expect(screen.queryByText(/agentgateway\.agent-platform/)).toBeNull();

    await userEvent.click(
      screen.getByRole('button', { name: 'Technical details' }),
    );

    expect(screen.getByText(INVALID_KEY)).toBeVisible();
  });

  it('opens and closes technical details from the keyboard without losing focus', async () => {
    const user = userEvent.setup();
    await renderInTestApp(
      <TimelineEntry item={providerFailedTurn(INVALID_KEY)} />,
    );
    const details = screen.getByRole('button', { name: 'Technical details' });
    await user.tab();
    expect(details).toHaveFocus();
    expect(screen.queryByText(INVALID_KEY)).not.toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(details).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(INVALID_KEY)).toBeVisible();
    expect(details).toHaveFocus();
    await user.keyboard(' ');
    expect(details).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(INVALID_KEY)).not.toBeInTheDocument();
    expect(details).toHaveFocus();
  });

  it('says the provider could not answer when it did not refuse the credentials', async () => {
    await renderInTestApp(
      <TimelineEntry
        item={providerFailedTurn(
          'llm error response (code STREAM_ERROR): "anthropic API error: 529 overloaded"',
        )}
      />,
    );

    expect(
      screen.getByText(
        /^Try again, or ask your platform team for help if this continues\./,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/check the model’s credentials and permissions/),
    ).toBeNull();
  });
});

describe('SessionTimeline — a turn the person canceled', () => {
  /** The shape a live session gave: the message, and nothing under it. */
  const canceledTasks = {
    data: [
      {
        id: 'task-canceled',
        status: { state: 'canceled', timestamp: '2026-09-18T05:56:07.729Z' },
        history: [
          {
            messageId: 'm-canceled-1',
            role: 'user',
            parts: [{ text: 'Could a node pool sit in another region?' }],
          },
        ],
      },
    ],
  };

  it('says the turn was stopped rather than leaving the message unanswered', async () => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineFor(canceledTasks)}
        agentName="sre-agent"
      />,
    );

    expect(
      screen.getByText('Could a node pool sit in another region?'),
    ).toBeInTheDocument();
    expect(screen.getByText('This turn was canceled')).toBeInTheDocument();
  });

  it('says nothing about how far the turn got', async () => {
    // kagent keeps what a canceled turn had already streamed, as an artifact,
    // which `toWireTask` merges into the history — so the agent's half-written
    // reply is often directly above this entry. A line here about the turn having
    // been stopped "before the agent replied" contradicted what the reader could
    // see. Mirrors the captured fixture `task.canceled.kagent-4a91c273.json`.
    // In the API v2 shape, which is where artifacts exist at all: a v1 list is
    // discriminated by `tasks` rather than `data`, and only that path translates.
    const withPartialReply = {
      tasks: [
        {
          id: 'task-canceled',
          status: {
            state: 'TASK_STATE_CANCELED',
            timestamp: '2026-09-18T05:56:07.729Z',
          },
          history: [
            {
              messageId: 'm-canceled-1',
              role: 'ROLE_USER',
              parts: [{ text: 'Could a node pool sit in another region?' }],
              metadata: {
                'kagent.dev/timeline-position': '2026-09-18T05:56:03.078Z',
              },
            },
          ],
          artifacts: [
            {
              artifactId: 'a-partial',
              parts: [{ text: 'A node pool in another region is' }],
              metadata: {
                adk_author: 'sre-agent',
                'kagent.dev/timeline-position': '2026-09-18T05:56:05.011Z',
              },
            },
          ],
        },
      ],
    };
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineFor(withPartialReply)}
        agentName="sre-agent"
      />,
    );

    expect(
      screen.getByText('A node pool in another region is'),
    ).toBeInTheDocument();
    expect(screen.getByText('This turn was canceled')).toBeInTheDocument();
    expect(screen.queryByText(/before the agent replied/)).toBeNull();
    expect(screen.queryByText(/recorded no reason/)).toBeNull();
  });

  it('does not dress a cancel up as a failure', async () => {
    // Stopping a turn that is taking too long is the ordinary way out of it, not
    // an error — and the runtime-lost notice keys off the failed entry, which a
    // cancel is not.
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineFor(canceledTasks)}
        agentName="sre-agent"
      />,
    );

    expect(screen.queryByText('This turn failed')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('timeline-turn-failed'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('timeline-turn-canceled')).toBeInTheDocument();
  });

  it('stays in view beside folded work — it is the turn’s outcome, not trace', async () => {
    // How the turn ended must never disappear behind a summary — otherwise the
    // page is back to a message that went unanswered for no visible reason.
    const working = timelineFor(tasksV099);
    const canceled = timelineFor(canceledTasks);
    await renderInTestApp(
      <SessionTimeline
        timeline={{
          ...working,
          items: [...working.items, ...canceled.items],
        }}
        agentName="sre-agent"
      />,
    );

    expect(screen.getByTestId('timeline-turn-canceled')).toBeVisible();
    expect(
      screen.getByRole('button', { name: /Used 2 tools/ }),
    ).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('SessionTimeline — an attached file', () => {
  // A real 1×1 PNG: the preview reads its header for the dimensions.
  const PNG_BYTES = (attachmentPngV2.part as { file: { bytes: string } }).file
    .bytes;

  function withAttachment(file: Record<string, unknown>) {
    return {
      data: [
        {
          id: 'task-1',
          status: { state: 'completed', timestamp: '2026-09-15T10:00:00Z' },
          history: [
            {
              kind: 'message',
              messageId: 'message-1',
              role: 'user',
              parts: [
                { kind: 'text', text: 'Look at this' },
                { kind: 'file', file },
              ],
            },
          ],
        },
      ],
    };
  }

  it('shows an image the bytes say is one', async () => {
    await render(
      withAttachment({
        name: 'shot.png',
        mimeType: 'image/png',
        bytes: PNG_BYTES,
      }),
    );

    const image = screen.getByRole('img', { name: 'shot.png' });
    expect(image).toHaveAttribute('src', `data:image/png;base64,${PNG_BYTES}`);
  });

  it('never renders an SVG as an image, even when it claims to be a PNG', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

    await render(
      withAttachment({
        name: 'harmless.png',
        mimeType: 'image/png',
        bytes: svg.toString('base64'),
      }),
    );

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(
      screen.getByText(/only PNG, JPEG, GIF and WebP images are shown/),
    ).toBeInTheDocument();
  });

  it('says what it cannot show, rather than dropping it silently', async () => {
    await render(
      withAttachment({
        name: 'shot.png',
        mimeType: 'image/png',
        bytes: 'not base64!',
      }),
    );

    expect(screen.getByText('shot.png')).toBeInTheDocument();
    expect(screen.getByText(/contents could not be read/)).toBeInTheDocument();
    // Nothing to click: an untrusted file is not offered for download.
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('is conversation, so opening the work does not disturb it', async () => {
    // The file someone attached is part of what was said, not part of the
    // agent's trace — it never folds under a work summary.
    const conversation = timelineFor(tasksV099);
    const attachment = timelineFor(
      withAttachment({ name: 'shot.png', bytes: PNG_BYTES }),
    );
    await renderInTestApp(
      <SessionTimeline
        timeline={{
          ...conversation,
          items: [...conversation.items, ...attachment.items],
        }}
        agentName="Issue tracker"
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: /Used 2 tools/ }));

    expect(screen.getByRole('img', { name: 'shot.png' })).toBeInTheDocument();
  });

  it('captions an image with the type its bytes carry, not the declared one', async () => {
    await render(
      withAttachment({
        name: 'shot.png',
        mimeType: 'application/octet-stream',
        bytes: PNG_BYTES,
      }),
    );

    const caption = screen.getByTestId('timeline-attachment');
    expect(caption).toHaveTextContent('image/png');
    expect(caption).not.toHaveTextContent('application/octet-stream');
  });

  it("marks the type on a file with no preview as the sender's claim", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

    await render(
      withAttachment({
        name: 'harmless.png',
        mimeType: 'image/png',
        bytes: svg.toString('base64'),
      }),
    );

    expect(screen.getByText(/declared as image\/png/)).toBeInTheDocument();
  });

  it("keeps the user's file on the user's side and the agent's name on its reply", async () => {
    const fixture = withAttachment({ name: 'shot.png', bytes: PNG_BYTES });
    fixture.data[0].history.push({
      kind: 'message',
      messageId: 'message-2',
      role: 'agent',
      parts: [{ kind: 'text', text: 'That is a screenshot.' }],
    } as never);

    await render(fixture);

    const order = [
      ...document.querySelectorAll(
        '[data-testid^="timeline-"], [class*="authorHeader"]',
      ),
    ].map(el => el.getAttribute('data-testid') ?? 'agent-header');
    expect(order).toEqual([
      'timeline-user-message',
      'timeline-attachment',
      'agent-header',
      'timeline-agent-message',
    ]);
  });

  it('shows a file sent with an ask_user reply that has no text part', async () => {
    const structuredOnly = structuredClone(tasksAskUser) as typeof tasksAskUser;
    const decision = structuredOnly.data[0].history.find(
      item => item.messageId === 'm-decision-1',
    ) as { parts: unknown[] };
    decision.parts = [
      ...decision.parts.filter(
        part => (part as { kind?: string }).kind !== 'text',
      ),
      { kind: 'file', file: { name: 'shot.png', bytes: PNG_BYTES } },
    ];

    await render(structuredOnly, 'SRE Agent');

    expect(
      screen.getByText(/Still no reply to messages with image/),
    ).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'shot.png' })).toBeInTheDocument();
  });

  it('enlarges an image in the page and returns focus to it on close', async () => {
    await render(withAttachment({ name: 'shot.png', bytes: PNG_BYTES }));

    const enlarge = screen.getByRole('button', { name: 'Enlarge shot.png' });
    await userEvent.click(enlarge);

    const dialog = await screen.findByRole('dialog');
    const fullSize = within(dialog).getByRole('img', { name: 'shot.png' });
    expect(fullSize).toHaveAttribute(
      'src',
      `data:image/png;base64,${PNG_BYTES}`,
    );
    // Nothing leaves the page: no new tab, no download.
    expect(within(dialog).queryByRole('link')).not.toBeInTheDocument();
    // Focus stays inside while it is open.
    await userEvent.tab();
    await userEvent.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    await userEvent.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(enlarge).toHaveFocus();

    await userEvent.click(enlarge);
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Close',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(enlarge).toHaveFocus();
  });
});

describe('SessionTimeline — at 3 turns and at 300 (T39)', () => {
  /**
   * A session of `turnCount` turns, each a question, a run of two tool calls
   * folded under a summary, and a reply — the shape of a long agentic session.
   */
  function sessionOf(turnCount: number): Timeline {
    const items: TimelineItem[] = [];
    for (let turn = 0; turn < turnCount; turn++) {
      const at = new Date(
        Date.UTC(2026, 6, 23, 16, 0) + turn * 60_000,
      ).toISOString();
      const base = { at, taskIndex: turn };
      items.push(
        { ...base, kind: 'user-message', id: `${turn}:u`, text: `Q${turn}?` },
        {
          ...base,
          kind: 'tool-call',
          id: `${turn}:c1`,
          toolName: 'kubectl_get_pods',
          args: { namespace: 'default' },
          result: 'ok',
          isPending: false,
        },
        {
          ...base,
          kind: 'tool-call',
          id: `${turn}:c2`,
          toolName: 'kubectl_describe_pod',
          args: { name: 'web' },
          result: 'ok',
          isPending: false,
        },
        { ...base, kind: 'agent-message', id: `${turn}:a`, text: `A${turn}.` },
      );
    }
    return {
      items,
      tokens: { total: 0, prompt: 0, completion: 0 },
      skippedMessages: 0,
    };
  }

  const renderedTurns = () =>
    document.querySelectorAll('[data-turn-index]').length;

  it('renders a short session whole, with no paging chrome', async () => {
    await renderInTestApp(
      <SessionTimeline timeline={sessionOf(3)} agentName="sre-agent" />,
    );

    expect(renderedTurns()).toBe(3);
    expect(screen.getByText('Q0?')).toBeInTheDocument();
    expect(screen.getByText('A2.')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Show earlier activity/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('timeline-earlier-activity'),
    ).not.toBeInTheDocument();
    // Each turn's work is one folded line, its calls not mounted.
    expect(
      screen.getAllByRole('button', { name: /Used 2 tools/ }),
    ).toHaveLength(3);
    expect(
      screen.queryByRole('button', { name: /kubectl_get_pods/ }),
    ).not.toBeInTheDocument();
  });

  it('renders only the newest turns of a long session, and pages back on request', async () => {
    await renderInTestApp(
      <SessionTimeline timeline={sessionOf(300)} agentName="sre-agent" />,
    );

    // The newest RECENT_TURNS, ending at the latest reply.
    expect(renderedTurns()).toBe(RECENT_TURNS);
    expect(screen.getByText('A299.')).toBeInTheDocument();
    expect(screen.getByText(`Q${300 - RECENT_TURNS}?`)).toBeInTheDocument();
    expect(
      screen.queryByText(`Q${299 - RECENT_TURNS}?`),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Q0?')).not.toBeInTheDocument();
    // No folded trace is mounted: 600 tool calls, zero call rows.
    expect(
      screen.queryByRole('button', { name: /kubectl_get_pods/ }),
    ).not.toBeInTheDocument();

    // The control sits above the turns and says what it hides.
    const control = screen.getByTestId('timeline-earlier-activity');
    expect(control).toHaveTextContent(
      `${300 - RECENT_TURNS} earlier turns not shown`,
    );
    expect(
      control.compareDocumentPosition(
        document.querySelector('[data-turn-index]') as Node,
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await userEvent.click(
      screen.getByRole('button', { name: 'Show earlier activity' }),
    );

    // One page more, not the whole history.
    expect(renderedTurns()).toBe(2 * RECENT_TURNS);
    expect(screen.getByText(`Q${300 - 2 * RECENT_TURNS}?`)).toBeInTheDocument();
    expect(screen.getByTestId('timeline-earlier-activity')).toHaveTextContent(
      `${300 - 2 * RECENT_TURNS} earlier turns not shown`,
    );
  });

  it('keeps the newest turn live when the window hides older ones', async () => {
    // The newest run is found by its place in the whole session, not in the
    // window, so a working agent's progress still counts its steps.
    const timeline = sessionOf(300);
    const working = {
      ...timeline,
      items: timeline.items.filter(item => item.id !== '299:a'),
    };
    await renderInTestApp(
      <SessionTimeline
        timeline={working}
        agentName="sre-agent"
        isAgentWorking
      />,
    );

    const summaries = screen.getAllByRole('button', { name: /Used 2 tools/ });
    expect(summaries).toHaveLength(RECENT_TURNS);
    expect(summaries[summaries.length - 1]).toHaveTextContent('steps');
    expect(summaries[0]).not.toHaveTextContent('steps');
    for (const summary of summaries) {
      expect(summary).toHaveAttribute('aria-expanded', 'false');
    }
  });
});

describe('TimelineEntry — the connector of a tool call (UX review M2)', () => {
  const call = {
    kind: 'tool-call',
    id: 'c',
    taskIndex: 0,
    toolName: 'x_agentlab-mcp-kubernetes_get_pods',
    args: { namespace: 'default' },
    result: 'ok',
    isPending: false,
    via: 'Muster',
  } as TimelineItem;
  const connectorOf = (name: string) =>
    name.startsWith('x_agentlab-mcp-kubernetes_')
      ? {
          connector: 'kubernetes',
          tool: name.slice('x_agentlab-mcp-kubernetes_'.length),
        }
      : undefined;

  it('names the connector as Customize does in a plain row, never the gateway', async () => {
    await renderInTestApp(
      <TimelineEntry item={call} connectorOf={connectorOf} />,
    );

    const row = screen.getByRole('button', { name: /Get pods/ });
    expect(row).toHaveTextContent('kubernetes');
    expect(row).not.toHaveTextContent('via Muster');
    expect(row).not.toHaveTextContent('agentlab-mcp');
  });

  it('keeps the exact name and the proxy in a technical row', async () => {
    await renderInTestApp(
      <TimelineEntry item={call} connectorOf={connectorOf} technical />,
    );

    const row = screen.getByRole('button', {
      name: /x_agentlab-mcp-kubernetes_get_pods/,
    });
    expect(row).toHaveTextContent('via Muster');
  });

  const approval = {
    kind: 'approval',
    id: 'a',
    taskIndex: 0,
    asks: 'approval',
    toolName: 'x_agentlab-mcp-kubernetes_delete_pod',
    via: 'Muster',
    args: { namespace: 'default', name: 'web-0' },
  } as TimelineItem;

  it('names the proposed tool and its connector on an approval, with its arguments one fold-out away', async () => {
    await renderInTestApp(
      <TimelineEntry item={approval} connectorOf={connectorOf} />,
    );

    const row = screen.getByRole('button', { name: /Approval requested/ });
    expect(row).toHaveTextContent('Delete pod');
    expect(row).toHaveTextContent('kubernetes');
    expect(row).not.toHaveTextContent('Call tool');
    await userEvent.click(row);
    const panel = panelFor(row);
    expect(panel).toHaveTextContent('x_agentlab-mcp-kubernetes_delete_pod');
    expect(panel).toHaveTextContent('web-0');
  });

  it('says an approval goes through muster when no connector matches', async () => {
    await renderInTestApp(<TimelineEntry item={approval} />);

    const row = screen.getByRole('button', { name: /Approval requested/ });
    expect(row).toHaveTextContent('via Muster');
  });

  it('folds out a proxied approval without arguments, to read the exact tool', async () => {
    const { args: _args, ...argless } = approval as TimelineItem & {
      args?: unknown;
    };
    await renderInTestApp(
      <TimelineEntry
        item={argless as TimelineItem}
        connectorOf={connectorOf}
      />,
    );

    const row = screen.getByRole('button', { name: /Approval requested/ });
    await userEvent.click(row);
    expect(panelFor(row)).toHaveTextContent(
      'x_agentlab-mcp-kubernetes_delete_pod',
    );
  });

  it('keeps the exact name and the proxy on a technical approval', async () => {
    await renderInTestApp(
      <TimelineEntry item={approval} connectorOf={connectorOf} technical />,
    );

    const row = screen.getByRole('button', { name: /Approval requested/ });
    expect(row).toHaveTextContent('x_agentlab-mcp-kubernetes_delete_pod');
    expect(row).toHaveTextContent('via Muster');
  });
});

describe('SessionTimeline — a long user message', () => {
  // jsdom lays nothing out: one line of the bubble's text per line of the
  // message, and the cut's ten `lh` as ten of them.
  let layout: MockedCollapsibleLayout;
  beforeEach(() => {
    layout = mockCollapsibleLayout();
  });
  afterEach(() => layout.restore());

  const lines = (count: number, prefix = 'line') =>
    Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`).join('\n');
  const base = { taskIndex: 0, at: '2026-10-16T10:00:00Z' };
  const timeline = (items: TimelineItem[]): Timeline => ({
    items,
    tokens: { total: 0, prompt: 0, completion: 0 },
    skippedMessages: 0,
  });

  async function renderItems(items: TimelineItem[]) {
    await renderInTestApp(
      <SessionTimeline
        timeline={timeline(items)}
        agentName="Issue tracker"
        isAgentWorking={false}
      />,
    );
  }

  /** A timeline the test can replace, as a poll does. */
  async function renderChanging(first: TimelineItem[]) {
    let replace: (items: TimelineItem[]) => void = () => {};
    function Harness() {
      const [items, setItems] = useState(first);
      replace = setItems;
      return (
        <SessionTimeline
          timeline={timeline(items)}
          agentName="Issue tracker"
          isAgentWorking={false}
        />
      );
    }
    await renderInTestApp(<Harness />);
    return (items: TimelineItem[]) => act(() => replace(items));
  }

  it('cuts it to ten lines behind Show more, and opens and closes it in place', async () => {
    await renderItems([
      { ...base, kind: 'user-message', id: 'u', text: lines(40) },
    ]);

    const toggle = screen.getByRole('button', { name: 'Show more' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const region = panelFor(toggle);
    // Ten lines of the bubble's own text, at whatever size the browser sets.
    expect(region.style.maxHeight).toBe('10lh');
    // Cut, not removed: the whole message stays in the page for a screen
    // reader and for copying.
    expect(region).toHaveTextContent('line 40');
    // In the bubble, under the cut: after it, never over it.
    const bubble = screen.getByTestId('user-message-bubble');
    expect(bubble).toContainElement(toggle);
    expect(region).not.toContainElement(toggle);
    // Marked as a solid surface, which the agent shell's button fill leaves
    // out: the toggle takes the bubble's light foreground.
    expect(bubble).toHaveClass('agent-platform-solid-surface');
    expect(
      region.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await userEvent.click(toggle);
    const less = screen.getByRole('button', { name: 'Show less' });
    expect(less).toHaveAttribute('aria-expanded', 'true');
    expect(panelFor(less).style.maxHeight).toBe('');
    // At the end of the opened text, in the bubble still.
    expect(bubble).toContainElement(less);
    expect(panelFor(less)).not.toContainElement(less);

    await userEvent.click(less);
    expect(screen.getByRole('button', { name: 'Show more' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('opens from the keyboard', async () => {
    await renderItems([
      { ...base, kind: 'user-message', id: 'u', text: lines(40) },
    ]);

    screen.getByRole('button', { name: 'Show more' }).focus();
    await userEvent.keyboard('{Enter}');

    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('shows a message that fits whole, with no control', async () => {
    await renderItems([
      { ...base, kind: 'user-message', id: 'u', text: lines(10) },
    ]);

    expect(screen.getByText(/line 10/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Show more' }),
    ).not.toBeInTheDocument();
  });

  it('shows whole a message only a line or two past the cut', async () => {
    await renderItems([
      { ...base, kind: 'user-message', id: 'u', text: lines(12) },
    ]);

    expect(screen.getByText(/line 12/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Show more' }),
    ).not.toBeInTheDocument();
  });

  it('keeps each message open or closed on its own', async () => {
    await renderItems([
      { ...base, kind: 'user-message', id: 'u1', text: lines(40, 'first') },
      { ...base, kind: 'agent-message', id: 'a1', text: 'Noted.' },
      {
        ...base,
        taskIndex: 1,
        kind: 'user-message',
        id: 'u2',
        text: lines(40, 'second'),
      },
    ]);

    const [first, second] = screen.getAllByRole('button', {
      name: 'Show more',
    });
    await userEvent.click(second);

    expect(first).toHaveAttribute('aria-expanded', 'false');
    expect(second).toHaveAttribute('aria-expanded', 'true');
  });

  it('stays open when kagent’s copy of a sent message replaces the optimistic one', async () => {
    const text = lines(40);
    const replace = await renderChanging([
      {
        ...base,
        kind: 'user-message',
        id: 'pending:m1',
        messageId: 'm1',
        text,
      },
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));

    // The poll's item: the same message under a positional key.
    replace([
      { ...base, kind: 'user-message', id: '0:0:0', messageId: 'm1', text },
    ]);

    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('stays open while its turn is out of the window and back', async () => {
    const turn = (index: number): TimelineItem[] => [
      {
        ...base,
        taskIndex: index,
        kind: 'user-message',
        id: `${index}:u`,
        messageId: `m${index}`,
        text: index === 0 ? lines(40, 'opener') : `Q${index}?`,
      },
      {
        ...base,
        taskIndex: index,
        kind: 'agent-message',
        id: `${index}:a`,
        text: `A${index}.`,
      },
    ];
    const turns = (count: number) =>
      Array.from({ length: count }, (_, i) => turn(i)).flat();
    const replace = await renderChanging(turns(RECENT_TURNS));
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));

    // A new turn pushes the opener's out of the window, unmounting it.
    replace(turns(RECENT_TURNS + 1));
    expect(screen.queryByText(/opener 1/)).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Show earlier activity' }),
    );

    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('leaves the agent’s messages whole', async () => {
    await renderItems([
      { ...base, kind: 'user-message', id: 'u', text: 'Summarize it' },
      { ...base, kind: 'agent-message', id: 'a', text: lines(40) },
    ]);

    expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull();
  });
});

describe('egress refusals', () => {
  const at = '2026-10-19T10:42:00Z';
  const timeline = (refusal: Partial<TimelineItem>): Timeline => ({
    ...timelineFor(tasksEmpty),
    items: [
      { kind: 'user-message', id: 'u', taskIndex: 0, at, text: 'update' },
      {
        kind: 'egress-refused',
        id: 'r',
        taskIndex: 0,
        at,
        scheme: 'https',
        host: 'proxy.golang.org',
        port: 443,
        count: 3,
        ...refusal,
      } as TimelineItem,
      { kind: 'agent-message', id: 'a', taskIndex: 0, at, text: 'no' },
    ],
  });

  it('names the host, the agent and the count, with the remedy it is given', async () => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timeline({})}
        agentName="otter-coder"
        egressRemedyFor={() => ({
          kind: 'edit',
          editHref: '/customize/agents/lab/agents/otter-coder/edit',
        })}
      />,
    );

    const entry = screen.getByTestId('timeline-egress-refused');
    await userEvent.click(
      within(entry).getByRole('button', { name: /Outgoing connection/ }),
    );
    expect(
      within(entry).getByText(
        'Outgoing connection to proxy.golang.org blocked',
      ),
    ).toBeInTheDocument();
    expect(
      within(entry).getByText(
        /otter-coder is not allowed to reach this address · .* · 3 attempts/,
      ),
    ).toBeInTheDocument();
    expect(
      within(entry).getByText(
        /add https:\/\/proxy\.golang\.org to otter-coder’s Extra egress origins/,
      ),
    ).toBeInTheDocument();
    expect(
      within(entry).getByRole('link', { name: 'Edit otter-coder' }),
    ).toHaveAttribute('href', '/customize/agents/lab/agents/otter-coder/edit');
  });

  it('says raw TCP is not available, with no origin to add', async () => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timeline({
          scheme: 'tcp',
          host: '10.0.0.7',
          port: 22,
          count: 1,
        })}
        agentName="otter-coder"
      />,
    );

    const entry = screen.getByTestId('timeline-egress-refused');
    expect(
      within(entry).getByText(
        /Raw TCP connections are not available to agents · .* · 1 attempt$/,
      ),
    ).toBeInTheDocument();
    expect(
      within(entry).getByText(
        'No egress setting can allow it. If 10.0.0.7 offers HTTPS, have otter-coder use that instead.',
      ),
    ).toBeInTheDocument();
    expect(within(entry).queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('workspace setup notices', () => {
  it('shows a notice as a status of its turn, above the agent’s name and reply', async () => {
    await renderInTestApp(
      <SessionTimeline
        timeline={timelineFor(sessionWithNotices)}
        agentName="Claude Code"
      />,
    );

    const notices = screen.getAllByTestId('timeline-workspace-notice');
    expect(notices.map(notice => notice.dataset.severity)).toEqual([
      'warning',
      'info',
    ]);
    const replies = screen.getAllByTestId('timeline-agent-message');
    expect(replies.map(reply => reply.textContent)).toEqual([
      'No, the gh CLI is not installed here.',
      "I'm Claude.",
    ]);
    const [firstName] = screen.getAllByText('Claude Code');
    // Notice, then the agent's name, then its reply.
    expect(
      notices[0].compareDocumentPosition(firstName) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      firstName.compareDocumentPosition(replies[0]) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('renders the streamed notice as the polled one', async () => {
    const streamed = applyStreamEvent(createStreamTurn('user-1'), {
      statusUpdate: {
        taskId: 'task-1',
        contextId: 'ctx-1',
        status: {
          state: 'TASK_STATE_WORKING',
          message: {
            messageId: 'notice-1',
            role: 'ROLE_AGENT',
            parts: [{ text: NOTICE_STALE }],
          },
        },
      },
    });
    await renderInTestApp(
      <SessionTimeline
        timeline={{
          ...timelineFor(tasksEmpty),
          items: [
            { kind: 'user-message', id: 'u', taskIndex: 0, text: 'hi' },
            ...streamed.items,
          ],
        }}
        agentName="Claude Code"
        isAgentWorking
      />,
    );

    expect(
      within(screen.getByTestId('timeline-workspace-notice')).getByText(
        'Workspace setup: 3 repositories not updated',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('timeline-agent-message'),
    ).not.toBeInTheDocument();
  });

  describe('the turn the person just sent', () => {
    /** The `messageId` of the person's message in turn `index`. */
    const sentIn = (index: number) => {
      const turns = groupIntoTurns(timelineFor(tasksV099).items);
      const turn = turns[index < 0 ? turns.length + index : index];
      const message = turn.items.find(item => item.kind === 'user-message');
      expect(message?.messageId).toBeDefined();
      return message!.messageId!;
    };
    const renderReserved = async (reservedMessageId: string) => {
      const timeline = timelineFor(tasksV099);
      await renderInTestApp(
        <SessionTimeline
          timeline={timeline}
          agentName="Issue tracker"
          isAgentWorking
          reservedMessageId={reservedMessageId}
        />,
      );
      const turns = document.querySelectorAll<HTMLElement>('[data-turn-index]');
      return { turns, newest: turns[turns.length - 1] };
    };

    it('holds the room for its reply, with the Working row inside it', async () => {
      const { turns, newest } = await renderReserved(sentIn(-1));
      expect(newest).toHaveAttribute('data-reserved-turn');
      expect(
        [...turns].filter(turn => turn.hasAttribute('data-reserved-turn')),
      ).toHaveLength(1);
      expect(within(newest).getByText('Working…')).toBeInTheDocument();
    });

    it('holds no room once a later turn is the newest', async () => {
      const { turns, newest } = await renderReserved(sentIn(0));
      expect(turns.length).toBeGreaterThan(1);
      for (const turn of turns) {
        expect(turn).not.toHaveAttribute('data-reserved-turn');
      }
      // The Working row stays after the conversation, as without a reserve.
      expect(within(newest).queryByText('Working…')).not.toBeInTheDocument();
      expect(screen.getByText('Working…')).toBeInTheDocument();
    });
  });
});
