/**
 * PromQL building blocks shared by the frontend's usage queries
 * (`llmUsageQueries` in the agent-platform plugin) and the backend's per-user
 * model cost, which builds its query server-side so the person it covers is
 * never a client choice. One copy, so the first-sample correction below cannot
 * drift between the two.
 */

/** A PromQL string literal's content: backslashes and quotes escaped. */
export function promqlString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n');
}

/**
 * How far before a window's start a series must have a sample to count as
 * already existing there — see {@link counterIncrease}. An hour is sixty
 * scrapes at the gateway PodMonitor's 60 s interval, so a scrape hiccup at the
 * boundary does not make an old series look newborn, while the scan it adds
 * stays an hour per series however long the window.
 */
export const SERIES_BIRTH_LOOKBACK = '1h';

/**
 * The label {@link counterIncrease} puts on its first-sample term so that `or`
 * keeps both terms of a series. Every caller aggregates (`sum by (…)`), which
 * drops it again before a reader sees a series.
 */
export const FIRST_SAMPLE_LABEL = 'first_sample';

const DURATION_UNIT_SECONDS: Record<string, number> = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86400,
  w: 604800,
};

/** A simple PromQL duration (`30d`, `600s`) in seconds. */
export function durationSeconds(duration: string): number {
  const match = /^(\d+)([smhdw])$/.exec(duration);
  if (!match) {
    throw new Error(`Not a simple PromQL duration: ${duration}`);
  }
  return Number(match[1]) * DURATION_UNIT_SECONDS[match[2]];
}

/** Seconds as a PromQL duration, in whole days where it divides. */
export function formatDuration(seconds: number): string {
  return seconds % 86400 === 0 ? `${seconds / 86400}d` : `${seconds}s`;
}

/**
 * A counter's growth over a window **including the first sample of a series
 * born inside it** — a drop-in for `increase(series[range] offset offset)`
 * that the caller aggregates with `sum by (…)`.
 *
 * Why: `increase()` only sees growth *between* samples, and a Prometheus
 * counter series is born already holding its first value — the gateway
 * creates a series on the first model call for a label set (agent, user,
 * model, token type, pod). So every series loses its first call: on a fresh
 * lab the raw counters held $0.086 while the page said $0.042, and an
 * installation's first turns read "$0 / no model calls". A series with a
 * single sample in the window contributes nothing to `increase()` at all.
 *
 * Semantics: a series with **no sample in the {@link SERIES_BIRTH_LOOKBACK}
 * before the window starts** is taken to have started from zero inside the
 * window, and its smallest in-window value (`min_over_time`, which for a
 * counter is its first value unless it also reset) is added to its
 * `increase()`. Every other series is plain `increase()`. This is the
 * client-side form of what Prometheus's `created-timestamp-zero-ingestion`
 * does at ingestion (a synthetic zero at the series' creation time); that
 * would be exact, but needs the exporter to expose created timestamps and the
 * server flag, neither of which a portal controls.
 *
 * Per series, as PromQL:
 *
 *     increase(S[R] offset O)
 *       or label_replace(
 *            min_over_time(S[R] offset O)
 *              unless last_over_time(S[1h] offset (R+O)),
 *            "first_sample", "true", "__name__", ".*")
 *
 * The `label_replace` gives the first-sample term a label set of its own, so
 * `or` keeps both terms of a series instead of the left one alone, and the
 * caller's `sum by` adds them — one evaluation of each term, where
 * `A + B or A or B` would need two.
 *
 * Residual error, all bounded and none a server change can fix client-side:
 * - **Over-count, small:** for a newborn series `increase()` itself already
 *   extrapolates towards the window start by up to half the average scrape
 *   interval (capped where the counter would reach zero), which overlaps the
 *   added first value. The overlap is at most half the series' *average*
 *   growth per scrape over its in-window life — negligible for a series that
 *   lives hours, a few percent for one that lives minutes.
 * - **Over-count, rare but large:** a series that existed before the window
 *   but has no sample for the whole lookback before its start (a scrape
 *   outage of over an hour exactly at the boundary) is taken as newborn, and
 *   its whole pre-window value is added.
 * - **Under-count:** a newborn series that also reset inside the window adds
 *   its post-reset minimum, not its first value. A series reborn under the
 *   same labels (a gateway container restart, same pod) less than the
 *   lookback after its previous life ended still loses its first sample, as
 *   before.
 * - **Attribution:** the first value lands in the window (or daily bar) its
 *   first *scrape* falls in, at most one scrape interval after the call.
 *
 * `at` pins the evaluation to a Unix time (PromQL's `@` modifier), for a
 * window that ended in the past, a calendar month: the range then reaches
 * back from `at`, and the offsets are relative to it. Without it the window
 * ends at the query's evaluation time, as before.
 */
export function counterIncrease(
  series: string,
  range: string,
  offset?: string,
  at?: number,
): string {
  const shift = offset ? ` offset ${offset}` : '';
  const pin = at === undefined ? '' : ` @ ${at}`;
  const windowStart = formatDuration(
    durationSeconds(range) + (offset ? durationSeconds(offset) : 0),
  );
  const newborn = `min_over_time(${series}[${range}]${shift}${pin}) unless last_over_time(${series}[${SERIES_BIRTH_LOOKBACK}] offset ${windowStart}${pin})`;
  return `(increase(${series}[${range}]${shift}${pin}) or label_replace(${newborn}, "${FIRST_SAMPLE_LABEL}", "true", "__name__", ".*"))`;
}

