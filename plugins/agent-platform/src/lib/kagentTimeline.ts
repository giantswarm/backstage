import {
  a2aMessageWireSchema,
  A2aTaskWire,
  addTokenUsage,
  AttachmentPreview,
  ASK_USER_TOOL_NAME,
  claimEndedTurnMessage,
  ContextReading,
  CONFIRMATION_TOOL_NAME,
  describeSessionState,
  historyWithPendingPrompt,
  isAgentToolName,
  isFunctionCallPart,
  isFunctionResponsePart,
  isInternalToolName,
  isRecord,
  isThoughtPart,
  KagentAttachment,
  normalizeTimestamp,
  parseHistoryEntry,
  parsePart,
  readFunctionCall,
  readProposedCall,
  readFunctionResponse,
  readKagentMetadataString,
  readKagentTimelinePosition,
  readMessageText,
  readAttachment,
  readAttachmentPreview,
  readUsageReport,
  readNestedTokenUsage,
  readPartText,
  readTaskUsage,
  readTurnStatus,
  TokenUsage,
  TurnStatus,
  type MusterMetaCall,
  type MusterMetaRef,
  unwrapProxiedCall,
} from '@giantswarm/backstage-plugin-agent-platform-common';

import {
  readAskUserQuestions,
  readConfirmationHints,
  withoutHints,
} from './kagentConfirmation';
import { readWorkspaceNotice, WorkspaceNotice } from './workspaceNotice';

/** Fields every timeline item carries. */
type TimelineItemBase = {
  /** Stable React key, unique within a session. */
  id: string;
  /** RFC3339 when known; absent when neither the events nor the task had one. */
  at?: string;
  /**
   * Which agent emitted this, from `{adk,kagent}_author`. Worth showing when a
   * session involves several agents; usually the session's own agent.
   */
  author?: string;
  /** Index of the task this belongs to, so the UI can group by turn. */
  taskIndex: number;
  /**
   * The A2A `messageId` this came from, when it came from a message.
   *
   * Distinct from {@link id}, which is positional and only stable for React.
   * This is kagent's own identity for the message, and the only way to recognise
   * a specific message across reads — used to tell when a message we sent
   * ourselves has come back, so an optimistically rendered copy can be dropped.
   *
   * Absent on items that are not one message: a pending question read off
   * `status.message`, and answers recovered from a decision payload.
   */
  messageId?: string;
};

export type TimelineItem =
  | (TimelineItemBase & { kind: 'user-message'; text: string })
  | (TimelineItemBase & { kind: 'agent-message'; text: string })
  | (TimelineItemBase & { kind: 'reasoning'; text: string })
  | (TimelineItemBase & {
      kind: 'tool-call';
      /**
       * The tool actually invoked. For a call made through muster's `call_tool`
       * this is the **inner** tool, not the proxy — see `unwrapProxiedCall`.
       */
      toolName: string;
      /** The proxy the call travelled through, when it went through one. */
      via?: string;
      /**
       * Set when the call is one of muster's meta tools, `call_tool` included:
       * which one, and the name the agent called it by.
       */
      muster?: MusterMetaRef;
      args?: unknown;
      /** The tool's result, once its `function_response` was seen. */
      result?: unknown;
      /** True when no response ever arrived — the call is the last we know. */
      isPending: boolean;
    })
  | (TimelineItemBase & {
      kind: 'agent-call';
      /** kagent's encoded agent id, e.g. `kagent__NS__sre_agent`. */
      agentId: string;
      args?: unknown;
      result?: unknown;
      isPending: boolean;
      /** The delegated agent's own token usage, when it reported any. */
      tokens?: TokenUsage;
    })
  | (TimelineItemBase & {
      kind: 'approval';
      /**
       * What the agent actually asked for.
       *
       * ADK wraps both in the same confirmation request, but they read completely
       * differently: `'approval'` is "may I run this tool", `'input'` is a question
       * put to the user via `ask_user`. Discriminated here rather than by the UI
       * matching on a tool name, and kagent's own UI branches at the same point.
       */
      asks: 'approval' | 'input';
      /**
       * The tool the agent proposed to run, when the payload named one. For a
       * call proposed through muster's `call_tool` this is the **inner** tool,
       * as on a tool call.
       */
      toolName?: string;
      /** The proxy the proposed call would travel through, when it names one. */
      via?: string;
      /**
       * Set when the proposed call is one of muster's meta tools. Other than
       * for `call_tool`, {@link args} are the call's own, as Allow sends
       * them, and `muster.args` are the meta tool's, out of the wrapper.
       */
      muster?: MusterMetaCall;
      /**
       * The questions themselves, when this is an `ask_user`.
       *
       * Extracted here rather than left for the UI to dig out of {@link args},
       * because a question is the last thing the agent *said* — it belongs in the
       * conversation as prose, not behind an expander as JSON. Empty when the
       * payload used a shape we don't recognise, in which case the raw args remain
       * the only record and the UI falls back to showing them.
       */
      questions?: string[];
      args?: unknown;
      /** Undefined while the request is still unanswered. */
      verdict?: 'approved' | 'rejected';
    })
  | (TimelineItemBase & {
      kind: 'attachment';
      /** The file name kagent reported, when it reported one. */
      name?: string;
      /**
       * The type the sender declared.
       *
       * Carried so the entry can say what the file claims to be, and never used
       * to decide how to render it — see `readAttachmentPreview`.
       */
      declaredType?: string;
      /** Whether it can be shown, and as what. */
      preview: AttachmentPreview;
      /** Whether the attachment came from the user rather than the agent. */
      isUser: boolean;
    })
  | (TimelineItemBase & {
      /**
       * A turn that ended with no reply under it. Named for the case it was built
       * for, and kept that way because an e2e suite and the stream reducer address
       * it by this name — `state` says which ending it actually was.
       */
      kind: 'turn-failed';
      /**
       * The terminal state that ended the turn — `failed` or `rejected` (see
       * `FAILED_STATES`), `canceled` (see `CANCELED_STATE`), or `completed` for
       * a turn that ended with no output at all (`isUnansweredTurn`), as the
       * normalised key `describeSessionState` resolves. A cancel is not a
       * failure and the entry says so; it is here because it leaves the same
       * hole in the page.
       */
      state: string;
      /**
       * Why, in kagent's words, when it said; for an unanswered turn, the
       * model's stop reason when the runtime recorded one. The Go runtime writes the provider's
       * error to the failed task's `status.message` ("OpenAI chat completion
       * request failed: … 404 … model_not_found") and nowhere else. Absent when
       * the task carried no readable message: the turn still failed, and the
       * entry says so without inventing a reason.
       */
      reason?: string;
    })
  | (TimelineItemBase & {
      /**
       * A workspace setup notice: kagent's harness reporting on the session's
       * directory before the turn starts (see `workspaceNotice.ts`). It arrives
       * as an agent message but is not the agent's reply, so it is its own kind
       * and never counts as one.
       */
      kind: 'workspace-notice';
      notice: WorkspaceNotice;
    })
  | (TimelineItemBase & {
      /**
       * Connections the agent's egress policy refused during this turn, to one
       * destination. Not from kagent: the Substrate egress gateway counts them
       * per actor, and `withEgressRefusals` places them on their turn.
       */
      kind: 'egress-refused';
      /** `http`, `https` or `tcp`. */
      scheme: string;
      /** Absent when the gateway counted it without naming the host. */
      host?: string;
      port?: number;
      /** Refusals of this destination in this turn. */
      count: number;
    });

