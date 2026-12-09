import {
  MusterInstallationConfig,
  MusterMcpClient,
} from '@giantswarm/backstage-plugin-gs-node';
import { parsePromToolText, PromSeries } from './promText';

/**
 * MCP usage statistics derived from muster's own Prometheus metrics
 * (`muster_downstream_tool_calls_total` /
 * `muster_downstream_tool_call_duration_seconds`), queried through the
 * prometheus MCP server federated behind the same muster installation —
 * no separate Prometheus access path needed.
 */

export interface McpUsageBucket {
  /** Bucket start, ISO timestamp. */
  start: string;
  ok: number;
  error: number;
  error_result: number;
}

export interface McpUsageToolRow {
  tool: string;
  calls: number;
  errors: number;
  /**
   * Set only where the read is narrowed to this one tool, as the totals'.
   * Every tool's comes from {@link getMcpToolLatency}.
   */
  p95_seconds: number | null;
}

export interface McpUsageServerRow {
  server: string;
  calls: number;
  errors: number;
  /**
   * Only where the usage is read for several servers (a family's instances)
   * or one (its totals); null for the installation-wide read.
   */
  p95_seconds: number | null;
}

export interface McpUsageResponse {
  available: boolean;
  /** Human-readable reason when `available` is false. */
  reason?: string;
  /** Which prometheus MCP server/tool pair answered the queries. */
  source?: { server: string; tool: string };
  range_hours: number;
  step_hours: number;
  buckets: McpUsageBucket[];
  /**
   * The start of the first bucket the chart fills from a sample, ISO
   * timestamp — where muster's records start inside the window. Absent when
   * none does, or when muster recorded calls in the
   * {@link DATA_START_LOOKBACK_SECONDS} before the window: the window's first
   * days were then quiet, not unrecorded, and when that week could not be
   * read. A bucket seeded with zeros has no sample; a series that existed
   * and counted nothing does.
   */
  data_start?: string;
  totals: {
    calls: number;
    errors: number;
    error_ratio: number | null;
    p95_seconds: number | null;
    distinct_tools: number;
  };
  /**
   * The busiest {@link TOP_TOOLS_LIMIT} tools, or every tool called in the
   * window when the usage is read for some connectors only.
   */
  top_tools: McpUsageToolRow[];
  servers: McpUsageServerRow[];
}

/**
 * A usage answer, and whether every rollup in it was read: `complete` is
 * false when a secondary rollup degraded to empty because its query failed,
 * which a later read may fill, so the answer is not one to reuse.
 */
export interface McpUsageRead {
  usage: McpUsageResponse;
  complete: boolean;
}

export interface McpToolLatencyResponse {
  available: boolean;
  /** Human-readable reason when `available` is false. */
  reason?: string;
  range_hours: number;
  /** p95 per tool called in the window, by the name muster exposes it as. */
  tools: Array<{ tool: string; p95_seconds: number | null }>;
}

/**
 * mcp-prometheus servers declare the `prometheus` tool family, so muster
 * exposes their tools under the family name with a `management_cluster`
 * routing parameter — the same names whether one or twenty-four prometheus
 * servers are registered. The plain `x_<server>_` prefix is the fallback for
 * a server that does not declare the family.
 */
const FAMILY_PREFIX = 'x_prometheus_';
const QUERY_TOOL = 'execute_query';
const RANGE_TOOL = 'execute_range_query';

const METRIC_CALLS = 'muster_downstream_tool_calls_total';
const METRIC_DURATION = 'muster_downstream_tool_call_duration_seconds_bucket';

/**
 * The same metrics as muster's chart records them (rule group `muster-usage`):
 * each sample is the increase over the 5 minutes before it, summed without
 * the scrape labels. Every muster pod adds its own raw series, so 30 days of
 * the raw histogram is hundreds of times the series that are live; the
 * recorded ones stay at the live count.
 */
const RECORDED_CALLS = 'muster:downstream_tool_calls:increase5m';
const RECORDED_DURATION =
  'muster:downstream_tool_call_duration_seconds_bucket:increase5m';

/** How long where an installation's recorded series start is remembered. */
const RECORDED_START_TTL_MS = 60 * 60_000;

