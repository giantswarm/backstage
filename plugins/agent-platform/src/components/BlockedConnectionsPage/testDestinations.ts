import type { KagentSession } from '@giantswarm/backstage-plugin-agent-platform-common';

import type {
  BlockedDestination,
  EgressBlocksView,
} from '../../hooks/useEgressBlocks';

const HOUR = 3600_000;
export const TEST_NOW = Date.UTC(2026, 11, 16, 12);

export function session(id: string, title: string): KagentSession {
  return {
    id: `lab/${id}`,
    sessionId: id,
    installation: 'lab',
    title,
    agent: { namespace: 'team-a', name: 'coder' },
  } as KagentSession;
}

/** An origin two of the person's Sessions and someone else's met. */
export const NPM: BlockedDestination = {
  id: 'lab|https|registry.npmjs.org|443',
  installation: 'lab',
  scheme: 'https',
  host: 'registry.npmjs.org',
  port: 443,
  attempts: 21,
  lastAt: TEST_NOW - HOUR,
  actors: [],
  name: 'https://registry.npmjs.org',
  allowance: 'origin',
  agents: [
    {
      installation: 'lab',
      namespace: 'team-a',
      name: 'coder',
      displayName: 'Code Helper',
      attempts: 17,
      lastAt: TEST_NOW - HOUR,
    },
  ],
  sessions: [
    {
      id: 's-1',
      session: session('s-1', 'Fix the build'),
      notYours: false,
      agent: { namespace: 'team-a', name: 'coder', displayName: 'Code Helper' },
      attempts: 15,
      lastAt: TEST_NOW - HOUR,
    },
    {
      id: 's-2',
      session: session('s-2', 'Bump deps'),
      notYours: false,
      agent: { namespace: 'team-a', name: 'coder', displayName: 'Code Helper' },
      attempts: 2,
      lastAt: TEST_NOW - 5 * HOUR,
    },
  ],
  sessionCount: 3,
  otherSessions: { count: 1, attempts: 4, namespaces: ['team-a'] },
  unnamedActorAttempts: 0,
  sessionsUnread: false,
  ownershipKnown: true,
};

/** A host the gateway folded, met only by an actor it folded. */
export const FOLDED: BlockedDestination = {
  id: 'lab|https||',
  installation: 'lab',
  scheme: 'https',
  attempts: 3,
  lastAt: TEST_NOW - 20 * HOUR,
  actors: [],
  allowance: 'unnamed',
  agents: [],
  sessions: [],
  sessionCount: 0,
  otherSessions: { count: 0, attempts: 0, namespaces: [] },
  unnamedActorAttempts: 3,
  sessionsUnread: false,
  ownershipKnown: true,
};

/** Raw TCP: nothing allows it. */
export const TCP: BlockedDestination = {
  ...NPM,
  id: 'lab|tcp|db.example.internal|5432',
  scheme: 'tcp',
  host: 'db.example.internal',
  port: 5432,
  attempts: 5,
  name: 'tcp://db.example.internal:5432',
  allowance: 'not-http',
};

export function view(overrides: Partial<EgressBlocksView>): EgressBlocksView {
  return {
    destinations: [],
    installations: ['lab'],
    withoutMetrics: [],
    failures: [],
    read: ['lab'],
    environmentsUnread: false,
    isLoading: false,
    isReadingSessions: false,
    recheck: jest.fn(),
    ...overrides,
  };
}
