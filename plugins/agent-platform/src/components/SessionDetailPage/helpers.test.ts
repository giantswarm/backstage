import { TimelineItem } from '../../lib/kagentTimeline';
import {
  createPolledPairing,
  crashedRuntimeStopText,
  describeContinuationStart,
  fresherStreamedCopy,
  readLastUserMessage,
  readUnansweredUserMessage,
  withFailedSend,
} from './helpers';
import { parseWorkspaceNotice } from '../../lib/workspaceNotice';
import { NOTICE_STALE } from '../../lib/__fixtures__/workspaceNotice';

describe('fresherStreamedCopy', () => {
  const call = (
    id: string,
    fields: { isPending: boolean; result?: unknown },
  ): TimelineItem => ({
    kind: 'tool-call',
    id,
    taskIndex: 0,
    messageId: 'art-call',
    toolName: 'kubectl_get',
    ...fields,
  });
  const reply = (id: string, text: string): TimelineItem => ({
    kind: 'agent-message',
    id,
    taskIndex: 0,
    messageId: 'art-reply',
    text,
  });

  it('carries a streamed result into a call the poll saw still running', () => {
    expect(
      fresherStreamedCopy(
        call('polled', { isPending: true }),
        call('stream:0', { isPending: false, result: { output: 'ok' } }),
      ),
    ).toEqual(call('polled', { isPending: false, result: { output: 'ok' } }));
  });

  it('keeps a polled call that is as far along', () => {
    expect(
      fresherStreamedCopy(
        call('polled', { isPending: false, result: 'stored' }),
        call('stream:0', { isPending: false, result: 'streamed' }),
      ),
    ).toBeUndefined();
    expect(
      fresherStreamedCopy(
        call('polled', { isPending: true }),
        call('stream:0', { isPending: true }),
      ),
    ).toBeUndefined();
  });

  it('carries the rest of a reply the poll read cut off', () => {
    expect(
      fresherStreamedCopy(reply('polled', 'Do'), reply('stream:0', 'Done.')),
    ).toEqual(reply('polled', 'Done.'));
  });

  it('keeps a polled reply that is as long', () => {
    expect(
      fresherStreamedCopy(reply('polled', 'Done.'), reply('stream:0', 'Done.')),
    ).toBeUndefined();
  });

  it('leaves a longer text that does not continue the polled one alone', () => {
    // Text either side of a call shares one messageId: the second paragraph
    // must not take the first one's place for being longer.
    expect(
      fresherStreamedCopy(
        reply('polled', 'Checking.'),
        reply('stream:2', 'All nodes are ready.'),
      ),
    ).toBeUndefined();
  });

  it("carries a delegated agent's usage with its result", () => {
    const delegation = (fields: {
      isPending: boolean;
      result?: unknown;
    }): TimelineItem => ({
      kind: 'agent-call',
      id: 'polled',
      taskIndex: 0,
      messageId: 'art-call',
      agentId: 'kagent__NS__sre_agent',
      ...fields,
    });
    const result = {
      result: 'done',
      usage: { promptTokenCount: 10, candidatesTokenCount: 5 },
    };

    expect(
      fresherStreamedCopy(
        delegation({ isPending: true }),
        delegation({ isPending: false, result }),
      ),
    ).toEqual(
      expect.objectContaining({
        isPending: false,
        result,
        tokens: expect.objectContaining({ prompt: 10, completion: 5 }),
      }),
    );
  });

  it('leaves items of different kinds alone', () => {
    expect(
      fresherStreamedCopy(reply('polled', 'Do'), {
        kind: 'reasoning',
        id: 'stream:0',
        taskIndex: 0,
        messageId: 'art-reply',
        text: 'Done.',
      }),
    ).toBeUndefined();
  });
});