/**
 * One usage aggregate: the increase of a dispatch metric per step, narrowed by
 * `selector` and summed by `by`. Read from the recorded series where they
 * exist and from the raw ones before, see {@link usageQueryText}.
 */
export interface UsageSum {
  by: string;
  metric: 'calls' | 'duration';
  selector: string;
}

export function usageSum(
  by: string,
  metric: UsageSum['metric'],
  selector = '',
): UsageSum {
  return { by, metric, selector };
}

/**
 * The PromQL of one aggregate per step: `increase()` of the raw counter, or,
 * `recorded`, the sum of the recorded 5-minute increases in the step.
 */
export function usageQueryText(
  sum: UsageSum,
  step: string,
  recorded: boolean,
): string {
  if (recorded) {
    const metric = sum.metric === 'calls' ? RECORDED_CALLS : RECORDED_DURATION;
    return `sum by (${sum.by}) (sum_over_time(${metric}${sum.selector}[${step}]))`;
  }
  const metric = sum.metric === 'calls' ? METRIC_CALLS : METRIC_DURATION;
  return `sum by (${sum.by}) (increase(${metric}${sum.selector}[${step}]))`;
}

/**
 * Per installation, Prometheus server and step: the end of the first step
 * with recorded series (`undefined`: none), and when that was read.
 */
const recordedStarts = new Map<
  string,
  { readAt: number; start: number | undefined }
>();

/** Forget every remembered start of the recorded series (tests). */
export function forgetRecordedStarts(): void {
  recordedStarts.clear();
}

/** The series of `a` and `b` joined: the samples of equal label sets merged. */
function joinSeries(a: PromSeries[], b: PromSeries[]): PromSeries[] {
  const key = (series: PromSeries) =>
    JSON.stringify(Object.entries(series.labels).sort());
  const joined = new Map<string, PromSeries>();
  for (const series of [...a, ...b]) {
    const known = joined.get(key(series));
    if (known) {
      known.points = [...known.points, ...series.points].sort(
        (left, right) => left.ts - right.ts,
      );
    } else {
      joined.set(key(series), { ...series, points: [...series.points] });
    }
  }
  return [...joined.values()];
}

/** How many tools the top-tools table carries. */
const TOP_TOOLS_LIMIT = 15;

interface ServerListPayload {
  mcpServers?: Array<{ name?: string; state?: string }> | null;
}

/**
 * Pick the prometheus MCP server that fronts this installation's own
 * metrics. An explicit `prometheusServer` config wins; otherwise prefer the
 * `<installation>-mcp-prometheus` naming convention, then any unambiguous
 * prometheus-ish server.
 */
export function pickPrometheusServer(
  servers: Array<{ name?: string; state?: string }>,
  installation: MusterInstallationConfig,
): string | undefined {
  if (installation.prometheusServer) {
    return installation.prometheusServer;
  }
  const names = servers
    .map(server => server.name)
    .filter((name): name is string => Boolean(name));

  const conventional = names.find(
    name => name === `${installation.name}-mcp-prometheus`,
  );
  if (conventional) {
    return conventional;
  }

  const prometheusLike = names.filter(name => /prometheus/i.test(name));
  if (prometheusLike.length === 1) {
    return prometheusLike[0];
  }
  // Several candidates (a hub muster federating many MCs): the one prefixed
  // with the installation name is the local instance.
  return prometheusLike.find(name => name.startsWith(installation.name));
}

const HOUR_SECONDS = 3600;
const DAY_SECONDS = 24 * HOUR_SECONDS;

/**
 * How far before the window a separate outcome query reads, to tell a window
 * muster's records do not reach from one whose first days had no calls.
 *
 * A series exists only from its label set's first call since muster started,
 * so a restart followed by a quiet spell leaves none. A week matches the
 * gateway views' lookback (`DATA_START_LOOKBACK` in the agent-platform
 * plugin), so the Usage tabs mean the same thing by "recorded only since".
 */
export const DATA_START_LOOKBACK_SECONDS = 7 * DAY_SECONDS;

const OUTCOMES = ['ok', 'error', 'error_result'] as const;
type Outcome = (typeof OUTCOMES)[number];

