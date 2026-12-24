import sessions from './__fixtures__/sessions.kagent-a8353a0.json';
import session from './__fixtures__/session.kagent-a8353a0.json';
import bareDetail from './__fixtures__/session-detail.bare.json';
import v0_10 from './__fixtures__/sessions.v0-10.json';
import {
  encodeKagentAgentId,
  isSessionRecordEnvelope,
  isSessionRecordList,
  normalizeRuntimeState,
} from './kagentSessionRecord';
import { normalizeSessionDetail } from './kagentSessionDetail';
import { isListableSession, normalizeSessionList } from './kagentSessions';

// Recorded (2026-09) on an earlier controller build, kagent-a8353a0, whose
// sessions still had a `contextId` different from their `id`. Current controllers
// (1.5.0 checked) enforce the two equal, and KagentClient addresses turns by the session id on that basis (T62);
// this fixture is kept for the record's shape, not for that divergence. Its
// `agent` is in the kagent.api.v1 shape, an AgentProvenance `{ref, uid}`.
describe('Session records as sessions (kagent API v2, recorded on kagent-a8353a0)', () => {
  it('tells a ListSessionsResponse from a 0.10 envelope', () => {
    expect(isSessionRecordList(sessions)).toBe(true);
    expect(isSessionRecordList(v0_10)).toBe(false);
    expect(isSessionRecordEnvelope(session)).toBe(true);
    expect(isSessionRecordEnvelope({ data: { session: {} } })).toBe(false);
    // The un-enveloped 0.10 detail also carries `session`, as a 0.10 row.
    expect(isSessionRecordEnvelope(bareDetail)).toBe(false);
  });

  it('normalizes the listing into sessions with the record’s own facts', () => {
    const { sessions: rows, drift } = normalizeSessionList(sessions, 'lab');

    expect(drift).toBeUndefined();
    expect(rows).toHaveLength(1);
    const [first] = rows;
    expect(first).toEqual(
      expect.objectContaining({
        id: `lab/${first.sessionId}`,
        installation: 'lab',
        title: expect.any(String),
        agent: { namespace: 'kagent', name: expect.any(String) },
        agentId: encodeKagentAgentId('kagent', first.agent!.name),
        preparedRevision: sessions.sessions[0].preparedRevision,
        source: 'user',
        state: 'ready',
        contextId: expect.any(String),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
    // Every session the controller lists for a caller is theirs to see.
    expect(rows.every(isListableSession)).toBe(true);
  });

  it('renders each runtime state as a word and a failed session with its reason', () => {
    const real = sessions.sessions[0];
    const withState = (state: string, extra: Record<string, unknown> = {}) => ({
      ...real,
      id: `${real.id}-${state}`,
      state,
      ...extra,
    });
    const { sessions: rows, drift } = normalizeSessionList(
      {
        sessions: [
          withState('RUNTIME_STATE_SUSPENDED'),
          withState('RUNTIME_STATE_READY'),
          withState('RUNTIME_STATE_FAILED', {
            failure: { reason: 'no ready revision' },
          }),
        ],
      },
      'lab',
    );
    expect(drift).toBeUndefined();
    expect(rows.map(s => s.state)).toEqual(['suspended', 'ready', 'failed']);
    expect(rows[2].failure).toEqual(
      expect.objectContaining({ reason: 'no ready revision' }),
    );
    expect(rows.every(isListableSession)).toBe(true);
  });

  it('normalizes a one-session response into a session detail', () => {
    const { detail, drift } = normalizeSessionDetail(session, 'lab');

    expect(drift).toBeUndefined();
    expect(detail?.session.sessionId).toBe(session.session.id);
    expect(detail?.session.state).toBe('ready');
    // Records carry no read-only flag.
    expect(detail?.readOnly).toBeUndefined();
  });

  it('treats an empty response as an empty list, not drift', () => {
    // proto3 JSON omits an empty repeated field entirely.
    expect(normalizeSessionList({}, 'lab')).toEqual({ sessions: [] });
    expect(normalizeSessionList({ sessions: [] }, 'lab')).toEqual({
      sessions: [],
    });
  });

  it('skips a record without an id and says so, keeping the rest', () => {
    const { sessions: rows, drift } = normalizeSessionList(
      { sessions: [{ name: 'no id' }, null, sessions.sessions[0]] },
      'lab',
    );

    expect(rows).toHaveLength(1);
    expect(drift).toEqual({
      kind: 'skipped-rows',
      message: 'skipped 2 unreadable session rows',
    });
  });

  it('says a listing the backend cut is truncated, keeping its rows', () => {
    const { sessions: rows, drift } = normalizeSessionList(
      { sessions: [sessions.sessions[0]], truncated: true },
      'lab',
    );

    expect(rows).toHaveLength(1);
    expect(drift).toEqual({
      kind: 'truncated',
      message: 'the listing was cut at the backend’s page limit',
    });
    expect(normalizeSessionList({ truncated: true }, 'lab').drift?.kind).toBe(
      'truncated',
    );
  });

  it('keeps unknown fields and unknown states out of the way', () => {
    const { sessions: rows } = normalizeSessionList(
      {
        sessions: [
          {
            ...sessions.sessions[0],
            state: 'RUNTIME_STATE_HIBERNATING',
            labels: { team: 'bumblebee' },
          },
        ],
      },
      'lab',
    );
    expect(rows[0].state).toBe('hibernating');
  });

  it('reads the workspace a session works in from its volume source', () => {
    const { sessions: rows } = normalizeSessionList(
      {
        sessions: [
          {
            ...sessions.sessions[0],
            volumeSource: {
              volume: {
                csiDriver: 'nfs.csi.k8s.io',
                volumeHandle: 'nfs-server#share#ws-docs',
              },
              mounts: [
                { subPath: 'sessions/${SESSION_ID}', mountPath: '/workspace' },
              ],
            },
            providers: [
              { hostname: 'github.com', scheme: 'Basic', provider: 'github' },
              {
                hostname: 'api.github.com',
                scheme: 'Bearer',
                provider: 'github',
              },
              // Stored before `provider` existed.
              {
                hostname: 'gitlab.example',
                scheme: 'Basic',
                audience: 'gitlab',
              },
            ],
            changed: ['giantswarm/devctl', 7],
          },
          sessions.sessions[0],
        ],
      },
      'lab',
    );
    expect(rows[0].workspace).toEqual({
      volumeHandle: 'nfs-server#share#ws-docs',
      csiDriver: 'nfs.csi.k8s.io',
      fetched: ['giantswarm/devctl'],
      providers: ['github', 'gitlab'],
    });
    // kagent 2 names no providers on the Session.
    expect(
      normalizeSessionList(
        {
          sessions: [
            { id: 'v1', volumeSource: { volume: { volumeHandle: 'v' } } },
          ],
        },
        'lab',
      ).sessions[0].workspace,
    ).toEqual({ volumeHandle: 'v', fetched: [] });
    // A session started without a workspace has none.
    expect(rows[1].workspace).toBeUndefined();
    expect('workspace' in rows[1]).toBe(false);
  });

  it('reads the Agent from the provenance reference, never from a bare reference', () => {
    const { sessions: rows } = normalizeSessionList(
      {
        sessions: [
          {
            id: 'with-ref',
            agent: {
              ref: { namespace: 'team-a', name: 'reviewer' },
              uid: '9f1c2d3e-0000-4000-8000-000000000001',
            },
          },
          { id: 'without-ref', agent: { uid: '9f1c2d3e' } },
          { id: 'bare-reference', agent: { namespace: 'team-a', name: 'x' } },
        ],
      },
      'lab',
    );
    expect(rows.map(row => [row.sessionId, row.agent, row.agentId])).toEqual([
      [
        'with-ref',
        { namespace: 'team-a', name: 'reviewer' },
        encodeKagentAgentId('team-a', 'reviewer'),
      ],
      ['without-ref', undefined, undefined],
      ['bare-reference', undefined, undefined],
    ]);
  });

  it('spells runtime states as one lower-case word', () => {
    expect(normalizeRuntimeState('RUNTIME_STATE_READY')).toBe('ready');
    expect(normalizeRuntimeState('ready')).toBe('ready');
    expect(normalizeRuntimeState(undefined)).toBeUndefined();
  });

  it('encodes an agent reference the way kagent’s python identifier does', () => {
    expect(encodeKagentAgentId('kagent', 'k8s-agent')).toBe(
      'kagent__NS__k8s_agent',
    );
  });
});
