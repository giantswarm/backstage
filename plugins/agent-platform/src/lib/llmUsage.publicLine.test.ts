import type { MimirMetricSample } from '@giantswarm/backstage-plugin-gs';
import { buildLlmUsage, reduceByOrganization } from './llmUsage';
import {
  organizationDirectory,
  type ListedOrganization,
  type OrganizationListing,
} from './organizations';
import { publicNamespacesOf } from './usageOrganization';

function sample(
  metric: Record<string, string>,
  value: string,
): MimirMetricSample {
  return { metric, value: [1757462400, value] };
}

const permissions = { manage: false, member: true };

function listed(organization: Partial<ListedOrganization>): ListedOrganization {
  return { name: 'acme', permissions, ...organization };
}

// The person's organizations as gazelle's `list_organizations` answers them:
// acme with its public namespace, beta without one (an agent-manager or an
// operator older than public namespaces).
const listing: OrganizationListing = {
  organizations: [
    listed({
      name: 'acme',
      namespace: 'agents-acme',
      publicNamespace: 'public-agents-acme',
    }),
    listed({ name: 'beta', namespace: 'agents-beta' }),
  ],
};
const organizations = organizationDirectory([
  { namespace: 'agents-acme', organization: 'acme' },
  { namespace: 'agents-beta', organization: 'beta' },
]);

const acmePrivate = { agent_namespace: 'agents-acme', agent: 'planner' };
const acmePublic = { agent_namespace: 'public-agents-acme', agent: 'triage' };
const beta = { agent_namespace: 'agents-beta', agent: 'helper' };
// Named like beta's public namespace, which no listing names.
const betaLookalike = { agent_namespace: 'public-agents-beta', agent: 'bot' };

describe("an organization's public line, across every organization", () => {
  it('charges the public namespace list_organizations names to its organization, whose row is the sum of both lines', () => {
    const rows = reduceByOrganization({
      unknownLabel: 'Unattributed',
      organizations,
      publicNamespaces: publicNamespacesOf(listing),
      cost: [
        sample(acmePrivate, '3'),
        sample(acmePublic, '2'),
        sample(beta, '4'),
        sample(betaLookalike, '1'),
      ],
      tokens: [
        sample(acmePrivate, '300'),
        sample(acmePublic, '200'),
        sample(beta, '400'),
        sample(betaLookalike, '100'),
      ],
      calls: [
        sample(acmePrivate, '3'),
        sample(acmePublic, '2'),
        sample(beta, '4'),
        sample(betaLookalike, '1'),
      ],
    });

    expect(
      rows.map(row => [
        row.namespace,
        row.label,
        row.description,
        row.publicNamespace,
        row.costUsd,
        row.tokens,
        row.calls,
        row.sharePct,
      ]),
    ).toEqual([
      [
        'agents-acme',
        'acme',
        'agents-acme and its public namespace',
        'public-agents-acme',
        5,
        500,
        5,
        50,
      ],
      ['agents-beta', 'beta', 'agents-beta', undefined, 4, 400, 4, 40],
      // Not guessed from its name: a namespace of its own, as before.
      [
        'public-agents-beta',
        'public-agents-beta',
        undefined,
        undefined,
        1,
        100,
        1,
        10,
      ],
    ]);
  });

  it('keeps an organization row that only its public line spent on', () => {
    const rows = reduceByOrganization({
      unknownLabel: 'Unattributed',
      organizations,
      publicNamespaces: publicNamespacesOf(listing),
      cost: [sample(acmePublic, '2')],
      tokens: [],
      calls: [],
    });

    expect(rows.map(row => [row.namespace, row.label, row.costUsd])).toEqual([
      ['agents-acme', 'acme', 2],
    ]);
  });
});