/**
 * A turn kagent marked completed with nothing from the agent in it, which the
 * timeline closes with an ending of state `completed` (see `readUnanswered`).
 */
export function isUnansweredTurn(item: TimelineItem): boolean {
  return item.kind === 'turn-failed' && item.state === 'completed';
}

/**
 * Whether an item is something the agent produced: what a turn without an
 * answer lacks. A workspace notice is the harness's, not the agent's.
 */
export function isAgentOutput(item: TimelineItem): boolean {
  switch (item.kind) {
    case 'agent-message':
    case 'reasoning':
    case 'tool-call':
    case 'agent-call':
    case 'approval':
      return true;
    case 'attachment':
      return !item.isUser;
    default:
      return false;
  }
}

/**
 * `items` without the unanswered ending of turn `taskIndex`. For a live merge
 * whose stream holds output of that turn the poll has not caught up with: the
 * turn has an answer after all.
 */
export function withoutUnansweredEnding(
  items: TimelineItem[],
  taskIndex: number,
): TimelineItem[] {
  return items.filter(
    item => !(isUnansweredTurn(item) && item.taskIndex === taskIndex),
  );
}

export type SessionTimeline = {
  items: TimelineItem[];
  /**
   * Total usage across the session: each task's usage extension total, else
   * its message-level bags, plus delegated agents.
   */
  tokens: TokenUsage;
  /**
   * The context indicator's reading: the largest model call of the newest turn
   * that reported usage. A turn's context only grows from call to call, so its
   * largest call is its newest root-agent call — and, unlike the newest bag,
   * it cannot be undercut by a small auxiliary or sub-agent call recorded in
   * the same turn, or by a bag that counts no tokens. (A compaction mid-turn
   * is the exception: the figure stays at the pre-compaction size until the
   * next turn.) Calls are never summed: each re-sends the whole context.
   * When any bag of the turn is a total over several calls, or the turn
   * reports only its task total (the claude and codex Harnesses), the turn's
   * reading is that total, `perCall: false` — no call's context is known. Delegated agents' nested usage is excluded: it belongs
   * to their own context. Undefined when no turn reported any usage.
   */
  context?: ContextReading;
  /**
   * History entries that failed to parse at all — genuine data loss, safe for the
   * UI to report as "N messages could not be read".
   *
   * Deliberately **excludes** well-formed entries that simply aren't messages
   * (artifact and status updates), which are a normal part of a healthy session.
   * Counting those would make the UI warn about sessions that are perfectly fine.
   */
  skippedMessages: number;
};

