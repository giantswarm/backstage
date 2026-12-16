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

/** The labels a refusal is read by: the pod, the actor and the destination. */
export const EGRESS_BLOCKS_QUERY = `sum by (pod, ate_atespace, ate_actor_name, scheme, host, port) (${EGRESS_REFUSALS_METRIC})`;

/**
 * The range a window reads, in Unix seconds, snapped to its step so the
 * query key moves once a step. It starts a step before the window: a series
 * that was there before reads its count there, and only what it adds after
 * is the window's; a series born in the window has no sample before it, and
 * counts whole.
 */
export function blockRange(
  window: BlockWindow,
  nowMs: number,
): { from: number; start: number; end: number; step: number } {
  const seconds = BLOCK_WINDOW_SECONDS[window];
  const step = Math.max(
    MIN_STEP_SECONDS,
    Math.ceil(seconds / MAX_POINTS / 60) * 60,
  );
  const end = Math.ceil(nowMs / 1000 / step) * step;
  const from = end - seconds;
  return { from, start: from - step, end, step };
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
  /** Unix ms: the sample that saw the newest refusal. */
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

/**
 * The refusals of each actor and destination since `from` (Unix seconds),
 * from the per-pod series of {@link EGRESS_BLOCKS_QUERY}.
 */
export function readEgressBlocks(
  series: readonly MatrixSeries[],
  from: number,
): EgressBlockAttempts[] {
  const byKey = new Map<string, EgressBlockAttempts>();
  for (const one of series) {
    const atespace = one.metric.ate_atespace ?? '';
    const actor = one.metric.ate_actor_name || FOLDED;
    for (const refusal of readEgressRefusals([one])) {
      const at = Date.parse(refusal.at);
      if (at < from * 1000) {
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
      const known = byKey.get(key);
      if (known) {
        known.count += refusal.count;
        known.lastAt = Math.max(known.lastAt, at);
      } else {
        byKey.set(key, { ...attempt, count: refusal.count, lastAt: at });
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
