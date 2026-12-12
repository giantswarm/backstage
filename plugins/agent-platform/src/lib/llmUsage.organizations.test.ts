import type { MimirMetricSample } from '@giantswarm/backstage-plugin-gs-react';
import type { AgentRow } from '../components/AgentsDataProvider';
import { buildLlmUsage, reduceByOrganization } from './llmUsage';
import { organizationDirectory } from './organizations';

function sample(
  metric: Record<string, string>,
  value: string,
): MimirMetricSample {
  return { metric, value: [1757462400, value] };
}

const alpha = { agent_namespace: 'org-alpha', agent: 'planner' };
const alphaToo = { agent_namespace: 'org-alpha', agent: 'reviewer' };
const platform = { agent_namespace: 'kagent', agent: 'sre-agent' };
const elsewhere = { agent_namespace: 'team-x', agent: 'bot' };
const unknown = { agent_namespace: 'unknown', agent: 'unknown' };

// The organization agent-manager names the namespace as.
const organizations = organizationDirectory([
  { namespace: 'org-alpha', organization: 'alpha' },
]);
// The platform's namespace gazelle's `get_info` names.
const options = {
  unknownLabel: 'Unattributed',
  organizations,
  platformNamespace: 'kagent',
};

describe('reduceByOrganization', () => {
  // After the change-over the platform's namespace is `public-agents`, and
  // calls still labelled `kagent` are a namespace like any other.
  it.each([
    ['kagent', 'kagent', 'public-agents'],
    ['public-agents', 'public-agents', 'kagent'],
  ])(
    "reads the namespace get_info names (%s) as None, and %s's other as itself",
    (platformNamespace, platformRow, other) => {
      const rows = reduceByOrganization({
        ...options,
        platformNamespace,
        cost: [
          sample({ agent_namespace: platformRow, agent: 'a' }, '2'),
          sample({ agent_namespace: other, agent: 'b' }, '1'),
        ],
        tokens: [],
        calls: [],
      });
      expect(rows.map(row => [row.namespace, row.label, row.kind])).toEqual([
        [platformRow, 'None', 'platform'],
        [other, other, 'namespace'],
      ]);
    },
  );

  it('rolls every agent of a namespace into one row, named as the Agents list names it', () => {
    const rows = reduceByOrganization({
      ...options,
      cost: [
        sample({ ...alpha, gen_ai_token_type: 'input' }, '4'),
        sample({ ...alpha, gen_ai_token_type: 'output' }, '2'),
        sample({ ...alphaToo, gen_ai_token_type: 'input' }, '1'),
        sample({ ...platform, gen_ai_token_type: 'input' }, '2'),
        sample({ ...elsewhere, gen_ai_token_type: 'input' }, '1'),
      ],
      tokens: [
        sample(alpha, '700000'),
        sample(alphaToo, '100000'),
        sample(platform, '150000'),
        sample(elsewhere, '50000'),
      ],
      calls: [
        sample(alpha, '12'),
        sample(alphaToo, '3'),
        sample(platform, '5'),
        sample(elsewhere, '1'),
      ],
    });

    expect(rows).toEqual([
      expect.objectContaining({
        id: 'org-alpha',
        namespace: 'org-alpha',
        kind: 'organization',
        label: 'alpha',
        description: 'org-alpha',
        tokens: 800_000,
        calls: 15,
        costUsd: 7,
        sharePct: 70,
      }),
      expect.objectContaining({
        id: 'kagent',
        kind: 'platform',
        label: 'None',
        description: undefined,
        costUsd: 2,
        sharePct: 20,
      }),
      expect.objectContaining({
        id: 'team-x',
        kind: 'namespace',
        label: 'team-x',
        description: undefined,
        costUsd: 1,
        sharePct: 10,
      }),
    ]);
  });

  it('names a Giant Swarm organization by its name, and puts the namespace under a name two rows share', () => {
    const marian = { agent_namespace: 'org-marian', agent: 'a' };
    const teamOrg = { agent_namespace: 'org-team-x', agent: 'b' };
    const rows = reduceByOrganization({
      ...options,
      cost: [],
      tokens: [
        sample(marian, '30'),
        sample(teamOrg, '20'),
        sample(elsewhere, '10'),
      ],
      calls: [],
    });

    expect(
      rows.map(row => [row.namespace, row.kind, row.label, row.description]),
    ).toEqual([
      ['org-marian', 'namespace', 'marian', undefined],
      ['org-team-x', 'namespace', 'team-x', 'org-team-x'],
      ['team-x', 'namespace', 'team-x', 'team-x'],
    ]);
  });

  it('pools traffic in no namespace under one unattributed row, and charges a call with no known agent to its namespace', () => {
    const rows = reduceByOrganization({
      ...options,
      cost: [
        sample(unknown, '0.5'),
        // The agent is unknown though the namespace was read: the namespace
        // is the cost centre, so the call counts for the platform here (the
        // by-agent table marks it unattributed).
        sample({ agent_namespace: 'kagent', agent: 'unknown' }, '0.25'),
        sample({ agent: 'orphan' }, '0.25'),
        sample(platform, '1'),
      ],
      tokens: [sample(unknown, '1000'), sample(platform, '2000')],
      calls: [sample(unknown, '2'), sample(platform, '4')],
    });

    expect(rows.map(row => [row.label, row.kind, row.costUsd])).toEqual([
      ['None', 'platform', 1.25],
      ['Unattributed', 'unattributed', 0.75],
    ]);
    const unattributed = rows.find(row => row.kind === 'unattributed')!;
    expect(unattributed.id).toBe('unattributed');
    expect(unattributed.namespace).toBe('');
    expect(unattributed.tokens).toBe(1000);
    expect(unattributed.calls).toBe(2);
  });

  it('ranks by spend, then tokens, then label', () => {
    const rows = reduceByOrganization({
      ...options,
      cost: [sample(platform, '1'), sample(alpha, '1')],
      tokens: [
        sample(platform, '10'),
        sample(alpha, '20'),
        sample(elsewhere, '5'),
      ],
      calls: [],
    });

    expect(rows.map(row => row.label)).toEqual(['alpha', 'None', 'team-x']);
  });

  it('gives no spend and no share to a namespace nothing was priced in', () => {
    const rows = reduceByOrganization({
      ...options,
      cost: [],
      tokens: [sample(alpha, '1000')],
      calls: [sample(alpha, '1')],
    });

    expect(rows).toHaveLength(1);
    expect(rows[0].costUsd).toBeUndefined();
    expect(rows[0].sharePct).toBeUndefined();
    expect(rows[0].tokens).toBe(1000);
  });

  it('skips a sample Prometheus answered as NaN', () => {
    const rows = reduceByOrganization({
      ...options,
      cost: [sample(alpha, 'NaN'), sample(alpha, '2')],
      tokens: [],
      calls: [],
    });

    expect(rows[0].costUsd).toBe(2);
  });

  it('is empty without data', () => {
    expect(
      reduceByOrganization({ ...options, cost: [], tokens: [], calls: [] }),
    ).toEqual([]);
  });
});