function isOutcome(value: string | undefined): value is Outcome {
  return OUTCOMES.some(outcome => outcome === value);
}

/**
 * The window the last `hours` cover, aligned to whole steps so bucket edges
 * are stable across reloads. Hourly up to two days, daily beyond. A daily
 * window ends at the next UTC midnight, today included.
 */
export function usageWindow(
  hours: number,
  nowSeconds: number,
): { startSeconds: number; endSeconds: number; stepSeconds: number } {
  if (hours > 48) {
    const endSeconds =
      Math.floor(nowSeconds / DAY_SECONDS) * DAY_SECONDS + DAY_SECONDS;
    return {
      startSeconds: endSeconds - hours * HOUR_SECONDS,
      endSeconds,
      stepSeconds: DAY_SECONDS,
    };
  }
  const endSeconds = Math.ceil(nowSeconds / HOUR_SECONDS) * HOUR_SECONDS;
  return {
    startSeconds: endSeconds - hours * HOUR_SECONDS,
    endSeconds,
    stepSeconds: HOUR_SECONDS,
  };
}

/** Sum of every finite sample across all series (a range-query rollup). */
function sumPoints(series: PromSeries[]): number {
  let total = 0;
  for (const s of series) {
    for (const point of s.points) {
      if (Number.isFinite(point.value)) {
        total += point.value;
      }
    }
  }
  return total;
}

/**
 * The series with only the samples inside the window `(start, end]`: a sample
 * at T covers `(T - step, T]`, so one at `start` belongs to the step before.
 */
function withinWindow(
  series: PromSeries[],
  startSeconds: number,
  endSeconds: number,
): PromSeries[] {
  return series.map(s => ({
    ...s,
    points: s.points.filter(
      point => point.ts > startSeconds && point.ts <= endSeconds,
    ),
  }));
}

function parseLe(le: string | undefined): number | undefined {
  if (le === undefined) {
    return undefined;
  }
  if (le === '+Inf' || le === 'Inf') {
    return Infinity;
  }
  const parsed = Number(le);
  return Number.isNaN(parsed) ? undefined : parsed;
}

/**
 * Sum histogram-bucket increases per (group, le) across every time step.
 * Prometheus `_bucket` series are cumulative in `le`, and both `increase()`
 * and summation over time preserve that, so the totals stay a valid
 * cumulative histogram per group.
 */
function bucketTotals(
  series: PromSeries[],
  groupLabel?: string,
): Map<string, Map<number, number>> {
  const groups = new Map<string, Map<number, number>>();
  for (const s of series) {
    const le = parseLe(s.labels.le);
    if (le === undefined) {
      continue;
    }
    const key = groupLabel ? (s.labels[groupLabel] ?? '') : '';
    const buckets = groups.get(key) ?? new Map<number, number>();
    let count = buckets.get(le) ?? 0;
    for (const point of s.points) {
      if (Number.isFinite(point.value)) {
        count += point.value;
      }
    }
    buckets.set(le, count);
    groups.set(key, buckets);
  }
  return groups;
}

/**
 * The Prometheus histogram_quantile algorithm over cumulative bucket
 * totals, run client-side. Computing the quantile here (from per-step
 * `increase()` sums) instead of via `histogram_quantile(rate(...[24h]))`
 * keeps every query step-sized — Mimir splits step-aligned range queries,
 * while instant queries with a multi-hour lookback go to the long-range
 * store path, which is exactly what breaks when a store-gateway degrades.
 */
export function quantileFromBuckets(
  q: number,
  buckets: Map<number, number>,
): number | null {
  const entries = [...buckets.entries()].sort((a, b) => a[0] - b[0]);
  if (entries.length === 0) {
    return null;
  }
  const total = entries[entries.length - 1][1];
  if (!(total > 0)) {
    return null;
  }
  const rank = q * total;
  let prevLe = 0;
  let prevCount = 0;
  for (const [le, count] of entries) {
    if (count >= rank) {
      if (!Number.isFinite(le)) {
        // The quantile falls in the +Inf bucket: cap at the highest
        // finite bound, like Prometheus does.
        return prevLe;
      }
      if (count === prevCount) {
        return le;
      }
      return (
        prevLe + (le - prevLe) * ((rank - prevCount) / (count - prevCount))
      );
    }
    if (Number.isFinite(le)) {
      prevLe = le;
    }
    prevCount = count;
  }
  return prevLe;
}