describe('createPolledPairing', () => {
  const item = (
    kind: 'agent-message' | 'tool-call',
    id: string,
    messageId?: string,
  ): TimelineItem =>
    kind === 'tool-call'
      ? { kind, id, taskIndex: 0, messageId, toolName: 't', isPending: true }
      : { kind, id, taskIndex: 0, messageId, text: id };

  it('pairs items of one message by their position within it', () => {
    // Text, a call, more text, and a second call made in parallel — all one
    // message.
    const pair = createPolledPairing([
      item('agent-message', 'earlier', 'm-0'),
      item('agent-message', 'text-1', 'm-1'),
      item('tool-call', 'call-1', 'm-1'),
      item('tool-call', 'call-2', 'm-1'),
      item('agent-message', 'text-2', 'm-1'),
    ]);

    expect(pair({ kind: 'agent-message', messageId: 'm-1' })).toBe(1);
    expect(pair({ kind: 'tool-call', messageId: 'm-1' })).toBe(2);
    expect(pair({ kind: 'tool-call', messageId: 'm-1' })).toBe(3);
    expect(pair({ kind: 'agent-message', messageId: 'm-1' })).toBe(4);
  });

  it('pairs nothing the read had not reached yet', () => {
    const pair = createPolledPairing([item('agent-message', 'text-1', 'm-1')]);

    expect(pair({ kind: 'agent-message', messageId: 'm-1' })).toBe(0);
    expect(pair({ kind: 'tool-call', messageId: 'm-1' })).toBeUndefined();
    expect(pair({ kind: 'agent-message', messageId: 'm-1' })).toBeUndefined();
    expect(pair({ kind: 'agent-message', messageId: 'm-2' })).toBeUndefined();
    expect(pair({ kind: 'agent-message' })).toBeUndefined();
  });
});

describe('readLastUserMessage', () => {
  const image = (
    id: string,
    messageId: string,
    isUser = true,
  ): TimelineItem => ({
    kind: 'attachment',
    id,
    taskIndex: 1,
    messageId,
    isUser,
    name: `${id}.png`,
    preview: {
      kind: 'image',
      type: 'image/png',
      dataUrl: `data:image/png;base64,${id}`,
      byteSize: 3,
    },
  });

  it('reads the last message the person sent, with its images as the composer holds them', () => {
    const items: TimelineItem[] = [
      {
        kind: 'user-message',
        id: 'u0',
        taskIndex: 0,
        messageId: 'm0',
        text: 'first',
      },
      image('old', 'm0'),
      {
        kind: 'user-message',
        id: 'u1',
        taskIndex: 1,
        messageId: 'm1',
        text: 'look',
      },
      image('a', 'm1'),
      image('agent', 'm1', false),
      {
        kind: 'attachment',
        id: 'pdf',
        taskIndex: 1,
        messageId: 'm1',
        isUser: true,
        name: 'report.pdf',
        preview: { kind: 'none', reason: 'not-previewable', byteSize: 9 },
      },
    ];

    expect(readLastUserMessage(items)).toEqual({
      text: 'look',
      images: [
        {
          id: 'sent:a',
          name: 'a.png',
          mediaType: 'image/png',
          byteSize: 3,
          previewUrl: 'data:image/png;base64,a',
        },
      ],
    });
  });

  it('reads nothing from a conversation the person has not written in', () => {
    expect(readLastUserMessage([])).toBeUndefined();
  });
});

describe('describeContinuationStart', () => {
  it('says the conversation alone when the session waits on nothing', () => {
    expect(
      describeContinuationStart({
        continuation: { messageCount: 3, includedMessageCount: 3 },
        hasQuestion: false,
        hasAnswer: false,
      }),
    ).toBe(
      'Its first message holds this conversation (3 messages), with tools named but not their results.',
    );
  });

  it('adds the open question, and the answer to it', () => {
    expect(
      describeContinuationStart({ hasQuestion: true, hasAnswer: false }),
    ).toBe(
      'Its first message holds this conversation, with tools named but not their results, and the open question.',
    );
    expect(
      describeContinuationStart({ hasQuestion: true, hasAnswer: true }),
    ).toBe(
      'Its first message holds this conversation, with tools named but not their results, the open question and your answer.',
    );
  });

  it('says plainly when none of the conversation fits', () => {
    expect(
      describeContinuationStart({
        continuation: { messageCount: 7, includedMessageCount: 0 },
        hasQuestion: true,
        hasAnswer: false,
      }),
    ).toBe(
      "Its first message holds the open question; this conversation's 7 messages do not fit beside it.",
    );
    expect(
      describeContinuationStart({
        continuation: { messageCount: 7, includedMessageCount: 0 },
        hasQuestion: true,
        hasAnswer: true,
      }),
    ).toBe(
      "Its first message holds the open question and your answer; this conversation's 7 messages do not fit beside them.",
    );
  });
});

