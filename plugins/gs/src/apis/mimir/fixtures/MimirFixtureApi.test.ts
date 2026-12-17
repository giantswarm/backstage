import {
  createFixtureDataSet,
  setFixtureScenarioForTests,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
import { MimirFixtureApi, mimirFixtureApi } from './MimirFixtureApi';

const NOW = Date.UTC(2026, 10, 16, 12);
const data = createFixtureDataSet({ now: NOW });
const mimir = new MimirFixtureApi(
  () => data,
  () => NOW,
);
const COST = 'agentgateway_gen_ai_client_cost_usd_total';
const SPEND_30D = 3.814208;

function query(promql: string, installationName = 'fennel') {
  return mimir.query({ installationName, query: promql });
}

describe('MimirFixtureApi', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it('answers the gateway series of a data set built at a fixed time', async () => {
    const answer = await query(`sum(increase(${COST}[30d]))`);
    // The same seed and time give the same figure: fennel's spend over the
    // 30 days before 2026-11-16 12:00 UTC.
    expect(Number(answer.data.result[0].value[1])).toBeCloseTo(SPEND_30D, 6);
    expect(answer.data.result[0].value[0]).toBe(NOW / 1000);
  });

  it('evaluates at the data set’s time, so the figures hold while a page stays open', async () => {
    jest.useFakeTimers({ now: NOW + 3 * 60 * 60 * 1000 });
    try {
      const open = new MimirFixtureApi(() => data);
      const answer = await open.query({
        installationName: 'fennel',
        query: `sum(increase(${COST}[30d]))`,
      });
      expect(Number(answer.data.result[0].value[1])).toBeCloseTo(SPEND_30D, 6);
    } finally {
      jest.useRealTimers();
    }
  });

  it('answers the egress refusals per pod, as Blocked outgoing connections reads them', async () => {
    const end = NOW / 1000;
    const by = 'pod, ate_atespace, ate_actor_name, scheme, host, port';
    const metric = 'agentgateway_atenet_egress_refusals_total';
    const answer = await mimir.queryRange({
      installationName: 'fennel',
      query: `sum by (${by}) (last_over_time(${metric}[1260s]))`,
      start: String(end - 7 * 86400),
      end: String(end),
      step: '1260',
    });
    const npm = answer.data.result.filter(
      series => series.metric.host === 'registry.npmjs.org',
    );
    // Two Sessions on two pods, and two of other people's.
    expect(npm.length).toBe(5);
    expect(new Set(npm.map(series => series.metric.pod)).size).toBe(2);

    // The count at the window's start, from the day before it.
    const from = end - 7 * 86400;
    const baseline = await mimir.query({
      installationName: 'fennel',
      query: `sum by (${by}) (last_over_time(${metric}[1d] @ ${from}))`,
    });
    const before = baseline.data.result.filter(
      series => series.metric.host === 'downloads.example.net',
    );
    expect(before.map(series => series.value[1])).toEqual(['2']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('answers no series, without a warning, for a metric it has none of', async () => {
    const answer = await query(
      'max by (namespace, deployment) (kube_deployment_spec_replicas{namespace="fennel"})',
    );
    expect(answer.data.result).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("answers a node pool's nodes as the node table queries them", async () => {
    const cluster = data.clusters.find(
      c => c.installation === 'fennel' && c.pools.length > 0,
    )!;
    const pool = cluster.pools[0];
    const answer = await query(
      `max by (node, cluster_id, resource) (kube_node_status_allocatable{cluster_id="${cluster.name}", resource=~"cpu|memory|pods"}) * on(node, cluster_id) group_left(nodepool, label_node_kubernetes_io_instance_type, zone) max by (node, cluster_id, nodepool, label_node_kubernetes_io_instance_type, zone) (kube_node_labels{cluster_id="${cluster.name}", nodepool="${pool.name}"})`,
    );
    const nodes = new Set(answer.data.result.map(r => r.metric.node));
    expect(nodes).toEqual(new Set(pool.nodes.map(n => n.name)));
    expect(answer.data.result).toHaveLength(pool.nodes.length * 3);
    expect(warn).not.toHaveBeenCalled();
  });

  it('answers no series and warns for a query it cannot evaluate', async () => {
    const answer = await query(`topk(3, ${COST})`);
    expect(answer).toEqual({
      status: 'success',
      data: { resultType: 'vector', result: [] },
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Fixture Mimir answers no series'),
    );
  });

  it('answers one point per step of a range', async () => {
    const day = 86400;
    const end = Math.floor(NOW / 1000 / day) * day;
    const answer = await mimir.queryRange({
      installationName: 'fennel',
      query: `sum by (gen_ai_response_model) (increase(${COST}[1d]))`,
      start: String(end - 6 * day),
      end: String(end),
      step: String(day),
    });
    expect(answer.data.result).toHaveLength(1);
    expect(answer.data.result[0].values).toHaveLength(7);
  });

  it('fails for an installation fixture mode does not serve', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(query('up', 'elsewhere')).rejects.toMatchObject({
      name: 'NotFoundError',
    });
    error.mockRestore();
  });
});

describe('the fixture Mimir in each scenario', () => {
  afterEach(() => setFixtureScenarioForTests(undefined));
  const spend = async () =>
    (
      await mimirFixtureApi().query({
        installationName: 'fennel',
        query: `sum(increase(${COST}[30d]))`,
        oidcToken: undefined,
      })
    ).data.result;

  it('answers the spend of the scenario’s data set', async () => {
    setFixtureScenarioForTests('empty');
    expect(await spend()).toEqual([]);
    setFixtureScenarioForTests('many');
    const started = Date.now();
    const [many] = await spend();
    expect(Number(many.value[1])).toBeGreaterThan(0);
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('never answers in loading, and fails as the backend does in error', async () => {
    setFixtureScenarioForTests('loading');
    const settled = jest.fn();
    spend().then(settled, settled);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(settled).not.toHaveBeenCalled();

    setFixtureScenarioForTests('error');
    await expect(spend()).rejects.toMatchObject({ status: 503 });
  });
});