function unavailable(hours: number, reason: string): McpUsageResponse {
  return {
    available: false,
    reason,
    range_hours: hours,
    step_hours: hours,
    buckets: [],
    totals: {
      calls: 0,
      errors: 0,
      error_ratio: null,
      p95_seconds: null,
      distinct_tools: 0,
    },
    top_tools: [],
    servers: [],
  };
}

/**
 * The prometheus tool's prose, which {@link parsePromToolText} reads. A tool
 * that answers structured data instead fails here, naming the tool, rather
 * than parsing to no series and reading as zero calls.
 */
function promToolText(tool: string, answer: unknown): string {
  if (typeof answer !== 'string') {
    throw new Error(
      `${tool} answered structured data, not the text the usage query parses`,
    );
  }
  return answer;
}

/** The content of a PromQL double-quoted string literal. */
function promString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** `value` matched literally inside a PromQL (RE2) regular expression. */
function regexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The label selector that narrows muster's metrics to some connectors and,
 * optionally, one tool: their MCPServer names, one or several (a family's
 * instances), and the tool's name as muster exposes it. Empty without either,
 * which leaves the metric unfiltered. Several names become one anchored
 * alternation, as PromQL anchors `=~` itself.
 */
export function usageSelector(
  servers: readonly string[] = [],
  tool?: string,
): string {
  const names = [...new Set(servers)].sort();
  const matchers: string[] = [];
  if (names.length === 1) {
    matchers.push(`mcpserver_name="${promString(names[0])}"`);
  } else if (names.length > 1) {
    matchers.push(
      `mcpserver_name=~"${promString(names.map(regexLiteral).join('|'))}"`,
    );
  }
  if (tool !== undefined) {
    matchers.push(`tool="${promString(tool)}"`);
  }
  return matchers.length > 0 ? `{${matchers.join(',')}}` : '';
}

/**
 * The prometheus MCP server usage is read through on the installation: its
 * `prometheusServer` when set, else picked from the servers muster lists.
 */
export async function findPrometheusServer(
  client: MusterMcpClient,
  installation: MusterInstallationConfig,
  callOptions: { authToken?: string },
): Promise<string | undefined> {
  if (installation.prometheusServer) {
    return installation.prometheusServer;
  }
  const listed = (await client.callTool(
    'core_mcpserver_list',
    {},
    callOptions,
  )) as ServerListPayload | null;
  return pickPrometheusServer(listed?.mcpServers ?? [], installation);
}

/** The queries one usage read runs, against the window it covers. */
interface UsageQueries {
  promServer: string;
  startSeconds: number;
  endSeconds: number;
  stepSeconds: number;
  rangeHours: number;
  stepHours: number;
  step: string;
  lookbackStart: number;
  rangeQuery: (sum: UsageSum) => Promise<PromSeries[]>;
  rangeQueryBetween: (
    sum: UsageSum,
    fromSeconds: number,
    toSeconds: number,
  ) => Promise<PromSeries[]>;
}

/**
 * Find the prometheus MCP server for the installation and bind the range
 * queries to the window the last `hours` cover, or say why usage cannot be
 * read there.
 */