describe('withFailedSend', () => {
  const sent: TimelineItem = {
    id: 'u1',
    kind: 'user-message',
    taskIndex: 2,
    messageId: 'm-1',
    text: 'Plan a barbecue.',
  };
  const image = {
    id: 'image-1',
    name: 'shot.png',
    mediaType: 'image/png' as const,
    byteSize: 70,
    previewUrl: 'data:image/png;base64,AAAA',
  };

  it('adds a failed send the transcript does not hold, with its images', () => {
    const items = withFailedSend([sent], {
      messageId: 'm-2',
      text: 'Six are vegetarian.',
      images: [image],
    });

    expect(items).toHaveLength(3);
    expect(items[1]).toMatchObject({
      kind: 'user-message',
      taskIndex: 2,
      messageId: 'm-2',
      text: 'Six are vegetarian.',
    });
    expect(items[2]).toMatchObject({
      kind: 'attachment',
      messageId: 'm-2',
      isUser: true,
      name: 'shot.png',
      preview: { kind: 'image', dataUrl: image.previewUrl },
    });
    // The images go with the new session as the composer holds them.
    expect(readUnansweredUserMessage(items)?.images).toEqual([
      expect.objectContaining({
        name: 'shot.png',
        previewUrl: image.previewUrl,
      }),
    ]);
  });

  it('adds nothing the transcript already holds', () => {
    expect(
      withFailedSend([sent], { messageId: 'm-1', text: 'Plan a barbecue.' }),
    ).toEqual([sent]);
    expect(withFailedSend([sent], null)).toEqual([sent]);
  });
});

describe('readUnansweredUserMessage', () => {
  const user: TimelineItem = {
    id: 'u1',
    kind: 'user-message',
    taskIndex: 0,
    messageId: 'm-1',
    text: 'Plan a barbecue.',
  };

  it('is the newest message while nothing answered it', () => {
    expect(
      readUnansweredUserMessage([
        user,
        { id: 'f', kind: 'turn-failed', taskIndex: 0, state: 'failed' },
      ])?.text,
    ).toBe('Plan a barbecue.');
  });

  it('is none once the agent replied or asked something', () => {
    expect(
      readUnansweredUserMessage([
        user,
        { id: 'a', kind: 'agent-message', taskIndex: 0, text: 'Sure.' },
      ]),
    ).toBeUndefined();
  });

  it('is the newest message when only a workspace setup notice followed it', () => {
    // The harness's notice comes before the turn starts: the agent has not
    // answered anything yet.
    expect(
      readUnansweredUserMessage([
        user,
        {
          id: 'n',
          kind: 'workspace-notice',
          taskIndex: 0,
          notice: parseWorkspaceNotice(NOTICE_STALE),
        },
        { id: 'f', kind: 'turn-failed', taskIndex: 0, state: 'failed' },
      ])?.text,
    ).toBe('Plan a barbecue.');
  });
});

describe('crashedRuntimeStopText', () => {
  it('explains a Stop that substrate refused for a crashed actor', () => {
    const text = crashedRuntimeStopText(
      "The kagent API for installation 'gazelle' failed: AssignWorker prerequisite not met for Actor: public-agents/session-01a2 (got: ACTOR_STATE_CRASHED, want ACTOR_STATE_SUSPENDED or ACTOR_STATE_PAUSED)",
    );
    expect(text).toContain('runtime crashed');
    expect(text).toContain('send a message');
    // What a restart loses, and the way out when it does not come.
    expect(text).toContain('last snapshot');
    expect(text).toContain(
      'may be lost unless they are in an attached workspace',
    );
    expect(text).toContain('continue in a new session');
  });

  it('leaves any other failure to the backend message', () => {
    expect(crashedRuntimeStopText('the cancel was refused')).toBeUndefined();
  });
});