/**
 * One turn's context reading so far, given its next bag's: the larger of two
 * per-call readings, and a turn total (not per call) over anything, since a
 * turn that reports a total measures no call on its own.
 */
function foldContext(
  turn: ContextReading | undefined,
  next: ContextReading | undefined,
): ContextReading | undefined {
  if (!next || next.tokens <= 0) {
    return turn;
  }
  if (!turn || !next.perCall) {
    return next;
  }
  if (!turn.perCall) {
    return turn;
  }
  return next.tokens > turn.tokens ? next : turn;
}

/** A `tool-call`/`agent-call` item still waiting for its response. */
type OpenCall = { callId: string; itemIndex: number };

const EMPTY_USAGE: TokenUsage = { total: 0, prompt: 0, completion: 0 };

/**
 * Previews already decided, keyed on the raw part.
 *
 * The timeline is rebuilt on every poll, and deciding a preview validates the
 * whole payload and builds a `data:` URL as long as it. react-query keeps the
 * identity of every part that did not change between polls, so an unchanged
 * attachment is decided once, and a part that is no longer referenced takes its
 * preview with it.
 */
const previewsByPart = new WeakMap<object, AttachmentPreview>();

function previewFor(
  rawPart: unknown,
  attachment: KagentAttachment,
): AttachmentPreview {
  if (!rawPart || typeof rawPart !== 'object') {
    return readAttachmentPreview(attachment);
  }
  let preview = previewsByPart.get(rawPart);
  if (!preview) {
    preview = readAttachmentPreview(attachment);
    previewsByPart.set(rawPart, preview);
  }
  return preview;
}

/**
 * The A2A states in which `status.message` is a prompt the task is *waiting on*,
 * rather than incidental status text. Shared with the composer, which withholds
 * itself in exactly these states — see `kagentSessionState`.
 */

/** How a turn ended, for its closing entry. */
type TurnEnding = {
  state: string;
  reason?: string;
  messageId?: string;
  author?: string;
};

/**
 * Whether a task ended without answering, and what kagent said about it.
 *
 * Two endings qualify, and they are not the same thing. A **failure** is the
 * agent's or the provider's; a **cancel** is the person's own Stop, or the
 * controller ending the run. Both leave the turn with no reply under it, which is
 * the hole this fills, so both are read here and the caller's entry says which.
 *
 * A failed turn was the one outcome that rendered as *nothing*: the badge said
 * "Failed", but the timeline showed the user's message with no reply under it,
 * because the reason lives only on `status.message` — never in `history` — and
 * `historyWithPendingPrompt` reads that field for the awaiting-input states alone.
 * On a session whose model the provider refuses ("The model `gpt-6-astra` does not
 * exist or you do not have access to it") that made a page on which sending a
 * message visibly did nothing at all.
 *
 * Gated on the state like the pending prompt, and for the mirror-image reason: on
 * a terminal failure `status.message` is the reason; on a completed task it is the
 * reply, which history holds (`toWireTask` appends it on the API v2 line), and
 * reading it here would show it twice.
 *
 * A cancel usually carries no `status.message` at all — a turn stopped four
 * seconds in on a live installation had one history entry, the person's message,
 * and nothing else — so the entry is the whole of what is known about it. Read the
 * field anyway: a controller that does record why is worth repeating verbatim.
 *
 * The reason is dropped — not the entry — when history already carries the same
 * message: a runtime that also records the failing reply as an agent message has
 * already rendered it as prose above, and the entry then says only how the turn
 * ended, which the prose alone does not.
 */
function readTurnEnding(
  status: TurnStatus | undefined,
  alreadyRendered: Set<string>,
): TurnEnding | undefined {
  if (!status?.ended) {
    return undefined;
  }
  const { state, message } = status;
  if (!message) {
    return { state };
  }
  const { messageId, metadata } = message;
  return {
    state,
    messageId,
    author: readKagentMetadataString(metadata, 'author'),
    reason:
      messageId && alreadyRendered.has(messageId)
        ? undefined
        : readMessageText(message),
  };
}

/**
 * A turn kagent marked completed although the agent produced nothing in it: no
 * message, no artifact, no tool call and no status message. The Go runtime
 * ends a turn this way when the model's response has no content, and the page
 * then showed the person's message with nothing under it, a session that
 * looked hung. The caller asks only for a task that holds a message the
 * person sent, not only an approval's verdict or a question's answers, and no
 * output of the agent's after it; when in doubt, it does not ask.
 *
 * Only a completed task qualifies, so a turn still working, or one whose
 * output a later poll delivers, never does: the timeline is rebuilt from each
 * poll, and the entry goes with the first one that carries output.
 */