describe("an organization's two lines, narrowed to it", () => {
  /** The organization's narrowed vectors, which cover both its namespaces. */
  function narrowed(month: boolean) {
    return buildLlmUsage({
      agents: [],
      organizations,
      publicNamespaces: publicNamespacesOf(listing),
      lines: { private: 'agents-acme', public: 'public-agents-acme' },
      installation: 'gazelle',
      hrefFor: () => undefined,
      unknownAgentLabel: 'Unattributed',
      unknownModelLabel: 'Unknown model',
      cost: [
        sample({ ...acmePrivate, gen_ai_token_type: 'input' }, '2'),
        sample({ ...acmePrivate, gen_ai_token_type: 'output' }, '1'),
        sample({ ...acmePublic, gen_ai_token_type: 'input' }, '1'),
      ],
      tokens: [sample(acmePrivate, '3000'), sample(acmePublic, '1000')],
      calls: [sample(acmePrivate, '6'), sample(acmePublic, '2')],
      ...(month && {
        // Grouped by namespace and person, as the by-person queries are over
        // two namespaces.
        costByPerson: [
          sample({ agent_namespace: 'agents-acme', user: 'ana@x.io' }, '2'),
          sample({ agent_namespace: 'agents-acme', user: 'unknown' }, '1'),
          sample(
            { agent_namespace: 'public-agents-acme', user: 'ana@x.io' },
            '0.25',
          ),
          sample(
            { agent_namespace: 'public-agents-acme', user: 'bo@y.io' },
            '0.75',
          ),
        ],
        tokensByPerson: [
          sample(
            {
              agent_namespace: 'agents-acme',
              user: 'ana@x.io',
              gen_ai_token_type: 'input',
            },
            '2000',
          ),
          sample(
            {
              agent_namespace: 'public-agents-acme',
              user: 'bo@y.io',
              gen_ai_token_type: 'input',
            },
            '750',
          ),
        ],
      }),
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
  }

  it('splits the organization total into the private and the public line', () => {
    const usage = narrowed(false);

    expect(
      usage.lines?.map(line => [
        line.kind,
        line.namespace,
        line.costUsd,
        line.tokens,
        line.calls,
        line.sharePct,
      ]),
    ).toEqual([
      ['private', 'agents-acme', 3, 3000, 6, 75],
      ['public', 'public-agents-acme', 1, 1000, 2, 25],
    ]);
    // The organization's total stays the sum of both lines.
    expect(usage.totals.costUsd).toBe(4);
    expect(usage.totals.calls).toBe(8);
    expect(usage.lines?.[0].byPerson).toBeUndefined();
  });

  it('breaks each line down by person in a month', () => {
    const usage = narrowed(true);

    expect(
      usage.lines?.map(line => [
        line.kind,
        line.byPerson?.map(row => [row.label, row.costUsd, row.tokens]),
      ]),
    ).toEqual([
      [
        'private',
        [
          ['ana@x.io', 2, 2000],
          ['No person recorded', 1, 0],
        ],
      ],
      [
        'public',
        [
          ['bo@y.io', 0.75, 750],
          ['ana@x.io', 0.25, 0],
        ],
      ],
    ]);
    // The organization's persons, both lines together.
    expect(usage.byPerson?.map(row => [row.label, row.costUsd])).toEqual([
      ['ana@x.io', 2.25],
      ['No person recorded', 1],
      ['bo@y.io', 0.75],
    ]);
  });

  it('shows both lines when one has no calls in the window', () => {
    const usage = buildLlmUsage({
      agents: [],
      lines: { private: 'agents-acme', public: 'public-agents-acme' },
      installation: 'gazelle',
      hrefFor: () => undefined,
      unknownAgentLabel: 'Unattributed',
      unknownModelLabel: 'Unknown model',
      cost: [sample({ ...acmePrivate, gen_ai_token_type: 'input' }, '2')],
      tokens: [sample(acmePrivate, '3000')],
      calls: [sample(acmePrivate, '6')],
      requestsByStatus: [],
      p50: [],
      p95: [],
      outputTokensPerSecond: [],
      unpricedLookups: [],
      costPerDay: [],
      tokensPerDay: [],
      days: ['2026-10-30'],
      today: '2026-10-30',
      costToday: [],
      tokensToday: [],
    });

    expect(
      usage.lines?.map(line => [line.kind, line.costUsd, line.calls]),
    ).toEqual([
      ['private', 2, 6],
      ['public', undefined, 0],
    ]);
  });
});
