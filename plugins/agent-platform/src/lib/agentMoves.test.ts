import {
  agentMoveRefusal,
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

describe('agentMoveRefusal', () => {
  const refused = (message: string) =>
    Object.assign(new Error(message), { code: 'invalid_request' });
  const toPublic = { toPublic: true, organizationLabel: 'Payments' };
  const toPrivate = { toPublic: false, organizationLabel: 'Payments' };

  // agent-manager's refusals of a target without a default model to switch
  // the agent to, word for word (giantswarm/agent-manager#569,
  // TestARefusedMoveWritesAndDeletesNothing).
  it.each([
    [
      'modelConfig "claude" does not exist in namespace public-agents-payments, and public-agents-payments has no default model for the move to switch the agent to (ModelConfigs there: own): have an admin mark one as the default (annotation agent-platform.giantswarm.io/is-default-model-config=true), or change the agent\'s model, first; nothing was written',
      toPublic,
      'Nothing was moved. There is no public model named claude, which it runs on, and none of the public models is the default, so the move has no model to switch it to. Set one as the default under Customize → Models, or add one named claude, then try again.',
    ],
    [
      'modelConfig "claude" does not exist in namespace agents-payments, and agents-payments has no default model (haiku, opus are all marked as the default) for the move to switch the agent to (ModelConfigs there: haiku, opus, own): have an admin mark one as the default (annotation agent-platform.giantswarm.io/is-default-model-config=true), or change the agent\'s model, first; nothing was written',
      toPrivate,
      'Nothing was moved. Payments has no model named claude, which it runs on, and several models of Payments are marked as the default, so the move has no model to switch it to. Set one as the default under Customize → Models, or add one named claude, then try again.',
    ],
    [
      'modelConfig "own" does not exist in namespace public-agents-payments, which has no ModelConfigs, so no default model for the move to switch the agent to: an admin of the organization adds one in the portal or with set_organization_model, then call again; nothing was written',
      toPublic,
      'Nothing was moved. It runs on own, and there is no public model yet to switch it to. Add a public model under Customize → Models, then try again.',
    ],
  ])(
    'says a missing default model in plain words: %#',
    (message, place, words) =>
      expect(agentMoveRefusal(refused(message), place)).toBe(words),
  );

  it('keeps the words of an agent-manager before the switch, which refuses every model the target lacks', () => {
    const message =
      'modelConfig "claude-sonnet" does not exist in namespace public-agents-payments; valid: claude-haiku, own; move_agent takes the agent\'s values unchanged, so the target namespace public-agents-payments must hold what they name: change the agent, or add it there, first; nothing was written';

    expect(agentMoveRefusal(refused(message), toPublic)).toBe(message);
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