function readUnanswered(task: A2aTaskWire): TurnEnding | undefined {
  if (describeSessionState(task.status?.state)?.key !== 'completed') {
    return undefined;
  }
  // Read off the task as well as the turn's items: a reader that does not
  // merge them into history must not take a turn with output for an empty one.
  const artifacts = Array.isArray(task.artifacts) ? task.artifacts : [];
  if (
    artifacts.some(
      artifact =>
        isRecord(artifact) &&
        Array.isArray(artifact.parts) &&
        artifact.parts.length > 0,
    )
  ) {
    return undefined;
  }
  const message = a2aMessageWireSchema.safeParse(task.status?.message);
  if (message.success && readMessageText(message.data)) {
    return undefined;
  }
  const stopReason = readStopReason(task);
  return { state: 'completed', ...(stopReason && { reason: stopReason }) };
}

/**
 * The model's stop reason, where the runtime recorded one: ADK's
 * `finish_reason`, or the `error_code` it sets from a finish reason other
 * than a normal stop, on the task or on its status message.
 */
function readStopReason(task: A2aTaskWire): string | undefined {
  const message = task.status?.message;
  const bags = [
    task.metadata,
    isRecord(message) ? message.metadata : undefined,
  ];
  for (const bag of bags) {
    for (const key of ['finish_reason', 'stop_reason', 'error_code']) {
      const value = readKagentMetadataString(bag, key);
      if (value) {
        return value;
      }
    }
  }
  return undefined;
}

/**
 * Turn kagent's A2A tasks into a flat, renderable timeline.
 *
 * The shape of the input is worth stating, because it drives every decision here:
 * a session is a list of **tasks** (turns), each holding a `history` of A2A
 * **messages**, each holding **parts**. kagent discriminates a part's meaning via
 * `metadata.type` rather than the wire type, so classification lives in
 * `kagentParts.ts`.
 *
 * Choices that are not obvious:
 *
 * - **A tool call and its result are one item, not two.** The result is folded
 *   into the call it answers (matched on the function-call id), which is how the
 *   prototype renders it — collapsed shows the tool and its arguments, expanded
 *   adds the result. A response with no matching call still produces an item, so
 *   nothing is silently dropped.
 * - **Parts are walked in order**, with consecutive text of the same kind merged.
 *   kagent can put reasoning, prose and tool calls in a single message, and the
 *   order is the only record of what the agent did when.
 * - **Delegations to other agents are their own kind.** They read as tool calls
 *   on the wire, but a subagent run is a different thing to a user, and it is the
 *   only place a child agent's token usage appears.
 * - **Nothing throws.** A malformed message is counted in `skippedMessages` and
 *   the rest of the timeline renders.
 *
 * Items use their recorded timeline position when present, falling back to
 * the task timestamp on controllers that supply no per-entry position.
 *
 * @param tasks - kagent's tasks, already in chronological order (it returns them
 *   `ORDER BY created_at ASC`).
 */
