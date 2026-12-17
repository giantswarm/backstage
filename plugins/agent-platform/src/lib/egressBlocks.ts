import {
  EGRESS_REFUSALS_METRIC,
  egressOriginFor,
  FOLDED,
  isOriginScheme,
  type MatrixSeries,
  readEgressRefusals,
} from './egressRefusals';

/**
 * The blocked outgoing connections of an installation (Customize › Network
 * policies › Blocked outgoing connections): every refusal of the Substrate
 * egress gateway the person's metrics read reaches, grouped by destination.
 *
 * Read per gateway pod, so a pod that restarts (its counters start again at
 * zero) is one series falling, never a sum that falls while another pod
 * still counts. Each series' rises are read by `readEgressRefusals`, the
 * session page's reader.
 */

/** The windows the page offers, the default first. */
export const BLOCK_WINDOWS = ['7d', '24h', '30d'] as const;
export type BlockWindow = (typeof BLOCK_WINDOWS)[number];
export const DEFAULT_BLOCK_WINDOW: BlockWindow = '7d';
/** The window the Network policies tab's notice counts. */
export const NOTICE_BLOCK_WINDOW: BlockWindow = '30d';

export const BLOCK_WINDOW_SECONDS: Record<BlockWindow, number> = {
  '24h': 24 * 3600,
  '7d': 7 * 24 * 3600,
  '30d': 30 * 24 * 3600,
};

export const BLOCK_WINDOW_LABELS: Record<BlockWindow, string> = {
  '24h': 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
};

export function isBlockWindow(value: unknown): value is BlockWindow {
  return (BLOCK_WINDOWS as readonly unknown[]).includes(value);
}

/** Points per series a window reads at most: the step grows with the window. */
const MAX_POINTS = 500;
const MIN_STEP_SECONDS = 60;

const BY = 'pod, ate_atespace, ate_actor_name, scheme, host, port';

/**
 * How far before the window the baseline looks for a series' last sample:
 * a scrape gap or a pod briefly down at the window's start shorter than this
 * still gives the count the series had, so only its rises after count.
 */
const BASELINE_LOOKBACK = '1d';

/**
 * The refusals per pod, actor and destination at each step: the newest
 * sample of the step before each point, so every sample up to the range's
 * end is seen whatever Mimir's lookback.
 */
export function egressBlocksQuery(step: number): string {
  return `sum by (${BY}) (last_over_time(${EGRESS_REFUSALS_METRIC}[${step}s]))`;
}

/**
 * Each series' count at the window's start (`from`, Unix seconds): its
 * newest sample in the day before.
 */
export function egressBaselineQuery(from: number): string {
  return `sum by (${BY}) (last_over_time(${EGRESS_REFUSALS_METRIC}[${BASELINE_LOOKBACK}] @ ${from}))`;
}

/**
 * The range a window reads, in Unix seconds. It ends now, and its points
 * are a step apart back from there; the first point is a step after `from`,
 * the window's start, where the baseline ({@link egressBaselineQuery}) is
 * read.
 */
export function blockRange(
  window: BlockWindow,
  nowMs: number,
): { from: number; start: number; end: number; step: number } {
  const seconds = BLOCK_WINDOW_SECONDS[window];
  const step = blockStep(window);
  const end = Math.floor(nowMs / 1000);
  const from = end - Math.ceil(seconds / step) * step;
  return { from, start: from + step, end, step };
}

function blockStep(window: BlockWindow): number {
  return Math.max(
    MIN_STEP_SECONDS,
    Math.ceil(BLOCK_WINDOW_SECONDS[window] / MAX_POINTS / 60) * 60,
  );
}

/**
 * What a window's read is cached by: the window and the step it is in, so
 * the read is redone once a step and never serves another window.
 */
export function blockRangeKey(window: BlockWindow, nowMs: number): number {
  const step = blockStep(window);
  return Math.floor(nowMs / 1000 / step);
}

/** One actor's refusals of one destination in the window, every pod summed. */
export type EgressBlockAttempts = {
  /** The actor's atespace: the agent's namespace. */
  atespace: string;
  /** `session-<id>`, `other` past the gateway's bound, or another actor. */
  actor: string;
  scheme: string;
  /** Absent where the gateway folded the host. */
  host?: string;
  port?: number;
  count: number;
  /** Unix ms: the newest refusal, to about a minute and never later. */
  lastAt: number;
};

function attemptsKey(a: {
  atespace: string;
  actor: string;
  scheme: string;
  host?: string;
  port?: number;
}): string {
  return [a.atespace, a.actor, a.scheme, a.host ?? '', a.port ?? ''].join('|');
}

