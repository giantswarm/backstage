import { readNestedTokenUsage } from '@giantswarm/backstage-plugin-agent-platform-common';
import { countNoun } from '@giantswarm/backstage-plugin-ui-react';
import type { Continuation } from '../../lib/continuationPrompt';
import { TimelineItem } from '../../lib/kagentTimeline';
import type { ComposerImage } from '../../lib/messageImages';

/**
 * The state badge's word for a turn the poll still reads as working but that
 * has stopped reporting progress: what the stalled row and the composer say.
 */
export const STALLED_STATE_LABEL = 'Not responding';

/**
 * The way out of a session that cannot go on when this portal cannot start the
 * new session: agent-manager refuses to start one as the person
 * (`AgentRow.sessionBlocker`), which the sentence passes on.
 */
export function newSessionBlockedText(agent: string, blocker: string): string {
  return `A new session with ${agent} cannot be started from this portal: sessions start through agent-manager as you. ${blocker}`;
}

/**
 * The way out of a session that cannot go on when this page has no new-session
 * button to offer (no addressable agent, or one still being read).
 */
export function newSessionElsewhereText(agent: string): string {
  return `Continue in a new session with ${agent} from the Sessions list.`;
}

/** The way out of a session that cannot go on, on the notice's button. */
export const CONTINUE_IN_NEW_SESSION_LABEL = 'Continue in a new session';

/**
 * What a session that cannot go on hands its new session, in a sentence for
 * the notice: how much of this conversation (`buildContinuationPrompt`), and
 * the open question and the answer when there are.
 */
export function describeContinuationStart({
  continuation,
  hasQuestion,
  hasAnswer,
}: {
  continuation?: Pick<Continuation, 'messageCount' | 'includedMessageCount'>;
  /** Whether the session is waiting on a question, which the message ends with. */
  hasQuestion: boolean;
  /** Whether the message carries the person's answer to it. */
  hasAnswer: boolean;
}): string {
  // What follows the conversation, when anything does.
  let rest: string | undefined;
  if (hasQuestion) {
    rest = hasAnswer
      ? 'the open question and your answer'
      : 'the open question';
  }
  // "…, and the open question", but "…, the open question and your answer".
  let after = '';
  if (rest) {
    after = hasAnswer ? `, ${rest}` : `, and ${rest}`;
  }
  const withConversation = (conversation: string) =>
    `Its first message holds ${conversation}, with tools named but not their results${after}.`;
  if (!continuation || continuation.messageCount === 0) {
    return withConversation('this conversation');
  }
  const { messageCount, includedMessageCount } = continuation;
  const messages = countNoun(messageCount, 'message');
  // None fit beside a long question or answer: say so, rather than "the
  // newest 0".
  if (includedMessageCount === 0 && rest) {
    return `Its first message holds ${rest}; this conversation's ${messages} do not fit beside ${
      hasAnswer ? 'them' : 'it'
    }.`;
  }
  return withConversation(
    includedMessageCount < messageCount
      ? `the newest ${includedMessageCount} of this conversation's ${messages}`
      : `this conversation (${messages})`,
  );
}

/**
 * Pairs streamed items with the polled items they are copies of.
 *
 * Recognition is by `messageId`, and pairing by **position within the
 * message**: the nth item of a kind under one id in the stream is the nth item
 * of that kind under the same id in the poll. One message can hold several
 * items of a kind — text either side of a call, parallel calls — and both
 * sides split a message the same way, in the same order.
 *
 * Stateful: it counts what it has been asked, so streamed items are passed in
 * stream order, once each.
 */
export function createPolledPairing(polled: TimelineItem[]) {
  const keyOf = (kind: string, messageId: string) =>
    `${kind}\u0000${messageId}`;
  const copies = new Map<string, number[]>();
  polled.forEach((item, index) => {
    if (item.messageId) {
      const key = keyOf(item.kind, item.messageId);
      copies.set(key, [...(copies.get(key) ?? []), index]);
    }
  });
  const asked = new Map<string, number>();

  /** The index of the polled copy of a streamed item, when the poll has it yet. */
  return (item: { kind: string; messageId?: string }): number | undefined => {
    if (item.messageId === undefined) {
      return undefined;
    }
    const key = keyOf(item.kind, item.messageId);
    const ordinal = asked.get(key) ?? 0;
    asked.set(key, ordinal + 1);
    return copies.get(key)?.[ordinal];
  };
}

/**
 * The polled item updated with what its streamed copy knows beyond it — a
 * call's result, or more of a reply — or undefined when the polled copy is as
 * far along.
 *
 * A poll taken mid-turn can hold an item the stream has since moved on: a call
 * still running whose result has streamed in, or text cut off where the read
 * happened. Dropping the streamed copy by id there would show the stale one
 * until the next read. The polled item keeps its id and position; only the
 * content advances.
 */