async function openUsageQueries(
  client: MusterMcpClient,
  installation: MusterInstallationConfig,
  callOptions: { authToken?: string },
  hours: number,
): Promise<UsageQueries | { reason: string; rangeHours: number }> {
  const { startSeconds, endSeconds, stepSeconds } = usageWindow(
    hours,
    Math.floor(Date.now() / 1000),
  );
  const rangeHours = (endSeconds - startSeconds) / HOUR_SECONDS;
  const stepHours = stepSeconds / HOUR_SECONDS;
  const step = `${stepHours}h`;

  const promServer = await findPrometheusServer(
    client,
    installation,
    callOptions,
  );
  if (!promServer) {
    return {
      rangeHours,
      reason:
        'No prometheus MCP server is registered on this installation, so usage metrics cannot be queried.',
    };
  }

  const runQuery = async (
    tool: typeof QUERY_TOOL | typeof RANGE_TOOL,
    args: Record<string, unknown>,
  ): Promise<PromSeries[]> => {
    // Family naming first (the GS deployment shape), plain prefix fallback.
    try {
      const text = await client.callTool(
        `${FAMILY_PREFIX}${tool}`,
        { ...args, management_cluster: promServer },
        callOptions,
      );
      return parsePromToolText(promToolText(tool, text));
    } catch (familyError) {
      try {
        const text = await client.callTool(
          `x_${promServer}_${tool}`,
          args,
          callOptions,
        );
        return parsePromToolText(promToolText(tool, text));
      } catch {
        throw familyError;
      }
    }
  };

  // Every aggregate is derived from step-split RANGE queries with a
  // step-sized lookback, never from instant queries with a range-long
  // lookback: Mimir's query-frontend splits range queries into short
  // subqueries, while `increase(x[24h])` at an instant needs one long-range
  // read from the store-gateway path — which is exactly what degrades when a
  // store-gateway has a bad day (observed on an internal installation: [1h]
  // fine, [12h]+ returning 500 while the equivalent range query kept working).
  // The first evaluation is one step after the window's start: the one at the
  // start itself covers the step before the window.
  const rangeTextBetween = (
    query: string,
    fromSeconds: number,
    toSeconds: number,
  ): Promise<PromSeries[]> =>
    runQuery(RANGE_TOOL, {
      query,
      // RFC3339, not Unix seconds: mcp-prometheus documents both but its
      // deployed versions only parse RFC3339.
      start: new Date((fromSeconds + stepSeconds) * 1000).toISOString(),
      end: new Date(toSeconds * 1000).toISOString(),
      step,
      unlimited: 'true',
    }).then(series => withinWindow(series, fromSeconds, toSeconds));
  const lookbackStart = startSeconds - DATA_START_LOOKBACK_SECONDS;

  // Where the recorded series start: steps after the first one that has any
  // read them, that step and the ones before read the raw series (the step
  // the rule started in is only partly recorded). Remembered for an hour; a
  // failed read is not remembered and reads everything raw.
  const startKey = `${installation.name}/${promServer}/${stepSeconds}`;
  let known = recordedStarts.get(startKey);
  if (!known || Date.now() - known.readAt >= RECORDED_START_TTL_MS) {
    try {
      const counts = await rangeTextBetween(
        `count(count_over_time(${RECORDED_CALLS}[${step}]))`,
        lookbackStart,
        endSeconds,
      );
      const stamps = counts
        .flatMap(series => series.points)
        .filter(point => Number.isFinite(point.value) && point.value > 0)
        .map(point => point.ts);
      known = {
        readAt: Date.now(),
        start: stamps.length > 0 ? Math.min(...stamps) : undefined,
      };
      recordedStarts.set(startKey, known);
    } catch {
      known = { readAt: 0, start: undefined };
    }
  }
  const recordedFrom = known.start;

  const rangeQueryBetween = async (
    sum: UsageSum,
    fromSeconds: number,
    toSeconds: number,
  ): Promise<PromSeries[]> => {
    const raw = (from: number, to: number) =>
      rangeTextBetween(usageQueryText(sum, step, false), from, to);
    const recorded = (from: number, to: number) =>
      rangeTextBetween(usageQueryText(sum, step, true), from, to);
    if (recordedFrom === undefined || recordedFrom >= toSeconds) {
      return raw(fromSeconds, toSeconds);
    }
    if (recordedFrom <= fromSeconds) {
      return recorded(fromSeconds, toSeconds);
    }
    const [before, after] = await Promise.all([
      raw(fromSeconds, recordedFrom),
      recorded(recordedFrom, toSeconds),
    ]);
    return joinSeries(before, after);
  };
  const rangeQuery = (sum: UsageSum): Promise<PromSeries[]> =>
    rangeQueryBetween(sum, startSeconds, endSeconds);

  return {
    promServer,
    startSeconds,
    endSeconds,
    stepSeconds,
    rangeHours,
    stepHours,
    lookbackStart,
    rangeQuery,
    rangeQueryBetween,
  };
}

