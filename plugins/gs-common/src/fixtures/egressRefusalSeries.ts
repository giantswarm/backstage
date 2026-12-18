import { AgentgatewayAtenetEgressRefusalsTotal } from '../mimirMetrics';
import { DAY, HOUR } from './builders';
import type { FixtureDataSet } from './dataSet';
import type { FixtureCounterSeries } from './gatewayUsage';

/** The gateway's two pods: each counts on its own. */
const POD_A = 'atenet-egress-6c9f7d-a1b2c';
const POD_B = 'atenet-egress-6c9f7d-d3e4f';

/** What the gateway writes past its series bounds. */
const FOLDED = 'other';

/**
 * A Session that is not the guest's, of an agent the guest can list: kagent
 * does not list it to the guest, but names its agent where the guest may
 * list everyone's sessions' agents ({@link egressSessionAgentsOf}).
 */
export const FOREIGN_SESSION_ID = '0f9e8d7c-6b5a-4f3e-9d2c-1b0a9f8e7d6c';

/** A Session that is not the guest's, of an agent the guest cannot list. */
export const RESTRICTED_SESSION_ID = '5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d';

/** The agent of {@link RESTRICTED_SESSION_ID}, in no namespace the guest reads. */
export const RESTRICTED_AGENT = {
  namespace: 'agents-night-watch-0d1e2',
  name: 'night-watch',
};

type Refusals = {
  pod: string;
  atespace: string;
  actor: string;
  scheme: string;
  host: string;
  port: number;
  /** Each change of the counter: `[ms before now, value]`, oldest first. */
  counts: readonly (readonly [ago: number, value: number])[];
};

/**
 * The Substrate egress gateway's `agentgateway_atenet_egress_refusals_total`
 * on one installation, as Mimir holds it: refusals of the first three of its
 * Sessions to a handful of destinations, one per state the Blocked outgoing
 * connections page shows. An origin two Sessions and someone else's met, on
 * both pods, one of which restarted; another port; raw TCP, older than a
 * week; a host the gateway folded; refusals of an actor it folded; plain
 * HTTP; the same origin refused to a session of the agent on a coding
 * Harness; and a series older than 30 days that has not risen since. None
 * where the installation has no Session (the `empty` scenario).
 */