export function buildTimeline(
  tasks: A2aTaskWire[],
  /** The session's muster toolservers (`musterToolserversOf`). */
  musterToolservers?: readonly string[],
): SessionTimeline {
  const items: TimelineItem[] = [];
  let tokens = EMPTY_USAGE;
  let context: ContextReading | undefined;
  let skippedMessages = 0;

  // kagent repeats a message under the same `messageId` — reliably for the user's
  // message on every turn, and in principle across tasks in an overlapping history
  // window. Rendering it twice reads as it having been said twice.
  const seenMessageIds = new Set<string>();
  // Calls a deduped message already produced, so a response arriving in a *later*
  // task can still fold into the existing item instead of orphaning. Without this,
  // a repeated call message whose response lands in the next task renders twice:
  // once stuck pending, once as a result with no request.
  const callsByMessageId = new Map<string, OpenCall[]>();
  // The approval awaiting a verdict, at session scope. Per task would be wrong:
  // kagent can record the user's decision in a *new* task, and a per-task variable
  // would drop that decision and leave the approval looking unanswered forever.
  // Only one can be open at a time — kagent suspends until the user answers.
  let openApprovalIndex: number | undefined;

  tasks.forEach((task, taskIndex) => {
    const taskTimestamp = normalizeTimestamp(task.status?.timestamp);
    const status = readTurnStatus(task);
    const entries = historyWithPendingPrompt(task, status);

    // Open calls are per task: a response never answers a call from another turn,
    // and letting them match across tasks would attach a result to the wrong call
    // when a tool is used repeatedly.
    const openCalls: OpenCall[] = [];

    // Where a workspace setup notice can open the turn (`NoticePosition`):
    // not the agent's output artifacts or the completed task's status message,
    // which `toWireTask` merges into history, nor the pending prompt appended
    // after it, and only before the agent has said anything in this turn.
    const outputIds = readTurnOutputIds(task);
    const recordedLength = Array.isArray(task.history)
      ? task.history.length
      : 0;
    let agentSpoke = false;
    // For `readUnanswered`: whether this task holds a message the person
    // sent to start a turn, and whether the agent produced anything after it.
    // Both are read off this task's own entries: a message first seen in an
    // earlier task is that turn's, not this one's.
    let prompted = false;
    let answered = false;
    const turnIds = new Set<string>();

    // This turn's reading, for `context`. Message-level bags and the
    // ended-turn claim only — a delegated agent's nested usage is another
    // session's context, so it counts toward the session total but not here.
    let taskContext: ContextReading | undefined;
    // This turn's message-level bags, which `readTaskUsage` replaces when the
    // task carries a total.
    let messageTokens = EMPTY_USAGE;

    entries.forEach((entry, entryIndex) => {
      const parsed = parseHistoryEntry(entry);
      if (parsed.kind === 'unparseable') {
        skippedMessages += 1;
        return;
      }
      if (parsed.kind === 'other') {
        // A well-formed entry we have no renderer for — an artifact or status
        // update. Not data loss, so it must not inflate `skippedMessages`.
        return;
      }
      const message = parsed.message;

      if (message.messageId) {
        if (seenMessageIds.has(message.messageId)) {
          if (
            prompted &&
            message.role !== 'user' &&
            turnIds.has(message.messageId)
          ) {
            answered = true;
          }
          // Re-arm this message's calls in the current task so a response here can
          // still resolve the item the first copy created.
          const previous = callsByMessageId.get(message.messageId);
          if (previous) {
            openCalls.push(...previous);
          }
          return;
        }
        seenMessageIds.add(message.messageId);
        turnIds.add(message.messageId);
      }

      const position = readKagentTimelinePosition(message.metadata);
      const at =
        position === undefined
          ? taskTimestamp
          : new Date(position).toISOString();
      const author = readKagentMetadataString(message.metadata, 'author');
      const isUser = message.role === 'user';
      const opensTurn =
        !isUser &&
        !agentSpoke &&
        entryIndex < recordedLength &&
        !(message.messageId && outputIds.has(message.messageId));
      if (!isUser) {
        agentSpoke = true;
      }

      // Usage is only counted for agent messages: kagent attributes a turn's
      // tokens to the agent's reply, and a user message carrying a usage bag
      // (some do) would double count the same turn.
      if (!isUser) {
        const report = readUsageReport(message.metadata);
        messageTokens = addTokenUsage(messageTokens, report?.usage);
        taskContext = foldContext(taskContext, report?.context);
      }

      // The harness's report on the session's directory, not the agent's words:
      // a status of the turn, under the message's id so the streamed copy of it
      // is recognised.
      const notice = readWorkspaceNotice(message, { opensTurn });
      if (notice) {
        items.push({
          kind: 'workspace-notice',
          id: `${taskIndex}:${entryIndex}:${items.length}`,
          at,
          author,
          taskIndex,
          messageId: message.messageId,
          notice,
        });
        return;
      }

      const parts = Array.isArray(message.parts) ? message.parts : [];
      const hints = isUser ? [] : readConfirmationHints(parts);
      const itemsBefore = items.length;
      let isDecision = false;

      // A verdict arrives as a data part on a *user* message. The verdict itself is
      // shown on the approval card rather than as a message of its own — but the
      // message may also carry the user's actual words, and those are conversation.
      if (isUser) {
        const decision = readDecision(parts);
        if (decision) {
          isDecision = true;
          if (openApprovalIndex !== undefined) {
            const item = items[openApprovalIndex];
            // `verdict` may be undefined when the decision payload used a wording
            // we don't recognise. The approval is still resolved — we just can't
            // say which way, and guessing "approved" would assert consent.
            if (item?.kind === 'approval' && decision.verdict) {
              items[openApprovalIndex] = { ...item, verdict: decision.verdict };
            }
            openApprovalIndex = undefined;
          }

          // Deliberately **not** returning here. An `ask_user` reply arrives as a
          // text part on this same message, and bailing out discarded it — the
          // question and the agent's follow-up were shown, but what the user
          // actually said vanished from the conversation.
          //
          // The text parts fall through to the normal handling below. When there
          // are none, the answers are recovered from the decision payload's
          // `ask_user_answers` instead: kagent's own UI reads only that field, so it
          // may be the sole carrier on sessions that did not come through a
          // gateway that also writes the text part. The parts still go through the
          // handling below, so a file sent with the answers is not dropped.
          if (decision.answers.length > 0 && !hasTextPart(parts)) {
            items.push({
              kind: 'user-message',
              id: `${taskIndex}:${entryIndex}:${items.length}`,
              at,
              taskIndex,
              text: decision.answers.join('\n\n'),
            });
          }
        }
      }

      // Text of the same kind is merged so a multi-part reply is one bubble, but a
      // switch between prose and reasoning (or a tool call in between) breaks the
      // run — that boundary is meaningful.
      let textRun: { isThought: boolean; chunks: string[] } | undefined;
      const flushText = () => {
        if (!textRun) {
          return;
        }
        const wasThought = textRun.isThought;
        const joined = textRun.chunks.join('').trim();
        const text = wasThought ? joined : withoutHints(joined, hints);
        textRun = undefined;
        if (!text) {
          return;
        }
        // Reasoning is reasoning whoever emitted it; otherwise the role decides.
        let kind: 'reasoning' | 'user-message' | 'agent-message';
        if (wasThought) {
          kind = 'reasoning';
        } else if (isUser) {
          kind = 'user-message';
        } else {
          kind = 'agent-message';
        }

        items.push({
          id: `${taskIndex}:${entryIndex}:${items.length}`,
          at,
          author,
          taskIndex,
          messageId: message.messageId,
          kind,
          text,
        });
      };

      parts.forEach(rawPart => {
        const part = parsePart(rawPart);
        if (!part) {
          return;
        }
        // A call or a result counts even when it renders nothing new: ADK's
        // plumbing, or a result folded into an earlier turn's call.
        if (
          prompted &&
          !isUser &&
          (isFunctionCallPart(part) || isFunctionResponsePart(part))
        ) {
          answered = true;
        }

        const text = readPartText(part);
        if (text !== undefined) {
          const isThought = isThoughtPart(part);
          if (textRun && textRun.isThought !== isThought) {
            flushText();
          }
          textRun ??= { isThought, chunks: [] };
          textRun.chunks.push(text);
          return;
        }

        if (isFunctionResponsePart(part)) {
          flushText();
          const response = readFunctionResponse(part);
          const openIndex = response.id
            ? openCalls.findIndex(open => open.callId === response.id)
            : -1;

          if (openIndex >= 0) {
            const [open] = openCalls.splice(openIndex, 1);
            const item = items[open.itemIndex];
            if (item?.kind === 'tool-call') {
              items[open.itemIndex] = {
                ...item,
                result: response.response,
                isPending: false,
              };
            } else if (item?.kind === 'agent-call') {
              // A delegated agent reports its own usage inside the response,
              // because its messages live in its own session and never appear
              // here. This is the only place that cost surfaces.
              const nested = readNestedTokenUsage(response.response);
              items[open.itemIndex] = {
                ...item,
                result: response.response,
                isPending: false,
                tokens: nested,
              };
              // Keyed on the *item* kind, not `response.name`: the call is what
              // told us this was a delegation, and responses do not always repeat
              // the name. Keying on the response would silently drop the child's
              // tokens from the session total.
              tokens = addTokenUsage(tokens, nested);
            }
            return;
          }

          // An orphan response: its call was in a task we don't have, or the
          // payload carried no id. Still render it — a result with no visible
          // request is odd, but hiding it would be worse.
          //
          // Except for ADK's own plumbing. An approval is rendered as its own item
          // and never registered as an open call, so the `function_response` ADK
          // sends when it resumes the long-running confirmation always lands here —
          // and without this it would render as a tool call literally named
          // `adk_request_confirmation`, carrying the internal confirmation payload
          // as its result, immediately after the approval card. kagent's own UI
          // filters this name out of tool calls for the same reason
          // (`ui/src/lib/toolCallExtraction.ts`).
          if (
            isInternalToolName(response.name) ||
            response.name === CONFIRMATION_TOOL_NAME
          ) {
            return;
          }
          items.push(
            makeCallItem({
              id: `${taskIndex}:${entryIndex}:${items.length}`,
              at,
              author,
              taskIndex,
              messageId: message.messageId,
              name: response.name,
              args: undefined,
              result: response.response,
              isPending: false,
            }),
          );
          if (isAgentToolName(response.name)) {
            tokens = addTokenUsage(
              tokens,
              readNestedTokenUsage(response.response),
            );
          }
          return;
        }

        const attachment = readAttachment(part);
        if (attachment) {
          // Conversation, not working: a file someone attached belongs with the
          // message it came with, so it is never one of `ACTIVITY_KINDS` and the
          // Hidden setting does not remove it.
          flushText();
          const preview = previewFor(rawPart, attachment);
          items.push({
            kind: 'attachment',
            id: `${taskIndex}:${entryIndex}:${items.length}`,
            at,
            author,
            taskIndex,
            messageId: message.messageId,
            isUser,
            preview,
            ...(attachment.name === undefined ? {} : { name: attachment.name }),
            ...(attachment.declaredType === undefined
              ? {}
              : { declaredType: attachment.declaredType }),
          });
          return;
        }

        if (!isFunctionCallPart(part)) {
          // Something we have no renderer for. Silently ignored: the timeline is
          // about what the agent said and did, and an unknown part type is not
          // evidence of either.
          return;
        }

        flushText();
        const call = readFunctionCall(part);

        // An approval request is a call to ADK's confirmation tool, wrapping the
        // call the agent actually proposed.
        //
        // Discriminated on the **name alone**. kagent marks these long-running and
        // its own UI checks that flag, but relying on it here would be fragile in a
        // way that fails loudly: a missing flag — or one arriving as the string
        // `"true"`, which `isKagentMetadataFlagSet` rejects by design — would make
        // this render as a raw tool call named `adk_request_confirmation` with the
        // internal `originalFunctionCall` wrapper as its arguments. The name is
        // sufficient and can't degrade like that.
        if (call.name === CONFIRMATION_TOOL_NAME) {
          const proposed = readProposedCall(call.args, musterToolservers);
          const isQuestion = proposed?.name === ASK_USER_TOOL_NAME;
          openApprovalIndex = items.length;
          items.push({
            kind: 'approval',
            id: `${taskIndex}:${entryIndex}:${items.length}`,
            at,
            author,
            taskIndex,
            asks: isQuestion ? 'input' : 'approval',
            toolName: proposed?.name,
            ...(proposed?.via ? { via: proposed.via } : {}),
            ...(proposed?.muster ? { muster: proposed.muster } : {}),
            questions: isQuestion
              ? readAskUserQuestions(proposed?.args)
              : undefined,
            args: proposed?.args,
          });
          return;
        }

        if (isInternalToolName(call.name)) {
          return;
        }

        // Agents reach most MCP tools through muster's `call_tool`, so without
        // looking through that wrapper every row would read `call_tool` and the
        // real tool would be buried in the arguments.
        const effective = unwrapProxiedCall(call, musterToolservers);

        const itemIndex = items.length;
        items.push(
          makeCallItem({
            id: `${taskIndex}:${entryIndex}:${itemIndex}`,
            at,
            author,
            taskIndex,
            messageId: message.messageId,
            name: effective.name,
            args: effective.args,
            result: undefined,
            isPending: true,
            via: effective.via,
            muster: effective.muster,
          }),
        );
        if (call.id) {
          const open = { callId: call.id, itemIndex };
          openCalls.push(open);
          // Remembered so a repeat of this message in a later task can re-arm the
          // call rather than letting its response orphan into a second item.
          if (message.messageId) {
            const existing = callsByMessageId.get(message.messageId);
            if (existing) {
              existing.push(open);
            } else {
              callsByMessageId.set(message.messageId, [open]);
            }
          }
        }
      });

      flushText();
      if (items.length > itemsBefore) {
        if (!isUser && prompted) {
          answered = true;
        }
        // An approval's verdict or the answers to a question resume a turn
        // rather than start one.
        if (isUser && !isDecision) {
          prompted = true;
        }
      }
    });

    // Last in its turn: whatever the agent managed to say or do before it ended
    // keeps its place, and the ending closes the turn the way the badge says.
    const ending =
      readTurnEnding(status, seenMessageIds) ??
      (prompted && !answered ? readUnanswered(task) : undefined);
    if (ending) {
      items.push({
        kind: 'turn-failed',
        id: `${taskIndex}:ended:${items.length}`,
        at: taskTimestamp,
        author: ending.author,
        taskIndex,
        messageId: ending.messageId,
        state: ending.state,
        reason: ending.reason,
      });
    }
    // After the ending: it reads the reason against the ids rendered so far.
    const endedReport = readUsageReport(
      claimEndedTurnMessage(status, seenMessageIds)?.metadata,
    );
    messageTokens = addTokenUsage(messageTokens, endedReport?.usage);
    taskContext = foldContext(taskContext, endedReport?.context);

    // A task total measures no call, so it is the turn's reading only when no
    // message reported one.
    const taskUsage = readTaskUsage(task.metadata);
    tokens = addTokenUsage(tokens, taskUsage ?? messageTokens);
    if (taskUsage && !taskContext) {
      taskContext = { tokens: taskUsage.total, perCall: false };
    }

    // The newest turn with a reading wins, as soon as its first call reports:
    // on the API v2 line ADK's per-call bags arrive on artifacts while the turn
    // is still working, so the indicator moves mid-turn. A turn that has
    // reported nothing yet keeps the previous turn's reading.
    if (taskContext) {
      context = taskContext;
    }
  });

  return {
    items,
    tokens,
    skippedMessages,
    ...(context && { context }),
  };
}