export function fresherStreamedCopy(
  polled: TimelineItem,
  streamed: TimelineItem,
): TimelineItem | undefined {
  if (polled.kind !== streamed.kind) {
    return undefined;
  }
  if (
    (polled.kind === 'tool-call' || polled.kind === 'agent-call') &&
    (streamed.kind === 'tool-call' || streamed.kind === 'agent-call')
  ) {
    if (!polled.isPending || streamed.isPending) {
      return undefined;
    }
    const answered = {
      ...polled,
      result: streamed.result,
      isPending: false,
    };
    // As `buildTimeline` folds a delegation's response: the delegated agent's
    // usage is reported inside it.
    return answered.kind === 'agent-call'
      ? { ...answered, tokens: readNestedTokenUsage(streamed.result) }
      : answered;
  }
  if (
    (polled.kind === 'agent-message' || polled.kind === 'reasoning') &&
    (streamed.kind === 'agent-message' || streamed.kind === 'reasoning')
  ) {
    // A continuation of the polled text, not merely a longer one: anything else
    // is a different item, and must not take this one's place.
    return streamed.text.length > polled.text.length &&
      streamed.text.startsWith(polled.text)
      ? { ...polled, text: streamed.text }
      : undefined;
  }
  return undefined;
}

/**
 * The last message the person sent, with the images it carried as the
 * composer holds them: what goes back into the box after a stalled turn is
 * stopped, and into a new session after a lost runtime. Images with no
 * preview (a type the transcript does not show) cannot be sent again, and are
 * left out.
 */
export function readLastUserMessage(
  items: readonly TimelineItem[],
): { text: string; images: ComposerImage[] } | undefined {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item.kind !== 'user-message') {
      continue;
    }
    const images: ComposerImage[] = [];
    for (const other of items) {
      if (
        other.kind === 'attachment' &&
        other.isUser &&
        item.messageId !== undefined &&
        other.messageId === item.messageId &&
        other.preview.kind === 'image'
      ) {
        images.push({
          id: `sent:${other.id}`,
          name: other.name ?? 'Image',
          mediaType: other.preview.type,
          byteSize: other.preview.byteSize,
          previewUrl: other.preview.dataUrl,
        });
      }
    }
    return { text: item.text, images };
  }
  return undefined;
}

/**
 * The person's last message when nothing answered it, with its images: the
 * newest message in the conversation, followed by no reply and no request
 * from the agent (only tool calls, reasoning or a failed turn). What a lost
 * runtime's new session carries the images of, since the conversation it
 * carries names them.
 */
export function readUnansweredUserMessage(
  items: readonly TimelineItem[],
): { text: string; images: ComposerImage[] } | undefined {
  let last = -1;
  items.forEach((item, index) => {
    if (item.kind === 'user-message') {
      last = index;
    }
  });
  if (
    last < 0 ||
    items
      .slice(last + 1)
      .some(item => item.kind === 'agent-message' || item.kind === 'approval')
  ) {
    return undefined;
  }
  return readLastUserMessage(items);
}

/**
 * The conversation a new session carries on: the transcript, and the message
 * the failed send handed back when the transcript does not hold it (kagent
 * refused it before it recorded the turn), with its images, as the newest
 * message. Where the transcript holds it, it is there once already.
 */
export function withFailedSend(
  items: readonly TimelineItem[],
  failed: { messageId: string; text: string; images?: ComposerImage[] } | null,
): TimelineItem[] {
  if (
    !failed ||
    items.some(
      item =>
        item.kind === 'user-message' && item.messageId === failed.messageId,
    )
  ) {
    return [...items];
  }
  const taskIndex = items[items.length - 1]?.taskIndex ?? 0;
  return [
    ...items,
    {
      kind: 'user-message',
      id: `failed-send:${failed.messageId}`,
      taskIndex,
      messageId: failed.messageId,
      text: failed.text,
    },
    ...(failed.images ?? []).map((image): TimelineItem => ({
      kind: 'attachment',
      id: `failed-send:${image.id}`,
      taskIndex,
      messageId: failed.messageId,
      isUser: true,
      name: image.name,
      preview: {
        kind: 'image',
        type: image.mediaType,
        dataUrl: image.previewUrl,
        byteSize: image.byteSize,
      },
    })),
  ];
}

/**
 * Why a Stop failed when the session's runtime crashed, or undefined for any
 * other failure. Substrate refuses to resume a crashed actor, so the cancel
 * cannot reach the turn (giantswarm/giantswarm#39917). kagent ends the turn
 * once it has recorded no progress for its stalled-turn timeout (the platform
 * sets 15m), and the next message restores the runtime from its last
 * snapshot: files written since then are lost unless they are on a workspace.
 * Neither is certain: an installation can turn the sweep off (a timeout of 0),
 * and kagent cannot restore an actor that has run turns but has no snapshot,
 * so the text says "normally" and names the way out.
 */
export function crashedRuntimeStopText(message: string): string | undefined {
  if (!message.includes('ACTOR_STATE_CRASHED')) {
    return undefined;
  }
  return "This session's runtime crashed, so the turn can't be stopped. Normally the turn ends on its own once it has made no progress for the installation's stalled-turn timeout; then send a message and the session restarts from its last snapshot. Changes made since that snapshot may be lost unless they are in an attached workspace. If the turn keeps running or the session doesn't restart, continue in a new session and tell your platform team.";
}