export function egressRefusalSeriesOf(
  data: FixtureDataSet,
  installation: string,
): FixtureCounterSeries[] {
  const sessions = data.sessions.filter(
    session => session.installation === installation,
  );
  if (sessions.length === 0) {
    return [];
  }
  const [first, second = first, third = second] = sessions;
  // A session of the agent on a coding Harness, where the data set has one.
  const coding = sessions.find(session =>
    data.agents.some(
      agent =>
        agent.seeded?.includes('codingHarness') &&
        agent.installation === installation &&
        agent.namespace === session.agent.namespace &&
        agent.name === session.agent.name,
    ),
  );
  const actorOf = (session: (typeof sessions)[number]) => ({
    atespace: session.agent.namespace,
    actor: `session-${session.id.toLowerCase()}`,
  });
  const https = { scheme: 'https', port: 443 };
  const refusals: Refusals[] = [
    {
      ...actorOf(first),
      ...https,
      pod: POD_A,
      host: 'registry.npmjs.org',
      counts: [
        [2 * DAY, 3],
        [HOUR, 7],
      ],
    },
    {
      // Restarted 30 hours ago: counts from zero again.
      ...actorOf(first),
      ...https,
      pod: POD_B,
      host: 'registry.npmjs.org',
      counts: [
        [4 * DAY, 6],
        [30 * HOUR, 1],
        [2 * HOUR, 2],
      ],
    },
    {
      ...actorOf(second),
      ...https,
      pod: POD_B,
      host: 'registry.npmjs.org',
      counts: [[5 * HOUR, 2]],
    },
    {
      atespace: first.agent.namespace,
      actor: `session-${FOREIGN_SESSION_ID}`,
      ...https,
      pod: POD_A,
      host: 'registry.npmjs.org',
      counts: [[3 * DAY, 4]],
    },
    {
      atespace: RESTRICTED_AGENT.namespace,
      actor: `session-${RESTRICTED_SESSION_ID}`,
      ...https,
      pod: POD_B,
      host: 'registry.npmjs.org',
      counts: [[8 * HOUR, 3]],
    },
    {
      ...actorOf(third),
      pod: POD_A,
      scheme: 'https',
      host: 'api.example.com',
      port: 8443,
      counts: [[26 * HOUR, 1]],
    },
    {
      ...actorOf(first),
      pod: POD_B,
      scheme: 'tcp',
      host: 'db.example.internal',
      port: 5432,
      counts: [[12 * DAY, 5]],
    },
    {
      ...actorOf(second),
      ...https,
      pod: POD_A,
      host: FOLDED,
      counts: [[3 * HOUR, 2]],
    },
    {
      atespace: second.agent.namespace,
      actor: FOLDED,
      ...https,
      pod: POD_A,
      host: 'pypi.org',
      counts: [[20 * HOUR, 3]],
    },
    {
      ...actorOf(third),
      pod: POD_B,
      scheme: 'http',
      host: 'mirror.example.org',
      port: 80,
      counts: [[6 * DAY, 1]],
    },
    // The same origin refused to the agent on a coding Harness: its remedy
    // is a toolchain or the platform team, not an edit.
    ...(coding
      ? [
          {
            ...actorOf(coding),
            ...https,
            pod: POD_A,
            host: 'registry.npmjs.org',
            counts: [[6 * HOUR, 3]] as const,
          },
        ]
      : []),
    {
      ...actorOf(third),
      ...https,
      pod: POD_A,
      host: 'downloads.example.net',
      counts: [[45 * DAY, 2]],
    },
  ];
  return refusals.map(refusal => ({
    labels: {
      __name__: AgentgatewayAtenetEgressRefusalsTotal.name,
      pod: refusal.pod,
      ate_atespace: refusal.atespace,
      ate_actor_name: refusal.actor,
      scheme: refusal.scheme,
      host: refusal.host,
      port: String(refusal.port),
    },
    // A counter steps: the evaluator draws a line between two points, so
    // each change has a point just before it at the value it had.
    points: refusal.counts.flatMap(([ago, value], index) => {
      const at = data.now - ago;
      const before =
        index === 0 ? [] : [[at - 1, refusal.counts[index - 1][1]] as const];
      const last = index === refusal.counts.length - 1;
      return [
        ...before,
        [at, value] as const,
        ...(last ? [[data.now, value] as const] : []),
      ];
    }),
  }));
}

/**
 * kagent's answer to which agent each session runs, everyone's included
 * (`SessionAllCreators`): granted to the guest on the first installation
 * with sessions, refused on the others, so the page shows both.
 */
export function egressSessionAgentsOf(
  data: FixtureDataSet,
  installation: string,
): {
  available: boolean;
  sessions: { id: string; agent: { namespace: string; name: string } }[];
} {
  const sessions = data.sessions.filter(
    session => session.installation === installation,
  );
  if (
    sessions.length === 0 ||
    data.sessions[0]?.installation !== installation
  ) {
    return { available: false, sessions: [] };
  }
  return {
    available: true,
    sessions: [
      ...sessions.map(session => ({
        id: session.id,
        agent: {
          namespace: session.agent.namespace,
          name: session.agent.name,
        },
      })),
      {
        id: FOREIGN_SESSION_ID,
        agent: {
          namespace: sessions[0].agent.namespace,
          name: sessions[0].agent.name,
        },
      },
      { id: RESTRICTED_SESSION_ID, agent: RESTRICTED_AGENT },
    ],
  };
}

const built = new WeakMap<
  FixtureDataSet,
  Map<string, FixtureCounterSeries[]>
>();

/** {@link egressRefusalSeriesOf}, built once per data set and installation. */
export function egressRefusalSeries(
  data: FixtureDataSet,
  installation: string,
): FixtureCounterSeries[] {
  let byInstallation = built.get(data);
  if (!byInstallation) {
    byInstallation = new Map();
    built.set(data, byInstallation);
  }
  let series = byInstallation.get(installation);
  if (!series) {
    series = egressRefusalSeriesOf(data, installation);
    byInstallation.set(installation, series);
  }
  return series;
}