/**
 * The ids under which a task's own output reads back as history entries: its
 * artifacts (`artifactToWireMessage` keys each by its `artifactId`) and, once
 * it completed, its status message (`toWireTask` appends it as the reply).
 * Neither is ever a workspace setup notice, which kagent records as a history
 * message of its own. A working task's status message is left alone: it can be
 * the notice itself, not yet superseded.
 */
function readTurnOutputIds(task: A2aTaskWire): Set<string> {
  const ids = new Set<string>();
  for (const artifact of Array.isArray(task.artifacts) ? task.artifacts : []) {
    const id = isRecord(artifact) ? artifact.artifactId : undefined;
    if (typeof id === 'string' && id) {
      ids.add(id);
    }
  }
  const status =
    describeSessionState(task.status?.state)?.key === 'completed'
      ? task.status?.message
      : undefined;
  const statusId = isRecord(status) ? status.messageId : undefined;
  if (typeof statusId === 'string' && statusId) {
    ids.add(statusId);
  }
  return ids;
}

/** Build a `tool-call` or `agent-call` item depending on the tool name. */
function makeCallItem(input: {
  id: string;
  at?: string;
  author?: string;
  taskIndex: number;
  /**
   * The message the call travelled in. Carried so a streamed preview of this
   * same call — which knows the id too — is recognised once the poll delivers
   * it, and dropped instead of rendering a second time beside it.
   */
  messageId?: string;
  name: string | undefined;
  args: unknown;
  result: unknown;
  isPending: boolean;
  /** Set when the name and args came out of a proxy wrapper. */
  via?: string;
  /** Set when the call is one of muster's meta tools. */
  muster?: MusterMetaRef;
}): TimelineItem {
  const { name, via, muster, ...rest } = input;
  if (isAgentToolName(name)) {
    return {
      ...rest,
      kind: 'agent-call',
      agentId: name as string,
      tokens: readNestedTokenUsage(input.result),
    };
  }
  return {
    ...rest,
    kind: 'tool-call',
    // A call with no name is still activity worth showing; label it rather than
    // dropping the item.
    toolName: name ?? 'unknown tool',
    ...(via ? { via } : {}),
    ...(muster ? { muster } : {}),
  };
}

