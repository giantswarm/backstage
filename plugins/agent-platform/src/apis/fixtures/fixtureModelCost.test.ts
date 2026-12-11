// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- Mimir is the gs plugin's.
import { MimirFixtureApi } from '@giantswarm/backstage-plugin-gs/fixtures';
import {
  createFixtureDataSet,
  FIXTURE_AGENT_MODEL,
  FIXTURE_PERSON_EMAIL,
  fixturePublicAgentsOf,
  REMOVED_ORGANIZATION_NAMESPACE,
  SUBSCRIPTION_MODEL_CONFIG,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
import { encodeKagentAgentId } from '@giantswarm/backstage-plugin-agent-platform-common';
import {
  byPersonQueriesFor,
  dailyRangeWindow,
  llmUsageQueriesFor,
  llmUsageRangeQueriesFor,
  namespacesPresentQuery,
  organizationsSeenQueryFor,
  todayPartialQueries,
  todayPartialRange,
  tokenRateQueries,
} from '../../lib/llmUsageQueries';
import { publicNamespacesOf, usageLinesOf } from '../../lib/usageOrganization';
import { agentManagerFixtureState } from './agentManagerFixtureState';
import { FIXTURE_USER } from './fixtureIdentity';
import { fixtureModelCost } from './fixtureModelCost';

const NOW = Date.now();
const data = createFixtureDataSet({ now: NOW });
const mimir = new MimirFixtureApi(
  () => data,
  () => NOW,
);
const token = { oidcToken: undefined };
const costOf = (installation: string) =>
  fixtureModelCost({ data, mimir, installation, days: 30, now: NOW });

function query(installationName: string, promql: string) {
  return mimir.query({ installationName, query: promql, ...token });
}

function total(result: { value: [number, string] }[]): number {
  return result.reduce((sum, sample) => sum + Number(sample.value[1]), 0);
}

describe('the gateway metrics in fixture mode', () => {
  it('answers every query of the usage pages', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const now = NOW;
    const instant = [
      ...Object.values(llmUsageQueriesFor({ days: 30 })),
      ...Object.values(llmUsageQueriesFor({ days: 7, org: 'meadow-lupin' })),
      ...Object.values(
        llmUsageQueriesFor({
          month: new Date(now).toISOString().slice(0, 7),
          now,
        }),
      ),
      ...Object.values(byPersonQueriesFor({ days: 30 })),
      ...Object.values(tokenRateQueries()),
      ...Object.values(todayPartialQueries(todayPartialRange(now))),
      organizationsSeenQueryFor({ days: 30 }),
      namespacesPresentQuery(),
    ].filter((q): q is string => q !== undefined);
    for (const promql of instant) {
      await expect(query('meadow', promql)).resolves.toMatchObject({
        status: 'success',
      });
    }
    const range = dailyRangeWindow(now, 30);
    for (const promql of Object.values(llmUsageRangeQueriesFor({}))) {
      const answer = await mimir.queryRange({
        installationName: 'meadow',
        query: promql,
        ...range,
        ...token,
      });
      expect(answer.data.result.length).toBeGreaterThan(0);
      expect(answer.data.result[0].values).toHaveLength(29);
    }
    // Every query evaluated, none answered empty for want of support.
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("names a removed organization's namespace in the window's usage, and not among the cluster's namespaces", async () => {
    const seenIn = async (promql: string, label: string) =>
      (await query('meadow', promql)).data.result.map(s => s.metric[label]);

    const seen = await seenIn(
      organizationsSeenQueryFor({ days: 30 }),
      'agent_namespace',
    );
    const present = await seenIn(namespacesPresentQuery(), 'namespace');

    expect(seen).toContain(REMOVED_ORGANIZATION_NAMESPACE);
    expect(present).not.toContain(REMOVED_ORGANIZATION_NAMESPACE);
    // Every other namespace with usage is one the cluster has.
    expect(
      seen.filter(
        namespace =>
          namespace !== REMOVED_ORGANIZATION_NAMESPACE &&
          !present.includes(namespace),
      ),
    ).toEqual([]);
  });

  it('prices the agents with sessions, on their default model, but not on a subscription', async () => {
    const { cost } = llmUsageQueriesFor({ days: 30 });
    const answer = await query('fennel', cost);
    const agents = new Set(
      answer.data.result.map(
        s => `${s.metric.agent_namespace}/${s.metric.agent}`,
      ),
    );
    const onSubscription = new Set(
      data.agents
        .filter(
          a =>
            a.installation === 'fennel' &&
            a.modelConfig === SUBSCRIPTION_MODEL_CONFIG,
        )
        .map(a => `${a.namespace}/${a.name}`),
    );
    expect(onSubscription.size).toBeGreaterThan(0);
    const withSessions = new Set(
      data.sessions
        .filter(s => s.installation === 'fennel')
        .map(s => `${s.agent.namespace}/${s.agent.name}`),
    );
    for (const agent of withSessions) {
      expect(agents.has(agent)).toBe(!onSubscription.has(agent));
    }
    expect(
      new Set(answer.data.result.map(s => s.metric.gen_ai_response_model)),
    ).toEqual(new Set([FIXTURE_AGENT_MODEL]));
    expect(total(answer.data.result)).toBeGreaterThan(0);

    // Each agent runs on its organization's default model, which agent-manager
    // lists.
    const state = agentManagerFixtureState();
    for (const agent of agents) {
      const [namespace] = agent.split('/');
      const models = state.listModelConfigs('fennel', namespace);
      expect(models.find(m => m.default)?.model).toBe(FIXTURE_AGENT_MODEL);
    }
  });

  it("charges an organization's public line to it, as its list_organizations names the public namespace", async () => {
    // The organization the person is an admin of on meadow shares an agent
    // in its public namespace, which others run.
    const [own] = fixturePublicAgentsOf(data.organizations, 'meadow');
    const listing = agentManagerFixtureState().listOrganizations('meadow');
    const organization = listing.organizations.find(
      listed => listed.name === own.organization,
    )!;
    const lines = usageLinesOf(
      organization.namespace,
      publicNamespacesOf(listing),
    );
    expect(lines).toEqual({
      private: organization.namespace,
      public: own.namespace,
    });

    const spend = async (org: string | string[]) =>
      total(
        (await query('meadow', llmUsageQueriesFor({ days: 30, org }).cost)).data
          .result,
      );
    const publicLine = await spend(lines!.public);
    expect(publicLine).toBeGreaterThan(0);
    // The page's query over both lines is the sum of the two.
    expect(await spend([lines!.private, lines!.public])).toBeCloseTo(
      (await spend(lines!.private)) + publicLine,
      9,
    );
  });

  it('gives the person the cost Usage · Cost shows them', async () => {
    expect(FIXTURE_USER.email).toBe(FIXTURE_PERSON_EMAIL);
    const cost = await costOf('fennel');
    expect(cost).toMatchObject({ status: 'actual', partial: false });
    if (cost.status !== 'actual') {
      return;
    }
    const byPerson = await query(
      'fennel',
      byPersonQueriesFor({ days: 30 }).cost,
    );
    const person = byPerson.data.result.find(
      s => s.metric.user === FIXTURE_PERSON_EMAIL,
    );
    expect(Number(person?.value[1])).toBeCloseTo(cost.totalUsd, 6);

    const agentIds = new Set(
      data.sessions
        .filter(s => s.installation === 'fennel')
        .map(s => encodeKagentAgentId(s.agent.namespace, s.agent.name)),
    );
    expect(cost.byAgent.every(entry => agentIds.has(entry.agentId))).toBe(true);
  });

  it('says where some calls name no one, and where kagent cannot answer', async () => {
    expect(await costOf('meadow')).toMatchObject({
      status: 'actual',
      partial: true,
    });
    expect(await costOf('tarragon')).toEqual({
      status: 'unavailable',
      windowDays: 30,
      reason: 'identity-unreadable',
    });
  });
});