/**
 * The recorded form of each gateway counter the usage views read: the rule
 * group `agent-platform-usage.recording` (giantswarm/prometheus-rules) records
 * every 5 minutes the counter's exact growth since its previous evaluation,
 * summed without `pod` and `instance`. Every gateway pod starts its own raw
 * series, so a long window of the raw counters holds many times the live
 * series; the recorded ones stay at the live count.
 *
 * A recorded sample already counts a series' first value (see the rule), so
 * the first-sample correction of {@link counterIncrease} is not needed on
 * them: the growth over a window is the sum of its samples.
 */
export const RECORDED_USAGE_SERIES: Readonly<Record<string, string>> = {
  agentgateway_gen_ai_client_cost_usd_total:
    'agentgateway:gen_ai_client_cost_usd:increase5m',
  agentgateway_gen_ai_client_token_usage_sum:
    'agentgateway:gen_ai_client_token_usage_sum:increase5m',
  agentgateway_gen_ai_server_request_duration_count:
    'agentgateway:gen_ai_server_request_duration_count:increase5m',
  agentgateway_gen_ai_server_request_duration_bucket:
    'agentgateway:gen_ai_server_request_duration_bucket:increase5m',
  agentgateway_gen_ai_server_time_per_output_token_bucket:
    'agentgateway:gen_ai_server_time_per_output_token_bucket:increase5m',
  agentgateway_cost_catalog_lookups_total:
    'agentgateway:cost_catalog_lookups:increase5m',
  // The inference listener's (`listener="llm"`) only.
  agentgateway_requests_total: 'agentgateway:llm_requests:increase5m',
};

/**
 * One sample per evaluation of the recording rules, every 5 minutes: where
 * they are missing, the recorded series have a gap.
 */
export const USAGE_RECORDING_HEARTBEAT =
  'agentgateway:usage_recording:heartbeat';

/**
 * How far back {@link usageRecordingCoverageQuery} looks: past the longest
 * reach a usage view has, a 90-day window compared with the 90 days before.
 */
export const USAGE_RECORDING_LOOKBACK_SECONDS = 400 * 86400;

/**
 * Seconds since the last gap in the recorded series, up to the lookback.
 *
 * An hour counts as recorded when it holds all twelve heartbeats of the rules'
 * 5-minute evaluations; the answer is the time since the latest hour that does
 * not, checked hourly. An evaluation the ruler missed lost its interval's
 * growth for good, so a window reaching past it reads the raw counters. No
 * gap in the lookback: the subquery is empty and the lookback answers.
 */
export function usageRecordingCoverageQuery(): string {
  const lookback = formatDuration(USAGE_RECORDING_LOOKBACK_SECONDS);
  return `(time() - max_over_time((vector(time()) unless on() (count_over_time(${USAGE_RECORDING_HEARTBEAT}[1h]) >= 12))[${lookback}:1h])) or vector(${USAGE_RECORDING_LOOKBACK_SECONDS})`;
}

/**
 * How many seconds back from now the recorded series reach without a gap,
 * from the answer of {@link usageRecordingCoverageQuery}, rounded down to
 * whole hours so a query key built from it moves at most once an hour, and
 * less the hour the check may be late by. `0` when the rules do not run or
 * the answer is not a number.
 */
export function usageRecordingCoverageSeconds(
  result: ReadonlyArray<{ value?: readonly [unknown, unknown] }> | undefined,
): number {
  const seconds = Number(result?.[0]?.value?.[1]);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return 0;
  }
  return Math.max(0, Math.floor(seconds / 3600) * 3600 - 3600);
}

/**
 * Where a window ends and how far back it reaches, in seconds before now.
 * `at` is an absolute Unix time, `offset` a PromQL duration before it (or
 * before now).
 */
export function usageReachSeconds(
  range: string,
  { offset, at, now }: { offset?: string; at?: number; now: number },
): number {
  const end = at === undefined ? Math.floor(now / 1000) : at;
  const shift = offset ? durationSeconds(offset) : 0;
  return Math.floor(now / 1000) - end + shift + durationSeconds(range);
}

/** A selector's metric name and its matchers, `{…}` included or empty. */
function splitSelector(series: string): { name: string; matchers: string } {
  const match = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{.*\})?$/.exec(series);
  if (!match) {
    throw new Error(`Not a plain series selector: ${series}`);
  }
  return { name: match[1], matchers: match[2] ?? '' };
}

/**
 * A gateway counter's growth over a window, the per-series vector a caller
 * aggregates with `sum by (…)`: from the recorded series when they reach back
 * over the whole window (`recordedSeconds`, see
 * {@link usageRecordingCoverageSeconds}), from the raw ones otherwise, as
 * {@link counterIncrease} reads them.
 *
 * All or nothing per query rather than the recorded part of a window and the
 * raw rest: the raw part would read the raw series of most of the window for
 * weeks after the rules start, at nearly the cost of reading all of it.
 */
export function usageIncrease(
  series: string,
  range: string,
  {
    offset,
    at,
    recordedSeconds = 0,
    now = Date.now(),
  }: {
    offset?: string;
    at?: number;
    recordedSeconds?: number;
    now?: number;
  } = {},
): string {
  const { name, matchers } = splitSelector(series);
  // The requests are recorded for the inference listener alone.
  const recorded =
    name === 'agentgateway_requests_total' &&
    !matchers.includes(`listener="llm"`)
      ? undefined
      : RECORDED_USAGE_SERIES[name];
  if (
    recorded === undefined ||
    recordedSeconds < usageReachSeconds(range, { offset, at, now })
  ) {
    return counterIncrease(series, range, offset, at);
  }
  const shift = offset ? ` offset ${offset}` : '';
  const pin = at === undefined ? '' : ` @ ${at}`;
  return `(sum_over_time(${recorded}${matchers}[${range}]${shift}${pin}))`;
}