/**
 * Whether this message is the user's answer to a pending approval, and which way.
 *
 * kagent marks a decision with `data.decision_type` on a data part of a *user*
 * message. It is either a uniform verdict applying to every pending call, or
 * `'batch'` with a per-call map.
 *
 * Returning an object means "this message is a decision", so its verdict belongs
 * on the approval card rather than as a message of its own. A `verdict` of
 * `undefined` inside that object means the wording was one we don't recognise: the
 * approval is resolved, but we decline to say how. Defaulting to `'approved'` there
 * would put words in the user's mouth about an action they may have refused.
 *
 * `answers` carries what the user actually typed in reply to an `ask_user`
 * question, from the payload's `ask_user_answers`. It is a fallback: the same words
 * usually arrive as a plain text part on this message, which reads better and is
 * preferred. kagent's own UI reads only this structured field, so a session may
 * exist where it is the sole carrier.
 */
function readDecision(
  parts: unknown[],
): { verdict?: 'approved' | 'rejected'; answers: string[] } | undefined {
  for (const rawPart of parts) {
    const part = parsePart(rawPart);
    if (!part || !part.data || typeof part.data !== 'object') {
      continue;
    }
    const data = part.data as {
      decision_type?: unknown;
      decisions?: unknown;
      ask_user_answers?: unknown;
    };
    const decisionType = data.decision_type;
    if (typeof decisionType !== 'string' || decisionType === '') {
      continue;
    }

    // Only one approval is ever open — kagent suspends the task until it is
    // answered — so a batch decision collapses to "any rejection rejects".
    if (decisionType === 'batch') {
      const decisions = data.decisions;
      const values =
        decisions && typeof decisions === 'object'
          ? Object.values(decisions as Record<string, unknown>)
          : [];
      const verdicts = values
        .map(readVerdictWord)
        .filter((verdict): verdict is 'approved' | 'rejected' =>
          Boolean(verdict),
        );
      if (verdicts.length === 0) {
        return { answers: readAskUserAnswers(data) };
      }
      return {
        verdict: verdicts.includes('rejected') ? 'rejected' : 'approved',
        answers: readAskUserAnswers(data),
      };
    }

    return {
      verdict: readVerdictWord(decisionType),
      answers: readAskUserAnswers(data),
    };
  }
  return undefined;
}

