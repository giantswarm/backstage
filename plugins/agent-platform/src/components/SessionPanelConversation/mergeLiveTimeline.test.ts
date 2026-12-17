import { createStreamTurn, type StreamTurn } from '../../lib/kagentStreamTurn';
import type { SessionTimeline, TimelineItem } from '../../lib/kagentTimeline';
import { mergeLiveTimeline } from './mergeLiveTimeline';

const polled = (items: TimelineItem[]): SessionTimeline => ({
  items,
  tokens: { total: 0, prompt: 0, completion: 0 },
  skippedMessages: 0,
});

const sent: TimelineItem = {
  kind: 'user-message',
  id: '0:0:0',
  taskIndex: 0,
  messageId: 'sent-1',
  text: 'What is running?',
};

const unanswered: TimelineItem = {
  kind: 'turn-failed',
  id: '0:ended:1',
  taskIndex: 0,
  state: 'completed',
};

const stream = (items: TimelineItem[]): StreamTurn => ({
  ...createStreamTurn('sent-1'),
  dispatched: true,
  items,
});

describe('mergeLiveTimeline', () => {
  it('keeps an unanswered turn when nothing is streaming', () => {
    const merged = mergeLiveTimeline(polled([sent, unanswered]), null, null);

    expect(merged.items.map(item => item.kind)).toEqual([
      'user-message',
      'turn-failed',
    ]);
  });

  it('drops it while the stream shows output the poll has not caught up with', () => {
    const merged = mergeLiveTimeline(
      polled([sent, unanswered]),
      null,
      stream([
        {
          kind: 'agent-message',
          id: 'stream:0',
          taskIndex: 0,
          messageId: 'reply-1',
          text: 'Three pods.',
        },
      ]),
    );

    expect(merged.items.map(item => item.kind)).toEqual([
      'user-message',
      'agent-message',
    ]);
  });

  it('keeps it while the stream holds only a workspace notice', () => {
    const merged = mergeLiveTimeline(
      polled([sent, unanswered]),
      null,
      stream([
        {
          kind: 'workspace-notice',
          id: 'stream:0',
          taskIndex: 0,
          messageId: 'notice-1',
          notice: {
            text: 'Repositories could not be updated.',
            entries: [
              { kind: 'other', text: 'Repositories could not be updated.' },
            ],
            severity: 'warning',
          },
        },
      ]),
    );

    expect(merged.items.map(item => item.kind)).toEqual([
      'user-message',
      'turn-failed',
      'workspace-notice',
    ]);
  });

  it('keeps it while the stream holds only what the poll has', () => {
    const reply: TimelineItem = {
      kind: 'workspace-notice',
      id: '0:1:1',
      taskIndex: 0,
      messageId: 'notice-1',
      notice: {
        text: 'Repositories could not be updated.',
        entries: [
          { kind: 'other', text: 'Repositories could not be updated.' },
        ],
        severity: 'warning',
      },
    };
    const merged = mergeLiveTimeline(
      polled([sent, reply, unanswered]),
      null,
      stream([{ ...reply, id: 'stream:0' }]),
    );

    expect(merged.items.map(item => item.kind)).toEqual([
      'user-message',
      'workspace-notice',
      'turn-failed',
    ]);
  });
});
