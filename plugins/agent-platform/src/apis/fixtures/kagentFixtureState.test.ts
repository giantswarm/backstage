import {
  isAgentWorking,
  MUSTER_META_TOOLS,
  musterToolserversOf,
  normalizeTaskList,
  readAttachment,
  readRuntimeLoss,
  type A2aPartWire,
  type A2aTaskWire,
} from '@giantswarm/backstage-plugin-agent-platform-common';
import {
  createFixtureDataSet,
  setFixtureScenarioForTests,
  type FixtureSession,
  type SessionTurn,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';

import { readPendingConfirmation } from '../../lib/kagentHitl';
import { applyStreamEvent, createStreamTurn } from '../../lib/kagentStreamTurn';
import { buildTimeline } from '../../lib/kagentTimeline';
import { sessionCostOf } from '../../lib/sessionCost';
import { AgentManagerFixtureState } from './agentManagerFixtureState';
import {
  conversationOf,
  FIXTURE_OTHER_TOOLSERVER,
  FIXTURE_QUESTIONS,
  FIXTURE_REPLY,
  FRAME_MS,
  CODE_BLOCK_REPLY,
  CODE_BLOCK_USER_MESSAGE,
  LONG_USER_MESSAGE,
  LONG_USER_MESSAGE_REPLY,
  MUSTER_TOOLS_REPLY,
  MUSTER_TOOLS_USER_MESSAGE,
  WORKING_STEP_MS,
} from './kagentConversations';
import { USER_MESSAGE_LINES } from '../../components/SessionTimeline/UserMessage/UserMessage';
import { KagentFixtureApi } from './KagentFixtureApi';
import {
  hitlRequestOf,
  hitlResponseOf,
  KagentFixtureState,
  REFUSED_TRIES,
  STREAM_CUT_MS,
} from './kagentFixtureState';

const NOW = Date.parse('2026-11-14T12:00:00Z');
const INSTALLATION = 'meadow';

function setup() {
  const data = createFixtureDataSet({ now: NOW });
  let now = NOW;
  const state = new KagentFixtureState(data, () => now);
  const sessionWith = (turn: SessionTurn): FixtureSession =>
    data.sessions.find(
      session => session.installation === INSTALLATION && session.turn === turn,
    )!;
  return {
    data,
    state,
    sessionWith,
    advance: (ms: number) => {
      now += ms;
      jest.advanceTimersByTime(ms);
    },
  };
}

const message = (text: string) => ({ messageId: `m-${text}`, text });

/** The frames a stream hands over, and how it ended. */
function collect() {
  const frames: unknown[] = [];
  return { frames, onEvent: (frame: unknown) => frames.push(frame) };
}

const allParts = (tasks: A2aTaskWire[]): A2aPartWire[] =>
  tasks.flatMap(task =>
    (task.history ?? []).flatMap(
      entry => (entry as { parts?: A2aPartWire[] }).parts ?? [],
    ),
  );

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('KagentFixtureState: the seeded sessions', () => {
  it('lists the sessions of the installation, read by the real parser', () => {
    const { data, state } = setup();
    const sessions = state.listSessions(INSTALLATION);
    expect(sessions.map(session => session.sessionId).sort()).toEqual(
      data.sessions
        .filter(session => session.installation === INSTALLATION)
        .map(session => session.id)
        .sort(),
    );
    expect(
      sessions.every(session => session.installation === INSTALLATION),
    ).toBe(true);
  });

  it('builds every conversation from recordings the real parser reads without drift', () => {
    const { data } = setup();
    for (const session of data.sessions) {
      const tasks = conversationOf(session);
      const { drift } = normalizeTaskList(
        tasks.length ? { tasks } : { totalSize: 0 },
      );
      expect(drift).toBeUndefined();
    }
  });

  it('summarises the states of the turns as the backend does', () => {
    const { state, sessionWith } = setup();
    const { states } = state.listSessionStates(INSTALLATION);
    const of = (turn: SessionTurn) =>
      states.find(entry => entry.sessionId === sessionWith(turn).id);
    expect(of('working')).toMatchObject({ state: 'working' });
    expect(of('approval')).toMatchObject({
      state: 'input-required',
    });
    expect(of('askUser')).toMatchObject({ state: 'input-required' });
    expect(of('failed')).toMatchObject({
      state: 'failed',
      failureReason: expect.any(String),
    });
    expect(of('canceled')).toMatchObject({ state: 'canceled' });
    expect(of('runtimeLost')).toMatchObject({ failureReason: 'runtime-lost' });
    // Newest first, and only the sessions of the last seven days.
    const moved = states.map(entry => entry.changedAt ?? 0);
    expect(states.length).toBeGreaterThan(0);
    for (const changedAt of moved) {
      expect(NOW - changedAt).toBeLessThanOrEqual(7 * 24 * 60 * 60 * 1000);
    }
  });

  it('reads a running turn, kept current, and the recorded attachment', () => {
    const { state, sessionWith, advance } = setup();
    const { id } = sessionWith('working');
    advance(60 * 60 * 1000);
    const tasks = state.listSessionTasks(INSTALLATION, id);
    expect(isAgentWorking(tasks, Date.now())).toBe(true);
    const attachments = allParts(tasks).map(readAttachment).filter(Boolean);
    expect(attachments).toEqual([
      expect.objectContaining({
        name: 'screenshot.png',
        declaredType: 'image/png',
      }),
    ]);
  });

  it('lands the running turn’s tool calls one by one, the last one still out', () => {
    const { state, sessionWith, advance } = setup();
    const { id } = sessionWith('working');
    const calls = () => {
      const tasks = state.listSessionTasks(INSTALLATION, id);
      const types = allParts([tasks[tasks.length - 1]]).map(
        part =>
          (part as { metadata?: { adk_type?: string } }).metadata?.adk_type,
      );
      return {
        calls: types.filter(type => type === 'function_call').length,
        results: types.filter(type => type === 'function_response').length,
      };
    };
    // Nothing lands before the session is read: the list alone is not it.
    state.listSessions(INSTALLATION);
    advance(60 * 1000);
    // Its first read sends the second call out, and the next one lands after
    // its result.
    expect(calls()).toEqual({ calls: 2, results: 1 });
    advance(2 * WORKING_STEP_MS);
    expect(calls()).toEqual({ calls: 3, results: 2 });
    advance(60 * 60 * 1000);
    const { calls: all, results } = calls();
    expect(results).toBe(all - 1);
    expect(
      isAgentWorking(state.listSessionTasks(INSTALLATION, id), Date.now()),
    ).toBe(true);
  });

  it('puts a user message longer than the timeline shows, and an answer to it, on the long message session', () => {
    const { data, state } = setup();
    const { id } = data.sessions.find(
      session =>
        session.installation === INSTALLATION && session.message === 'long',
    )!;
    const texts = allParts(state.listSessionTasks(INSTALLATION, id)).map(
      part => (part as { text?: string }).text,
    );
    // The person's message alone, without an attachment, and the answer to it.
    expect(texts).toEqual([LONG_USER_MESSAGE, LONG_USER_MESSAGE_REPLY]);
    expect(LONG_USER_MESSAGE.split('\n').length).toBeGreaterThan(
      2 * USER_MESSAGE_LINES,
    );
  });

  it('puts an answer with a long-lined code block on the code block session', () => {
    const { data, state } = setup();
    const { id } = data.sessions.find(
      session =>
        session.installation === INSTALLATION &&
        session.message === 'codeBlock',
    )!;
    const texts = allParts(state.listSessionTasks(INSTALLATION, id)).map(
      part => (part as { text?: string }).text,
    );
    expect(texts).toEqual([CODE_BLOCK_USER_MESSAGE, CODE_BLOCK_REPLY]);
    expect(CODE_BLOCK_REPLY).toMatch(/```text\n.{200,}\n/);
  });

  it('calls each of muster’s meta tools on the muster tools session', () => {
    const { data, state } = setup();
    const session = data.sessions.find(
      candidate =>
        candidate.installation === INSTALLATION &&
        candidate.message === 'musterTools',
    )!;
    const agentName = session.agent.name;
    const tasks = state.listSessionTasks(INSTALLATION, session.id);
    const { items } = buildTimeline(
      normalizeTaskList({ tasks }).tasks,
      musterToolserversOf(agentName),
    );
    const calls = items.filter(item => item.kind === 'tool-call');
    const texts = items
      .filter(
        item => item.kind === 'user-message' || item.kind === 'agent-message',
      )
      .map(item => (item as { text: string }).text);
    expect(texts).toEqual([MUSTER_TOOLS_USER_MESSAGE, MUSTER_TOOLS_REPLY]);
    // The calls come between the question and the answer.
    expect(items.map(item => item.kind)).toEqual([
      'user-message',
      ...items
        .slice(1, -1)
        .map(item => (item.kind === 'approval' ? 'approval' : 'tool-call')),
      'agent-message',
    ]);
    expect(items.filter(item => item.kind === 'approval')).toHaveLength(1);

    // Every call answered, every meta tool among them, behind the agent's
    // carrier prefix.
    expect(calls.every(call => !call.isPending)).toBe(true);
    expect(new Set(calls.map(call => call.muster?.tool))).toEqual(
      new Set([...MUSTER_META_TOOLS, undefined]),
    );
    expect(
      calls.every(
        call => call.muster?.identifier.startsWith(`${agentName}.`) ?? true,
      ),
    ).toBe(true);

    // The tool called and the one described are a serving connector's here.
    const serving = data.connectors
      .filter(
        connector =>
          connector.installation === INSTALLATION &&
          !connector.namespace &&
          ['Connected', 'Running'].includes(connector.state),
      )
      .map(connector => connector.name);
    const called = calls.find(call => call.muster?.tool === 'call_tool')!;
    const described = calls.find(
      call => call.muster?.tool === 'describe_tool',
    )!;
    expect(called.toolName).toBe(`x_${serving[0]}_list_records`);
    expect(described.args).toEqual({ name: `x_${serving[1]}_get_records` });

    // The harness's built-ins, unprefixed: a skill load first, then a file
    // read and write by path.
    const builtins = calls.filter(
      call => !call.muster && !call.toolName.includes('.'),
    );
    expect(
      builtins.map(call => [call.toolName, Object.keys(call.args as object)]),
    ).toEqual([
      ['load_skill', ['name']],
      ['read_file', ['file_path']],
      ['write_file', ['file_path', 'content']],
    ]);
    expect(calls[0].toolName).toBe('load_skill');

    // The write was approved first: its approval row, decided, comes right
    // before it, and names the same call.
    const write = items.findIndex(
      item => item.kind === 'tool-call' && item.toolName === 'write_file',
    );
    expect(items[write - 1]).toMatchObject({
      kind: 'approval',
      asks: 'approval',
      toolName: 'write_file',
      verdict: 'approved',
      args: { file_path: 'notes/records.md' },
    });

    // Another server's meta-named tool and the call that does not fit keep
    // their names and their wrappers.
    const misfits = calls.filter(
      call => !call.muster && call.toolName.includes('.'),
    );
    expect(misfits).toEqual([
      expect.objectContaining({
        toolName: `${FIXTURE_OTHER_TOOLSERVER}.list_resources`,
        args: { arguments: {} },
      }),
      expect.objectContaining({
        toolName: `${agentName}.call_tool`,
        args: { arguments: { arguments: { limit: 5 } } },
      }),
    ]);
    expect(misfits.every(call => !call.via)).toBe(true);
  });

  it('gives the turn total session no context reading, and the others one', () => {
    const { data, state } = setup();
    const contextOf = (session: FixtureSession) =>
      buildTimeline(
        normalizeTaskList(state.listSessionTasks(INSTALLATION, session.id))
          .tasks,
      ).context;
    const total = data.sessions.find(
      session =>
        session.installation === INSTALLATION && session.usage === 'turnTotal',
    )!;
    // A total over several calls, as the claude Harness reports one: no
    // call's context is known, so the composer shows no context chip.
    expect(contextOf(total)).toMatchObject({ perCall: false });
    const completed = data.sessions.find(
      session =>
        session.installation === INSTALLATION &&
        session.turn === 'completed' &&
        !session.usage,
    )!;
    expect(contextOf(completed)).toMatchObject({ perCall: true });
  });

  it('gives the subscription session a cost that only the subscription hides', () => {
    const { data, state } = setup();
    const session = data.sessions.find(
      candidate =>
        candidate.installation === INSTALLATION &&
        candidate.usage === 'subscription',
    )!;
    const { tokens } = buildTimeline(
      normalizeTaskList(state.listSessionTasks(INSTALLATION, session.id)).tasks,
    );
    expect(tokens.prompt + tokens.completion).toBeGreaterThan(0);
    expect(tokens.costUsd).toBeGreaterThan(0);
    const input = {
      model: 'gpt-5.1-codex',
      tokens,
      rates: {},
      tier: 'none' as const,
      windowDays: 7,
    };
    expect(sessionCostOf({ ...input, subscription: false })).toMatchObject({
      kind: 'reported',
    });
    expect(sessionCostOf({ ...input, subscription: true })).toBeUndefined();
  });

  it('reads the confirmations a turn waits on', () => {
    const { state, sessionWith } = setup();
    expect(
      readPendingConfirmation(
        state.listSessionTasks(INSTALLATION, sessionWith('approval').id),
      ),
    ).toMatchObject({ asks: 'approval', toolName: 'filter_tools' });
    expect(
      readPendingConfirmation(
        state.listSessionTasks(INSTALLATION, sessionWith('askUser').id),
      ),
    ).toMatchObject({
      asks: 'input',
      questions: [
        {
          question: FIXTURE_QUESTIONS[0].question,
          choices: FIXTURE_QUESTIONS[0].choices,
          multiple: false,
        },
        { question: FIXTURE_QUESTIONS[1].question, multiple: false },
      ],
    });
  });

  it('reports a lost runtime on the session and in its conversation', () => {
    const { state, sessionWith } = setup();
    const { id } = sessionWith('runtimeLost');
    const detail = state.getSessionDetail(INSTALLATION, id);
    const loss = readRuntimeLoss(
      detail?.session,
      state.listSessionTasks(INSTALLATION, id),
    );
    expect(loss).toMatchObject({ reported: true });
    expect(JSON.stringify(detail)).not.toContain('compute.internal');
  });

  it('totals the usage of the conversations as the backend does', () => {
    const { state } = setup();
    const usage = state.getSessionUsage(INSTALLATION);
    expect(usage.windowDays).toBe(30);
    expect(usage.daily).toHaveLength(31);
    expect(usage.totals.sessions).toBeGreaterThan(0);
    expect(usage.totals.turns).toBeGreaterThanOrEqual(usage.totals.sessions);
    expect(usage.totals.inputTokens).toBeGreaterThan(0);
    expect(usage.topTools.map(tool => tool.tool)).toContain('filter_tools');
    expect(usage.byAgent.reduce((sum, agent) => sum + agent.sessions, 0)).toBe(
      usage.totals.sessions,
    );
  });

  it('has agents whose runtime reports a cost and agents whose runtime does not', () => {
    const { state } = setup();
    const { byAgent } = state.getSessionUsage(INSTALLATION);
    const reported = byAgent.filter(agent => agent.costUsd !== undefined);
    expect(reported.length).toBeGreaterThan(0);
    expect(reported.length).toBeLessThan(byAgent.length);
    for (const agent of reported) {
      expect(agent.costUsd).toBeGreaterThan(0);
    }
  });

  it('starts no conversation before its session was created', () => {
    const { data } = setup();
    for (const session of data.sessions) {
      const created = Date.parse(session.createdAt);
      for (const task of conversationOf(session)) {
        const at = (task.metadata as Record<string, string>)[
          'kagent.dev/task-created-at'
        ];
        expect(Date.parse(at)).toBeGreaterThanOrEqual(created);
      }
    }
  });

  it('answers the raw bodies of a session for its export', () => {
    const { state, sessionWith } = setup();
    const { id } = sessionWith('completed');
    const { sessionBody, tasksBody } = state.getRawSession(INSTALLATION, id);
    expect(sessionBody).toMatchObject({ session: { id } });
    expect(tasksBody).toMatchObject({ totalSize: 1 });
  });

  it('refuses what kagent refuses', () => {
    const { state } = setup();
    expect(() => state.getSessionDetail(INSTALLATION, 'gone')).toThrow(
      expect.objectContaining({
        name: 'NotFoundError',
        status: 404,
        message: `That session does not exist on installation '${INSTALLATION}'. It may have been deleted, or it may belong to another user.`,
      }),
    );
    expect(() => state.listSessionTasks(INSTALLATION, 'gone')).toThrow(
      expect.objectContaining({ name: 'ForbiddenError', status: 403 }),
    );
    expect(() => state.listSessions('tarragon')).toThrow(
      expect.objectContaining({ status: 500, reason: 'timeout' }),
    );
  });

  it('fails every kagent read of the unreachable installation alike', async () => {
    const { state } = setup();
    const api = new KagentFixtureApi(() => state);
    const timeout = expect.objectContaining({ reason: 'timeout' });
    await expect(api.listSessions('tarragon')).rejects.toEqual(timeout);
    await expect(api.getIdentity('tarragon')).rejects.toEqual(timeout);
    await expect(api.listAgentNamespaces('tarragon')).rejects.toEqual(timeout);
  });

  it("lists the installations of the state's own data set", async () => {
    const data = createFixtureDataSet({
      now: NOW,
      installations: { count: 1, states: ['unreachable'] },
    });
    const api = new KagentFixtureApi(() => new KagentFixtureState(data));
    await expect(api.listInstallations()).resolves.toEqual([
      { name: 'meadow', reachable: false, reason: 'timeout' },
    ]);
  });
});

describe('KagentFixtureState: turns', () => {
  it('opens a session agent-manager started and replays a turn on it', async () => {
    const { data, state, advance } = setup();
    const agent = data.agents.find(
      candidate =>
        candidate.installation === INSTALLATION &&
        candidate.state === 'ready' &&
        data.organizations.some(
          organization =>
            organization.namespace === candidate.namespace &&
            organization.state === 'ready',
        ),
    )!;
    const manager = new AgentManagerFixtureState(
      data,
      () => NOW,
      () => state,
    );
    const { session: started } = manager.startSession(INSTALLATION, {
      namespace: agent.namespace,
      name: agent.name,
      requestId: 'request-1',
      sessionName: 'Check the fixtures',
    });
    const session = { id: started.id! };

    expect(state.getSessionDetail(INSTALLATION, session.id)).toMatchObject({
      session: { sessionId: session.id, title: 'Check the fixtures' },
    });
    expect(state.listSessionTasks(INSTALLATION, session.id)).toEqual([]);

    const { frames, onEvent } = collect();
    const ended = state.streamMessage(
      INSTALLATION,
      session.id,
      agent,
      message('hello'),
      onEvent,
    );
    expect(frames).toHaveLength(1);
    advance(20 * FRAME_MS);
    await expect(ended).resolves.toEqual({});

    const turn = frames.reduce(applyStreamEvent, createStreamTurn('m-hello'));
    expect(turn.isFinal).toBe(true);
    expect(JSON.stringify(turn.items)).toContain(FIXTURE_REPLY);

    const [task] = state.listSessionTasks(INSTALLATION, session.id);
    expect(task.status?.state).toBe('completed');
    expect(task.history?.[0]).toMatchObject({
      messageId: 'm-hello',
      role: 'user',
    });
    expect(JSON.stringify(task.history)).toContain(FIXTURE_REPLY);
  });

  it('runs a turn on after its stream was cut, and follows it again', async () => {
    const { state, sessionWith, advance } = setup();
    const session = sessionWith('completed');
    const control = new AbortController();
    const first = collect();
    const ended = state.streamMessage(
      INSTALLATION,
      session.id,
      session.agent,
      message('cut'),
      first.onEvent,
      control.signal,
    );
    advance(FRAME_MS);
    control.abort();
    await expect(ended).resolves.toEqual({});

    const taskId = (first.frames[0] as { task: { id: string } }).task.id;
    expect(() =>
      state.streamMessage(
        INSTALLATION,
        session.id,
        session.agent,
        message('again'),
        () => {},
      ),
    ).toThrow(
      expect.objectContaining({
        name: 'TurnActiveError',
        message: expect.stringContaining(
          'still working on the previous message',
        ),
      }),
    );

    const second = collect();
    const followed = state.subscribeToTask(
      INSTALLATION,
      session.id,
      taskId,
      second.onEvent,
    );
    expect(second.frames[0]).toMatchObject({ task: { id: taskId } });
    advance(20 * FRAME_MS);
    await expect(followed).resolves.toEqual({});
    const tasks = state.listSessionTasks(INSTALLATION, session.id);
    expect(tasks[tasks.length - 1].status?.state).toBe('completed');
  });

  it('keeps the seeded running turn open until the stream is cut, and cancels it', async () => {
    const { state, sessionWith, advance } = setup();
    const { id } = sessionWith('working');
    const tasks = state.listSessionTasks(INSTALLATION, id);
    const taskId = tasks[tasks.length - 1].id!;
    const cut = collect();
    const followed = state.subscribeToTask(
      INSTALLATION,
      id,
      taskId,
      cut.onEvent,
    );
    expect(cut.frames).toHaveLength(1);
    advance(STREAM_CUT_MS);
    await expect(followed).resolves.toEqual({});

    // A subscription sees the cancel at once.
    const following = collect();
    const again = state.subscribeToTask(
      INSTALLATION,
      id,
      taskId,
      following.onEvent,
    );
    state.cancelTask(INSTALLATION, id, taskId);
    await expect(again).resolves.toEqual({});
    expect(following.frames[1]).toMatchObject({
      statusUpdate: { status: { state: 'TASK_STATE_CANCELED' } },
    });
    const after = state.listSessionTasks(INSTALLATION, id);
    expect(after[after.length - 1].status?.state).toBe('canceled');
    // Canceling a turn already over is no error, and nothing changes.
    state.cancelTask(INSTALLATION, id, taskId);
    expect(() => state.cancelTask(INSTALLATION, id, 'gone')).toThrow(
      expect.objectContaining({ name: 'NotFoundError' }),
    );
  });

  it('resumes an approved tool call, and refuses a second answer', async () => {
    const { state, sessionWith, advance } = setup();
    const { id, agent } = sessionWith('approval');
    const pending = readPendingConfirmation(
      state.listSessionTasks(INSTALLATION, id),
    )!;
    const ended = state.streamAnswer(
      INSTALLATION,
      id,
      agent,
      {
        messageId: 'm-answer',
        taskId: pending.taskId,
        decision: 'approve',
        askedIn: pending.askedIn,
      },
      () => {},
    );
    advance(20 * FRAME_MS);
    await ended;
    const tasks = state.listSessionTasks(INSTALLATION, id);
    expect(tasks[0].status?.state).toBe('completed');
    expect(tasks[0].history).toContainEqual(
      expect.objectContaining({ messageId: 'm-answer', role: 'user' }),
    );
    expect(readPendingConfirmation(tasks)).toBeUndefined();
    // The approved call ran: its recorded result follows the confirmation.
    expect(JSON.stringify(tasks[0].history)).toContain('total_tools');

    expect(() =>
      state.streamAnswer(
        INSTALLATION,
        id,
        agent,
        { messageId: 'm-again', taskId: pending.taskId, decision: 'approve' },
        () => {},
      ),
    ).toThrow(
      expect.objectContaining({
        name: 'ConflictError',
        message: `The agent on installation '${INSTALLATION}' is not waiting for a decision on this turn; it may already have been answered.`,
      }),
    );
  });

  it('checks answers to questions as the backend does', async () => {
    const { state, sessionWith, advance } = setup();
    const { id, agent } = sessionWith('askUser');
    const pending = readPendingConfirmation(
      state.listSessionTasks(INSTALLATION, id),
    )!;
    const answer = {
      messageId: 'm-answer',
      taskId: pending.taskId,
      askedIn: pending.askedIn,
    };
    expect(() =>
      state.streamAnswer(
        INSTALLATION,
        id,
        agent,
        { ...answer, decision: 'reject' },
        () => {},
      ),
    ).toThrow(expect.objectContaining({ status: 400 }));
    expect(() =>
      state.streamAnswer(
        INSTALLATION,
        id,
        agent,
        { ...answer, decision: 'approve', answers: [['kube-system']] },
        () => {},
      ),
    ).toThrow(
      'The agent asked 2 question(s) and 1 answer(s) were given; every question needs one entry, in order.',
    );
    expect(() =>
      state.streamAnswer(
        INSTALLATION,
        id,
        agent,
        { ...answer, askedIn: 'elsewhere', decision: 'approve' },
        () => {},
      ),
    ).toThrow(expect.objectContaining({ name: 'ConflictError' }));

    const ended = state.streamAnswer(
      INSTALLATION,
      id,
      agent,
      { ...answer, decision: 'approve', answers: [['kube-system'], ['no']] },
      () => {},
    );
    advance(20 * FRAME_MS);
    await ended;
    const [task] = state.listSessionTasks(INSTALLATION, id);
    expect(task.status?.state).toBe('completed');
    expect(JSON.stringify(task.history)).toContain('kube-system\\nno');
  });

  it('fails a turn on a session whose runtime kagent lost', async () => {
    const { state, sessionWith, advance } = setup();
    const { id, agent } = sessionWith('runtimeLost');
    const ended = state.streamMessage(
      INSTALLATION,
      id,
      agent,
      message('still there?'),
      () => {},
    );
    advance(10 * FRAME_MS);
    await ended;
    const tasks = state.listSessionTasks(INSTALLATION, id);
    expect(tasks[tasks.length - 1].status).toMatchObject({
      state: 'failed',
      message: {
        parts: [{ text: `actor "ai-${id}" request timed out` }],
      },
    });
  });

  it('moves the session record with its turns', async () => {
    const { data, state, sessionWith, advance } = setup();
    const old = data.sessions.find(
      session =>
        session.installation === INSTALLATION &&
        session.state === 'ready' &&
        session.turn === 'completed' &&
        NOW - Date.parse(session.updatedAt) > 7 * 24 * 60 * 60 * 1000,
    )!;
    expect(
      state
        .listSessionStates(INSTALLATION)
        .states.some(entry => entry.sessionId === old.id),
    ).toBe(false);
    advance(1000);
    const ended = state.streamMessage(
      INSTALLATION,
      old.id,
      old.agent,
      message('back again'),
      () => {},
    );
    expect(
      state
        .listSessionStates(INSTALLATION)
        .states.find(entry => entry.sessionId === old.id),
    ).toMatchObject({ state: 'submitted' });
    expect(
      state.getSessionDetail(INSTALLATION, old.id)?.session.updatedAt,
    ).toBe(new Date(NOW + 1000).toISOString());
    advance(20 * FRAME_MS);
    await ended;

    const waiting = sessionWith('approval');
    const pending = readPendingConfirmation(
      state.listSessionTasks(INSTALLATION, waiting.id),
    )!;
    const answered = state.streamAnswer(
      INSTALLATION,
      waiting.id,
      waiting.agent,
      { messageId: 'm-answer', taskId: pending.taskId, decision: 'approve' },
      () => {},
    );
    expect(
      state.getSessionDetail(INSTALLATION, waiting.id)?.session.state,
    ).toBe('ready');
    advance(20 * FRAME_MS);
    await answered;
  });

  it('refuses a turn on a session whose runtime is not ready', () => {
    const { data, state } = setup();
    for (const runtime of ['creating', 'deleting', 'failed'] as const) {
      const session = data.sessions.find(
        candidate =>
          candidate.installation === INSTALLATION &&
          candidate.state === runtime,
      )!;
      expect(() =>
        state.streamMessage(
          INSTALLATION,
          session.id,
          session.agent,
          message('hello'),
          () => {},
        ),
      ).toThrow(
        expect.objectContaining({
          name: 'ConflictError',
          message: `The kagent API for installation '${INSTALLATION}' reported a conflict: AgentInstance ${session.id} cannot accept a task in state AGENT_INSTANCE_STATE_${runtime.toUpperCase()} with operation AGENT_INSTANCE_OPERATION_UNSPECIFIED: conflict`,
        }),
      );
    }
  });

  it('ends the streams of a deleted session at once', async () => {
    const { state, sessionWith, advance } = setup();
    const session = sessionWith('completed');
    const ended = state.streamMessage(
      INSTALLATION,
      session.id,
      session.agent,
      message('going'),
      () => {},
    );
    advance(FRAME_MS);
    state.deleteSession(INSTALLATION, session.id);
    await expect(ended).resolves.toEqual({});
  });

  it('reads and answers the HITL requests as the backend does', () => {
    const waitingOn = (payload: Record<string, unknown>) => ({
      status: {
        state: 'TASK_STATE_INPUT_REQUIRED',
        message: {
          extensions: ['https://kagent.dev/extensions/hitl/v1'],
          metadata: { 'https://kagent.dev/extensions/hitl/v1': payload },
        },
      },
    });
    const signIn = hitlRequestOf(
      waitingOn({ type: 'url_elicitation_request', id: 'sign-in-1' }),
    )!;
    expect(
      hitlResponseOf(signIn, {
        messageId: 'm',
        taskId: 't',
        decision: 'reject',
      }),
    ).toEqual({
      type: 'url_elicitation_response',
      id: 'sign-in-1',
      action: 'decline',
    });
    const nested = hitlRequestOf(
      waitingOn({
        type: 'tool_approval_request',
        tools: [{ id: 'parent' }],
        nested: { tools: [{ id: 'child', name: 'filter_tools' }] },
      }),
    )!;
    expect(
      hitlResponseOf(nested, {
        messageId: 'm',
        taskId: 't',
        decision: 'approve',
      }),
    ).toEqual({
      type: 'tool_approval_response',
      approvals: [{ id: 'child', approved: true }],
    });
  });

  it('renames and deletes a session', () => {
    const { state, sessionWith } = setup();
    const { id } = sessionWith('completed');
    state.renameSession(INSTALLATION, id, 'Renamed');
    expect(state.getSessionDetail(INSTALLATION, id)?.session.title).toBe(
      'Renamed',
    );
    expect(() => state.renameSession(INSTALLATION, id, ' padded')).toThrow(
      expect.objectContaining({ status: 400 }),
    );
    state.deleteSession(INSTALLATION, id);
    expect(() => state.getSessionDetail(INSTALLATION, id)).toThrow(
      expect.objectContaining({ name: 'NotFoundError' }),
    );
    expect(() => state.deleteSession(INSTALLATION, id)).toThrow(
      expect.objectContaining({ name: 'NotFoundError' }),
    );
  });
});

describe('KagentFixtureState: a send kagent does not take yet', () => {
  afterEach(() => setFixtureScenarioForTests(undefined));

  function suspendedSession() {
    const { data, state } = setup();
    const session = data.sessions.find(
      candidate =>
        candidate.installation === INSTALLATION &&
        candidate.state === 'suspended',
    )!;
    const send = () =>
      state.streamMessage(
        INSTALLATION,
        session.id,
        session.agent,
        message('hello'),
        () => {},
      );
    return { send };
  }

  it('takes a message on its fourth try in send-not-accepted', () => {
    setFixtureScenarioForTests('send-not-accepted');
    const { send } = suspendedSession();

    for (let attempt = 0; attempt < REFUSED_TRIES; attempt += 1) {
      expect(send).toThrow(
        expect.objectContaining({
          name: 'SendNotAcceptedError',
          retryAfterMs: 100,
          status: 503,
        }),
      );
    }
    expect(send).not.toThrow();
  });

  it('never takes one in send-never-accepted', () => {
    setFixtureScenarioForTests('send-never-accepted');
    const { send } = suspendedSession();

    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(send).toThrow(
        expect.objectContaining({ name: 'SendNotAcceptedError' }),
      );
    }
  });

  it('refuses an answer the same way, in an answer’s words', async () => {
    setFixtureScenarioForTests('send-never-accepted');
    const { data, state } = setup();
    const session = data.sessions.find(
      candidate =>
        candidate.installation === INSTALLATION &&
        candidate.turn === 'approval',
    )!;
    // The approval the seeded turn waits on.
    const taskId = state.listSessionTasks(INSTALLATION, session.id).at(-1)!
      .id as string;

    expect(() =>
      state.streamAnswer(
        INSTALLATION,
        session.id,
        session.agent,
        { messageId: 'a-1', taskId, decision: 'approve' },
        () => {},
      ),
    ).toThrow(
      expect.objectContaining({
        name: 'SendNotAcceptedError',
        message: expect.stringContaining('your answer did not reach the agent'),
      }),
    );
  });
});