function queryFailure(promServer: string, error: unknown): string {
  return `Querying prometheus MCP server '${promServer}' failed: ${
    error instanceof Error ? error.message : String(error)
  }`;
}

/**
 * p95 latency per tool over the last `hours` on one installation, narrowed to
 * `servers` as {@link readMcpUsage} is. Read apart from it because
 * `sum by (tool, le)` is the largest and slowest of the usage queries, so the
 * figures do not wait for it.
 */
export async function getMcpToolLatency(
  client: MusterMcpClient,
  installation: MusterInstallationConfig,
  callOptions: { authToken?: string },
  hours: number,
  servers: readonly string[] = [],
): Promise<McpToolLatencyResponse> {
  const queries = await openUsageQueries(
    client,
    installation,
    callOptions,
    hours,
  );
  if ('reason' in queries) {
    return {
      available: false,
      reason: queries.reason,
      range_hours: queries.rangeHours,
      tools: [],
    };
  }
  let series: PromSeries[];
  try {
    series = await queries.rangeQuery(
      usageSum('tool, le', 'duration', usageSelector(servers)),
    );
  } catch (error) {
    return {
      available: false,
      reason: queryFailure(queries.promServer, error),
      range_hours: queries.rangeHours,
      tools: [],
    };
  }
  const tools: McpToolLatencyResponse['tools'] = [];
  for (const [tool, buckets] of bucketTotals(series, 'tool')) {
    if (tool) {
      tools.push({ tool, p95_seconds: quantileFromBuckets(0.95, buckets) });
    }
  }
  return {
    available: true,
    range_hours: queries.rangeHours,
    tools: tools.sort((a, b) => a.tool.localeCompare(b.tool)),
  };
}

/**
 * Usage over the last `hours` on one installation, from muster's dispatch
 * metrics.
 *
 * `servers` narrows every figure to those connectors (a connector's page: the
 * MCPServer, or a family's instances), and then lists every tool they were
 * called with rather than the busiest {@link TOP_TOOLS_LIMIT}. `onlyTool`
 * narrows them to one tool as well (a tool's page), so the buckets, totals
 * and per-instance rows are that tool's. `data_start` stays the installation's
 * either way: it says where muster's records start, and a quiet connector's
 * first call is not that.
 */