describe('buildLlmUsage', () => {
  it('carries the roll-up by organization beside the by-agent rows, from the same vectors', () => {
    const agents = [
      {
        id: 'gazelle/org-alpha/planner',
        installation: 'gazelle',
        namespace: 'org-alpha',
        name: 'Planner',
        technicalName: 'planner',
        description: '',
      } as AgentRow,
    ];
    const usage = buildLlmUsage({
      agents,
      organizations,
      platformNamespace: 'kagent',
      installation: 'gazelle',
      hrefFor: () => undefined,
      unknownAgentLabel: 'Unattributed',
      unknownModelLabel: 'Unknown model',
      cost: [
        sample({ ...alpha, gen_ai_token_type: 'input' }, '3'),
        sample({ ...platform, gen_ai_token_type: 'input' }, '1'),
      ],
      tokens: [sample(alpha, '3000'), sample(platform, '1000')],
      calls: [sample(alpha, '3'), sample(platform, '1')],
      requestsByStatus: [],
      p50: [],
      p95: [],
      outputTokensPerSecond: [],
      unpricedLookups: [],
      costPerDay: [],
      tokensPerDay: [],
      days: ['2026-10-29', '2026-10-30'],
      today: '2026-10-30',
      costToday: [],
      tokensToday: [],
    });

    expect(usage.byOrganization.map(row => [row.label, row.costUsd])).toEqual([
      ['alpha', 3],
      ['None', 1],
    ]);
    // The same money, counted two ways.
    const byOrganization = usage.byOrganization.reduce(
      (sum, row) => sum + (row.costUsd ?? 0),
      0,
    );
    const byAgent = usage.byAgent.reduce(
      (sum, row) => sum + (row.costUsd ?? 0),
      0,
    );
    expect(byOrganization).toBe(byAgent);
    expect(byOrganization).toBe(usage.totals.costUsd);
  });
});
