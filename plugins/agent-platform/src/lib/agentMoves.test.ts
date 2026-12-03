import {
  moveModeOf,
  othersMovedSessions,
  othersUncountedReason,
  yourMovedSessions,
  type AgentMoveSessions,
} from './agentMoves';

const sessions = (
  overrides: Partial<AgentMoveSessions>,
): AgentMoveSessions => ({ yours: [], others: null, ...overrides });

describe('the sessions a move ends', () => {
  it.each([
    [sessions({ yours: [] }), 'You have no session with it.'],
    [
      sessions({ yours: [{ id: 'a', state: 'READY' }] }),
      'Your 1 session with it ends.',
    ],
    [
      sessions({
        yours: [
          { id: 'a', state: 'READY' },
          { id: 'b', state: 'SUSPENDED' },
        ],
        more: true,
      }),
      'Your 2 or more sessions with it end.',
    ],
    [
      sessions({ yours: null, unavailable: 'the agent runtime answered 503' }),
      'Your own sessions with it could not be listed (the agent runtime answered 503). They end all the same.',
    ],
  ])('names your own: %#', (answer, sentence) =>
    expect(yourMovedSessions(answer)).toBe(sentence),
  );

  it.each([
    [
      sessions({ others: null, othersUnavailable: 'kagent refused' }),
      'Every other person’s sessions with it end too. They are not counted here.',
    ],
    [
      sessions({ others: { running: 0, stopped: 0 } }),
      'No other person has a session with it.',
    ],
    // A platform admin may list every person's sessions: the full count.
    [
      sessions({ others: { running: 2, stopped: 1 } }),
      '3 sessions of other people end too: 2 running, 1 stopped.',
    ],
  ])("states every other person's: %#", (answer, sentence) =>
    expect(othersMovedSessions(answer)).toBe(sentence),
  );
});

describe('othersUncountedReason', () => {
  it("gives agent-manager's reason without its lead-in, and none where the others are counted", () => {
    expect(
      othersUncountedReason(
        sessions({
          othersUnavailable:
            'the Sessions of every other person who ran the agent go too, and are not counted: kagent answered PermissionDenied: you may not list sessions in the whole cluster',
        }),
      ),
    ).toBe(
      'Not counted because kagent answered PermissionDenied: you may not list sessions in the whole cluster.',
    );
    expect(
      othersUncountedReason(
        sessions({ others: { running: 1, stopped: 0 }, othersUnavailable: '' }),
      ),
    ).toBeUndefined();
  });
});

describe('moveModeOf', () => {
  it('moves an agent applied from git by pull request, any other live, and never a platform or bare agent', () => {
    expect(moveModeOf('gitops')).toBe('commit');
    expect(moveModeOf('helmrelease')).toBe('apply');
    expect(moveModeOf('platform')).toBeUndefined();
    expect(moveModeOf('none')).toBeUndefined();
  });

  it('never moves an agent whose ownership is unconfirmed or unknown to the portal', () => {
    expect(moveModeOf('unconfirmed')).toBeUndefined();
    expect(moveModeOf('flux-maybe')).toBeUndefined();
  });
});