/** A series' labels as one key, to find its baseline. */
function seriesKey(metric: Record<string, string>): string {
  return JSON.stringify(
    Object.entries(metric).sort(([a], [b]) => a.localeCompare(b)),
  );
}

/** A series' count at the window's start, from {@link egressBaselineQuery}. */
export type BaselineSample = {
  metric: Record<string, string>;
  value: [number, string];
};

/** The range a read covers, in Unix seconds, and the step of its points. */
export type BlockReadRange = { from: number; end: number; step: number };

/**
 * The step of the read that dates a series' newest rise: about a scrape
 * interval, so Last seen is that close in every window.
 */
export const FINE_STEP_SECONDS = 60;

/** Points a fine read holds at most, under Mimir's 11,000. */
const FINE_MAX_POINTS = 10_000;

/** One series' points in the window, after its count at the window's start. */
function inWindow(
  one: MatrixSeries,
  range: BlockReadRange,
  baselineOf: Map<string, string>,
): MatrixSeries {
  const before = baselineOf.get(seriesKey(one.metric));
  const values = one.values.filter(([at]) => at > range.from);
  return {
    ...one,
    values:
      before === undefined
        ? values
        : [[range.from, before] as [number, string], ...values],
  };
}

function baselineMap(baseline: readonly BaselineSample[]) {
  return new Map(
    baseline.map(sample => [seriesKey(sample.metric), sample.value[1]]),
  );
}

/**
 * The point (Unix seconds) at which each series last rose in the window:
 * the newest refusal happened in the step before it.
 */
export function lastRisePoints(
  series: readonly MatrixSeries[],
  range: BlockReadRange,
  baseline: readonly BaselineSample[] = [],
): number[] {
  const baselineOf = baselineMap(baseline);
  const points = new Set<number>();
  for (const one of series) {
    let last: number | undefined;
    for (const refusal of readEgressRefusals([
      inWindow(one, range, baselineOf),
    ])) {
      const at = Date.parse(refusal.at) / 1000;
      if (at > range.from && (last === undefined || at > last)) {
        last = at;
      }
    }
    if (last !== undefined) {
      points.add(last);
    }
  }
  return [...points];
}

/**
 * The fine reads that date the rises seen at `points`: the step before each
 * point, those that touch joined, none longer than a fine read may be.
 */
export function fineRanges(
  points: readonly number[],
  step: number,
): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  for (const point of [...points].sort((a, b) => a - b)) {
    const start = point - step;
    const last = ranges[ranges.length - 1];
    if (
      last &&
      start <= last.end &&
      point - last.start <= FINE_MAX_POINTS * FINE_STEP_SECONDS
    ) {
      last.end = point;
    } else {
      ranges.push({ start, end: point });
    }
  }
  return ranges;
}

/**
 * When a series last rose, from its fine points over the step before
 * `point`, never later than the refusal. A point reads the newest sample of
 * the step before it, so the refusal came after the sample the point before
 * the rise read: no earlier than that point less its step. A series born
 * in the step is dated by its first fine point. Without fine points, the
 * same bound from the coarse points.
 */
function datedRise(
  fine: MatrixSeries | undefined,
  point: number,
  step: number,
): number {
  const values = (fine?.values ?? []).filter(
    ([at]) => at >= point - step && at <= point,
  );
  for (let index = values.length - 1; index > 0; index--) {
    if (values[index][1] !== values[index - 1][1]) {
      return values[index - 1][0] - FINE_STEP_SECONDS;
    }
  }
  // Born in this step: its first refusal came at most a scrape before the
  // sample the first fine point read.
  if (values.length > 0 && values[0][0] > point - step) {
    return values[0][0] - 2 * FINE_STEP_SECONDS;
  }
  return point - 2 * step;
}

/**
 * The refusals of each actor and destination in `(from, end]` (Unix
 * seconds), from the per-pod series of {@link egressBlocksQuery} and their
 * counts at `from`. A series with a baseline counts only what it rose by
 * after it; one without was born in the window and counts whole. Last seen
 * is dated by the fine read of the step before a series' last rise
 * ({@link fineRanges}), and is never later than the refusal.
 */