export async function readMcpUsage(
  client: MusterMcpClient,
  installation: MusterInstallationConfig,
  callOptions: { authToken?: string },
  hours: number,
  servers: readonly string[] = [],
  onlyTool?: string,
): Promise<McpUsageRead> {
  const queries = await openUsageQueries(
    client,
    installation,
    callOptions,
    hours,
  );
  if ('reason' in queries) {
    return {
      usage: unavailable(queries.rangeHours, queries.reason),
      complete: true,
    };
  }
  const {
    promServer,
    startSeconds,
    endSeconds,
    stepSeconds,
    rangeHours,
    stepHours,
    step,
    lookbackStart,
    rangeQuery,
    rangeQueryBetween,
  } = queries;
  const selector = usageSelector(servers, onlyTool);
  const filtered = selector !== '';
  const serverCount = new Set(servers).size;
  // The per-server rollups only where a row is shown for them: unnarrowed,
  // the Usage page's connector table shows calls and errors, not latency; a
  // family's Instances table shows all three. Narrowed to one server, its row
  // is the totals, so neither query runs.
  const serverOutcomes = serverCount !== 1;
  const serverLatency = serverCount > 1;
  // The per-tool rollups only where they can name more than one tool:
  // narrowed to one, its row is the totals, as for one server.
  const toolRollups = onlyTool === undefined;
  const none = Promise.resolve<PromSeries[]>([]);
  // The secondary rollups degrade to empty on failure instead of taking the
  // whole view down.
  let partial = false;
  const optional = (promise: Promise<PromSeries[]>): Promise<PromSeries[]> =>
    promise.catch(() => {
      partial = true;
      return [];
    });

  let coverage: PromSeries[] = [];
  let beforeWindow: PromSeries[] | undefined;
  let byOutcomeOverTime: PromSeries[] = [];
  let byToolOutcome: PromSeries[] = [];
  let byServerOutcome: PromSeries[] = [];
  let latencyBuckets: PromSeries[];
  let latencyBucketsByServer: PromSeries[];
  const readCounts = async () => {
    try {
      const allCounts = await rangeQueryBetween(
        usageSum('mcpserver_name, tool, outcome', 'calls', selector),
        filtered ? startSeconds : lookbackStart,
        endSeconds,
      );
      const windowCounts = withinWindow(
        allCounts,
        startSeconds,
        endSeconds,
      ).filter(series => series.points.length > 0);
      byOutcomeOverTime = windowCounts;
      byToolOutcome = toolRollups
        ? windowCounts.toSorted(
            (left, right) =>
              (left.labels.outcome ?? '').localeCompare(
                right.labels.outcome ?? '',
              ) ||
              (left.labels.tool ?? '').localeCompare(right.labels.tool ?? ''),
          )
        : [];
      byServerOutcome = serverOutcomes
        ? windowCounts.toSorted(
            (left, right) =>
              (left.labels.mcpserver_name ?? '').localeCompare(
                right.labels.mcpserver_name ?? '',
              ) ||
              (left.labels.outcome ?? '').localeCompare(
                right.labels.outcome ?? '',
              ),
          )
        : [];
      if (filtered) {
        const expression = usageSum('outcome', 'calls');
        coverage = await rangeQuery(expression);
        beforeWindow = await rangeQueryBetween(
          expression,
          lookbackStart,
          startSeconds,
        ).catch(() => {
          partial = true;
          return undefined;
        });
      } else {
        coverage = byOutcomeOverTime;
        beforeWindow = withinWindow(allCounts, lookbackStart, startSeconds);
      }
      return;
    } catch {
      // Independent outcome reads can survive a failed high-cardinality rollup.
    }
    const coverageExpr = usageSum('outcome', 'calls');
    const coverageQuery = rangeQuery(coverageExpr);
    const byOutcomeQuery = filtered
      ? rangeQuery(usageSum('outcome', 'calls', selector))
      : coverageQuery;
    [
      coverage,
      beforeWindow,
      byOutcomeOverTime,
      byToolOutcome,
      byServerOutcome,
    ] = await Promise.all([
      coverageQuery,
      // Unread, it says nothing either way: no `data_start`.
      rangeQueryBetween(coverageExpr, lookbackStart, startSeconds).catch(() => {
        partial = true;
        return undefined;
      }),
      byOutcomeQuery,
      toolRollups
        ? optional(rangeQuery(usageSum('tool, outcome', 'calls', selector)))
        : none,
      serverOutcomes
        ? optional(
            rangeQuery(usageSum('mcpserver_name, outcome', 'calls', selector)),
          )
        : none,
    ]);
  };
  try {
    [, latencyBuckets, latencyBucketsByServer] = await Promise.all([
      readCounts(),
      optional(rangeQuery(usageSum('le', 'duration', selector))),
      serverLatency
        ? optional(
            rangeQuery(usageSum('mcpserver_name, le', 'duration', selector)),
          )
        : none,
    ]);
  } catch (error) {
    return {
      usage: unavailable(rangeHours, queryFailure(promServer, error)),
      complete: true,
    };
  }

  const recordedBeforeWindow = beforeWindow?.some(
    series =>
      isOutcome(series.labels.outcome) &&
      series.points.some(point => Number.isFinite(point.value)),
  );

  // Time buckets: seed every step in the window so the chart reads as a full
  // range, then fill from the range-query samples. A sample at timestamp T
  // covers (T - step, T]; label the bucket by its start for display.
  const buckets = new Map<number, McpUsageBucket>();
  for (
    let ts = startSeconds + stepSeconds;
    ts <= endSeconds;
    ts += stepSeconds
  ) {
    buckets.set(ts, {
      start: new Date((ts - stepSeconds) * 1000).toISOString(),
      ok: 0,
      error: 0,
      error_result: 0,
    });
  }
  for (const series of byOutcomeOverTime) {
    const outcome = series.labels.outcome;
    if (!isOutcome(outcome)) {
      continue;
    }
    for (const point of series.points) {
      const bucket = buckets.get(point.ts);
      if (bucket && Number.isFinite(point.value)) {
        bucket[outcome] += point.value;
      }
    }
  }
  // The first step with a sample, by the chart's own definition of one (an
  // outcome it draws, in a bucket it has), so that unfiltered the note and
  // the bars cannot disagree.
  let firstSampled: number | undefined;
  for (const series of coverage) {
    if (!isOutcome(series.labels.outcome)) {
      continue;
    }
    for (const point of series.points) {
      if (
        buckets.has(point.ts) &&
        Number.isFinite(point.value) &&
        (firstSampled === undefined || point.ts < firstSampled)
      ) {
        firstSampled = point.ts;
      }
    }
  }

  // Per-tool rollup (sum every step's increase per series).
  const toolRows = new Map<string, McpUsageToolRow>();
  for (const series of byToolOutcome) {
    const tool = series.labels.tool;
    if (!tool) {
      continue;
    }
    const value = sumPoints([series]);
    const row = toolRows.get(tool) ?? {
      tool,
      calls: 0,
      errors: 0,
      p95_seconds: null,
    };
    row.calls += value;
    if (series.labels.outcome !== 'ok') {
      row.errors += value;
    }
    toolRows.set(tool, row);
  }

  // Per-server rollup.
  const serverRows = new Map<string, McpUsageServerRow>();
  for (const series of byServerOutcome) {
    const server = series.labels.mcpserver_name;
    if (!server) {
      continue;
    }
    const value = sumPoints([series]);
    const row = serverRows.get(server) ?? {
      server,
      calls: 0,
      errors: 0,
      p95_seconds: null,
    };
    row.calls += value;
    if (series.labels.outcome !== 'ok') {
      row.errors += value;
    }
    serverRows.set(server, row);
  }
  for (const [serverName, serverBuckets] of bucketTotals(
    latencyBucketsByServer,
    'mcpserver_name',
  )) {
    const row = serverRows.get(serverName);
    if (row) {
      row.p95_seconds = quantileFromBuckets(0.95, serverBuckets);
    }
  }

  // Totals come from the (required) outcome buckets, so they stay correct
  // even when the optional per-tool rollup degraded to empty.
  const totalCalls = sumPoints(byOutcomeOverTime);
  const totalErrors = sumPoints(
    byOutcomeOverTime.filter(series => series.labels.outcome !== 'ok'),
  );
  const overallBuckets = bucketTotals(latencyBuckets).get('');
  const p95Seconds = overallBuckets
    ? quantileFromBuckets(0.95, overallBuckets)
    : null;
  // Narrowed to one tool, its row is the totals, once muster counted it.
  if (onlyTool !== undefined && byOutcomeOverTime.length > 0) {
    toolRows.set(onlyTool, {
      tool: onlyTool,
      calls: totalCalls,
      errors: totalErrors,
      p95_seconds: p95Seconds,
    });
  }
  const tools = [...toolRows.values()].sort((a, b) => b.calls - a.calls);
  // Narrowed to one server, its row is the totals, once muster counted it.
  if (!serverOutcomes && byOutcomeOverTime.length > 0) {
    serverRows.set(servers[0], {
      server: servers[0],
      calls: totalCalls,
      errors: totalErrors,
      p95_seconds: p95Seconds,
    });
  }

  const usage: McpUsageResponse = {
    available: true,
    source: { server: promServer, tool: `${FAMILY_PREFIX}${QUERY_TOOL}` },
    range_hours: rangeHours,
    step_hours: stepHours,
    buckets: [...buckets.values()],
    ...(firstSampled !== undefined &&
      recordedBeforeWindow === false && {
        data_start: new Date((firstSampled - stepSeconds) * 1000).toISOString(),
      }),
    totals: {
      calls: totalCalls,
      errors: totalErrors,
      error_ratio: totalCalls > 0 ? totalErrors / totalCalls : null,
      p95_seconds: p95Seconds,
      distinct_tools: toolRows.size,
    },
    top_tools: filtered ? tools : tools.slice(0, TOP_TOOLS_LIMIT),
    servers: [...serverRows.values()].sort((a, b) => b.calls - a.calls),
  };
  return { usage, complete: !partial };
}
