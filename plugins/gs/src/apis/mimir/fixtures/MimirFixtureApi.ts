import {
  FIXTURE_INSTALLATIONS,
  isFixtureInstallation,
} from '@giantswarm/backstage-plugin-gs-common';
import {
  clusterNodeSeries,
  egressRefusalSeries,
  fixtureDataSet,
  fixtureMimirQueryFailure,
  gatewayApiSeries,
  gatewaySeries,
  labelKey,
  namespaceSeries,
  withFixtureScenario,
  workloadSeries,
  type FixtureCounterSeries,
  type FixtureDataSet,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
import type {
  MimirApi,
  MimirMatrixSample,
  MimirQueryResponse,
  MimirRangeQueryResponse,
} from '@giantswarm/backstage-plugin-gs-react';
import { MimirQueryError } from '../MimirQueryError';
import {
  evaluatePromql,
  formatValue,
  parseDuration,
  parsePromql,
  UnsupportedQueryError,
  type PromqlNode,
} from './promql';

/**
 * Fails the queries the data set fails (`fixtureMimirQueryFailure` in
 * gs-common), with the 422 Mimir answers a query that timed out.
 */
function failIfFixtureFails(query: string) {
  const failure = fixtureMimirQueryFailure(query);
  if (failure) {
    throw new MimirQueryError(failure, { status: 422 });
  }
}

/** The most points a range query answers, as Mimir limits them. */
const MAX_POINTS = 11000;

/** How many parsed queries are kept; a page sends a few dozen. */
const PARSED_LIMIT = 500;

/**
 * Mimir in fixture mode (`gs.fixtures: true`): each fixture installation's
 * agent gateway series (`gatewaySeries` in gs-common) and the series of its
 * clusters' nodes and Karpenter pools (`clusterNodeSeries`), their Gateway
 * API and Envoy Gateway series (`gatewayApiSeries`), and kube-state-metrics'
 * series of the namespaces it has (`namespaceSeries`) and of its apps'
 * workloads (`workloadSeries`), and the egress
 * gateway's refusals of its Sessions (`egressRefusalSeries`), built from the data
 * set of the page's scenario, which the other fixture APIs read, so the usage pages count the agents,
 * people and model the rest of the portal shows. The queries are evaluated
 * (`promql.ts`), and need no token. A metric the data set has no series of
 * answers no series, as Mimir does; so does a query the evaluator does not
 * read, with a console warning naming what it could not read. A few
 * HTTPRoute reads fail, as a query that timed out (`fixtureMimirQueryFailure`).
 */
export class MimirFixtureApi implements MimirApi {
  private readonly parsed = new Map<string, PromqlNode>();

  /**
   * Each installation's series, built once per data set, so the evaluator's
   * index by metric name (`promql.ts`) is built once too.
   */
  private readonly series = new WeakMap<
    FixtureDataSet,
    Map<string, FixtureCounterSeries[]>
  >();

  constructor(
    private readonly data: () => FixtureDataSet = fixtureDataSet,
    /**
     * When an instant query is evaluated: the data set's time by default,
     * which its series end at, so a page reads the same figures however long
     * it stays open; a reload builds the data set, and the figures, anew.
     */
    private readonly now: () => number = () => data().now,
  ) {}

  async query(params: {
    installationName: string;
    query: string;
  }): Promise<MimirQueryResponse> {
    const series = this.seriesOf(params.installationName);
    failIfFixtureFails(params.query);
    const time = this.now() / 1000;
    const [samples = []] = this.run(params.query, series, [time]);
    return {
      status: 'success',
      data: {
        resultType: 'vector',
        result: samples.map(sample => ({
          metric: sample.labels,
          value: [time, formatValue(sample.value)],
        })),
      },
    };
  }

  async queryRange(params: {
    installationName: string;
    query: string;
    start: string;
    end: string;
    step: string;
  }): Promise<MimirRangeQueryResponse> {
    const series = this.seriesOf(params.installationName);
    failIfFixtureFails(params.query);
    const start = Number(params.start);
    const end = Number(params.end);
    const step = parseDuration(params.step);
    if (!(step > 0) || !(end >= start) || (end - start) / step > MAX_POINTS) {
      const message = `Fixture Mimir refuses the range: start ${params.start}, end ${params.end}, step ${params.step}`;
      // eslint-disable-next-line no-console
      console.error(message);
      const error = new MimirQueryError(message, { status: 400 });
      error.name = 'InputError';
      throw error;
    }
    const times: number[] = [];
    for (let time = start; time <= end; time += step) {
      times.push(time);
    }
    const result = new Map<string, MimirMatrixSample>();
    this.run(params.query, series, times).forEach((samples, index) => {
      for (const sample of samples) {
        const key = labelKey(sample.labels);
        const matrix = result.get(key) ?? { metric: sample.labels, values: [] };
        matrix.values.push([times[index], formatValue(sample.value)]);
        result.set(key, matrix);
      }
    });
    return {
      status: 'success',
      data: { resultType: 'matrix', result: [...result.values()] },
    };
  }

  /** The samples at each time; none at all for a query it cannot read. */
  private run(
    query: string,
    series: readonly FixtureCounterSeries[],
    times: readonly number[],
  ) {
    try {
      return evaluatePromql(this.parse(query), series, times);
    } catch (error) {
      if (!(error instanceof UnsupportedQueryError)) {
        throw error;
      }
      // eslint-disable-next-line no-console
      console.warn(
        `Fixture Mimir answers no series: it cannot evaluate ${error.message}. Query: ${query}`,
      );
      return times.map(() => []);
    }
  }

  private parse(query: string): PromqlNode {
    let node = this.parsed.get(query);
    if (!node) {
      node = parsePromql(query);
      if (this.parsed.size >= PARSED_LIMIT) {
        this.parsed.clear();
      }
      this.parsed.set(query, node);
    }
    return node;
  }

  private seriesOf(installation: string): FixtureCounterSeries[] {
    if (!isFixtureInstallation(installation)) {
      const message = `Fixture mode serves no installation ${installation}, only ${FIXTURE_INSTALLATIONS.join(', ')}.`;
      // eslint-disable-next-line no-console
      console.error(message);
      const error = new MimirQueryError(message, { status: 404 });
      error.name = 'NotFoundError';
      throw error;
    }
    const data = this.data();
    let byInstallation = this.series.get(data);
    if (!byInstallation) {
      byInstallation = new Map();
      this.series.set(data, byInstallation);
    }
    let series = byInstallation.get(installation);
    if (!series) {
      series = [
        ...gatewaySeries(data, installation),
        ...clusterNodeSeries(data, installation),
        ...gatewayApiSeries(data, installation),
        ...namespaceSeries(data, installation),
        ...egressRefusalSeries(data, installation),
        ...workloadSeries(data, installation),
      ];
      byInstallation.set(installation, series);
    }
    return series;
  }
}

/**
 * The fixture `MimirApi`, as the page's fixture scenario serves it: in
 * `error` each query fails as the gs backend answers when Mimir does not
 * (a 503).
 */
export function mimirFixtureApi(): MimirApi {
  return withFixtureScenario(
    'MimirApi',
    new MimirFixtureApi(),
    () =>
      new MimirQueryError(
        'Mimir could not answer the query: the error fixture scenario fails every call.',
        { status: 503 },
      ),
  );
}