export function readEgressBlocks(
  series: readonly MatrixSeries[],
  range: BlockReadRange,
  baseline: readonly BaselineSample[] = [],
  fine: readonly MatrixSeries[] = [],
): EgressBlockAttempts[] {
  const fromMs = range.from * 1000;
  const baselineOf = baselineMap(baseline);
  // A series may be in several fine reads: one series of all their points.
  const fineOf = new Map<string, MatrixSeries>();
  for (const one of fine) {
    const key = seriesKey(one.metric);
    const known = fineOf.get(key);
    fineOf.set(key, {
      metric: one.metric,
      values: [...(known?.values ?? []), ...one.values].sort(
        ([a], [b]) => a - b,
      ),
    });
  }
  const byKey = new Map<string, EgressBlockAttempts>();
  for (const one of series) {
    const atespace = one.metric.ate_atespace ?? '';
    const actor = one.metric.ate_actor_name || FOLDED;
    for (const refusal of readEgressRefusals([
      inWindow(one, range, baselineOf),
    ])) {
      const at = Date.parse(refusal.at);
      if (at <= fromMs) {
        continue;
      }
      const attempt = {
        atespace,
        actor,
        scheme: refusal.scheme,
        host: refusal.host,
        port: refusal.port,
      };
      const key = attemptsKey(attempt);
      const dated =
        Math.min(
          datedRise(fineOf.get(seriesKey(one.metric)), at / 1000, range.step),
          range.end,
        ) * 1000;
      const known = byKey.get(key);
      if (known) {
        known.count += refusal.count;
        known.lastAt = Math.max(known.lastAt, dated);
      } else {
        byKey.set(key, { ...attempt, count: refusal.count, lastAt: dated });
      }
    }
  }
  return [...byKey.values()];
}

/** The kagent Session an actor is, or undefined for any other actor. */
export function sessionIdOfActor(actor: string): string | undefined {
  const id = actor.startsWith('session-') ? actor.slice('session-'.length) : '';
  return id ? id : undefined;
}

/** What could allow a destination: an egress origin, or nothing at all. */
export type BlockAllowance = 'origin' | 'not-http' | 'unnamed';

export type EgressDestination = {
  /** `installation|scheme|host|port`: unique across the page. */
  id: string;
  installation: string;
  scheme: string;
  host?: string;
  port?: number;
  attempts: number;
  /** Unix ms. */
  lastAt: number;
  /** Each actor that met it, its own attempts and last refusal. */
  actors: EgressBlockAttempts[];
};

/** The page's destinations of one installation, most attempts first. */
export function destinationsOf(
  installation: string,
  attempts: readonly EgressBlockAttempts[],
): EgressDestination[] {
  const byKey = new Map<string, EgressDestination>();
  for (const attempt of attempts) {
    const id = [
      installation,
      attempt.scheme,
      attempt.host ?? '',
      attempt.port ?? '',
    ].join('|');
    const known = byKey.get(id);
    if (known) {
      known.attempts += attempt.count;
      known.lastAt = Math.max(known.lastAt, attempt.lastAt);
      known.actors.push(attempt);
    } else {
      byKey.set(id, {
        id,
        installation,
        scheme: attempt.scheme,
        host: attempt.host,
        port: attempt.port,
        attempts: attempt.count,
        lastAt: attempt.lastAt,
        actors: [attempt],
      });
    }
  }
  return [...byKey.values()].sort(
    (a, b) => b.attempts - a.attempts || b.lastAt - a.lastAt,
  );
}

export function allowanceOf(destination: {
  scheme: string;
  host?: string;
}): BlockAllowance {
  if (!isOriginScheme(destination.scheme)) {
    return 'not-http';
  }
  return destination.host ? 'origin' : 'unnamed';
}

/**
 * A destination as the page names it: the origin an egress setting would
 * take (`https://registry.npmjs.org`), any other scheme with its port
 * (`tcp://db.example.com:5432`), or `undefined` where the gateway did not
 * name the host.
 */
export function destinationName(destination: {
  scheme: string;
  host?: string;
  port?: number;
}): string | undefined {
  if (!destination.host) {
    return undefined;
  }
  const origin = egressOriginFor(destination);
  if (origin) {
    return origin;
  }
  return destination.port
    ? `${destination.scheme}://${destination.host}:${destination.port}`
    : `${destination.scheme}://${destination.host}`;
}

/**
 * A destination's address segments (`<scheme>/<host>/<port>`): `-` stands
 * for a host the gateway folded and a port it did not give, which no host
 * name or port can be.
 */
export const NO_SEGMENT = '-';

export function destinationParams(destination: {
  installation: string;
  scheme: string;
  host?: string;
  port?: number;
}): { installation: string; scheme: string; host: string; port: string } {
  return {
    installation: destination.installation,
    scheme: destination.scheme,
    host: destination.host ?? NO_SEGMENT,
    port: destination.port ? String(destination.port) : NO_SEGMENT,
  };
}

/** The destination an address names, as {@link destinationsOf} keys it. */
export function destinationIdOf(params: {
  installation: string;
  scheme: string;
  host: string;
  port: string;
}): string {
  return [
    params.installation,
    params.scheme,
    params.host === NO_SEGMENT ? '' : params.host,
    params.port === NO_SEGMENT ? '' : params.port,
  ].join('|');
}