/**
 * Whether any part of a message carries text that will actually render.
 *
 * Decides whether a decision message already contains the user's own words, in
 * which case they render from the text part and `ask_user_answers` is not needed.
 *
 * **Blank text does not count.** `flushText` drops a run that trims to nothing, so
 * treating a `{ text: '' }` part as words would lose the reply twice over: the
 * `ask_user_answers` fallback skipped because "there is text", and the text itself
 * dropped for being empty — the exact "the user's answer vanished" symptom this
 * fallback exists to prevent. The predicate has to agree with what `flushText`
 * will keep.
 */
function hasTextPart(parts: unknown[]): boolean {
  return parts.some(rawPart => Boolean(parsePart(rawPart)?.text?.trim()));
}

/**
 * The user's answers to an `ask_user` question, out of a decision payload.
 *
 * One entry per question asked, each with an `answer` array — questions the user
 * skipped have an empty one, so those are dropped rather than rendered as blanks.
 */
function readAskUserAnswers(data: { ask_user_answers?: unknown }): string[] {
  const entries = data.ask_user_answers;
  if (!Array.isArray(entries)) {
    return [];
  }
  return entries
    .flatMap(entry => {
      const answer = (entry as { answer?: unknown })?.answer;
      if (typeof answer === 'string') {
        return [answer];
      }
      return Array.isArray(answer) ? answer : [];
    })
    .filter(
      (value): value is string => typeof value === 'string' && value !== '',
    );
}

/**
 * kagent writes `'approve'` / `'reject'`. Accept the obvious variants
 * (`approved`, `rejected`) but nothing else — an unrecognised word yields no
 * verdict rather than a guessed one.
 */
function readVerdictWord(value: unknown): 'approved' | 'rejected' | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const word = value.toLowerCase();
  if (word.startsWith('reject')) {
    return 'rejected';
  }
  if (word.startsWith('approve')) {
    return 'approved';
  }
  return undefined;
}
