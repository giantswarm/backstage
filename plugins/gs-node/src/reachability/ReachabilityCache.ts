import { LoggerService } from '@backstage/backend-plugin-api';
import { EndpointProbeResult, probeEndpoint } from './probeEndpoint';

/** How long a probe answer is served before the endpoint is probed again. */
export const DEFAULT_REACHABILITY_TTL_MS = 5 * 60_000;

/**
 * How long a *negative* answer is served before the endpoint is probed again.
 * Shorter than a positive one's: "not reachable" takes an installation's live
 * pages away, and the causes that pass on their own -- an edge restarting, a
 * route that is being created -- are worth re-checking within a minute, at
 * the cost of one unauthenticated request per ask after that.
 */
export const DEFAULT_NEGATIVE_REACHABILITY_TTL_MS = 30_000;

/**
 * Failed probes in a row before an endpoint is reported unreachable: one
 * slow answer from a distant endpoint is not the same finding as an endpoint
 * that never answers.
 */
export const UNREACHABLE_AFTER_FAILED_PROBES = 2;

/**
 * `'unknown'` until the first probe of the endpoint has settled; a boolean
 * afterwards. Routes report it verbatim so a frontend can tell "not probed
 * yet" from "probed and unreachable" -- only the latter is acted on.
 */
export type Reachability = boolean | 'unknown';

export type ReachabilityState = {
  reachable: Reachability;
  /** The probe's reason, when the endpoint is unreachable. */
  reason?: string;
  /** Epoch milliseconds of the answer being served; absent while unknown. */
  checkedAt?: number;
};

/**
 * The two fields a route exposes per installation: `reachable` always, and
 * `reason` only when there is one -- so a reachable entry has no `reason` key
 * at all rather than `reason: undefined`, and JSON consumers see one shape.
 */
export function reachabilityFields(state: ReachabilityState): {
  reachable: Reachability;
  reason?: string;
} {
  return {
    reachable: state.reachable,
    ...(state.reason !== undefined && { reason: state.reason }),
  };
}

export type ReachabilityCacheOptions = {
  /** Lifetime of a reachable answer before a background re-probe. Default 5 min. */
  ttlMs?: number;
  /** Lifetime of an unreachable answer before a background re-probe. Default 30 s. */
  negativeTtlMs?: number;
  /** The probe; overridable for tests. Defaults to {@link probeEndpoint}. */
  probe?: (url: string) => Promise<EndpointProbeResult>;
  /**
   * Receives one INFO line per endpoint whenever its reachability *changes*
   * (including the first answer), and one per probe that could not tell.
   * Nothing is logged per request or per unchanged re-probe, so a pod's log
   * carries exactly the state transitions and the moments it was too busy to
   * measure one.
   */
  logger?: LoggerService;
  /** Overridable clock for tests. */
  now?: () => number;
};

/**
 * Per-URL cache of unauthenticated reachability probes.
 *
 * Lazy and never blocking: {@link get} is synchronous and answers from the
 * cache, kicking off the first probe (or a background refresh once the answer
 * is older than its TTL) as a side effect. A request therefore never waits on
 * a probe -- it sees `'unknown'` until the first answer lands, and the previous
 * answer while a refresh is in flight. Concurrent callers share one in-flight
 * probe per URL.
 *
 * An endpoint is reported unreachable only once
 * {@link UNREACHABLE_AFTER_FAILED_PROBES} probes in a row found it so. After
 * a single failure the previous answer (or `'unknown'`) keeps being served,
 * and the next ask probes again at once.
 *
 * Only conclusive answers are recorded. A probe that ran out of budget while
 * the process was too busy to notice an answer (`inconclusive`, see
 * `EndpointProbeResult`) changes nothing: `'unknown'` stays `'unknown'`, a
 * previous answer keeps being served, and the next ask probes again. That is
 * what keeps a pod's saturated start-up from being cached as "not reachable".
 *
 * No timers of its own: a probe only ever runs because something asked (or
 * because {@link refresh} was called to warm the cache), so an idle process
 * probes nothing and the cache needs no shutdown.
 */
export class ReachabilityCache {
  private readonly entries = new Map<string, EndpointProbeResult>();
  private readonly failures = new Map<string, number>();
  private readonly inFlight = new Map<string, Promise<EndpointProbeResult>>();
  private readonly ttlMs: number;
  private readonly negativeTtlMs: number;
  private readonly probe: (url: string) => Promise<EndpointProbeResult>;
  private readonly logger: LoggerService | undefined;
  private readonly now: () => number;

  constructor(options: ReachabilityCacheOptions = {}) {
    this.ttlMs = options.ttlMs ?? DEFAULT_REACHABILITY_TTL_MS;
    this.negativeTtlMs =
      options.negativeTtlMs ?? DEFAULT_NEGATIVE_REACHABILITY_TTL_MS;
    this.probe = options.probe ?? (url => probeEndpoint(url));
    this.logger = options.logger;
    this.now = options.now ?? Date.now;
  }

  /**
   * The cached answer for `url`, without waiting for anything. Starts the
   * first probe when there is no answer yet, and a background refresh when
   * the answer is older than its TTL (the shorter one for a negative answer);
   * the stale answer is still served meanwhile.
   */
  get(url: string): ReachabilityState {
    const entry = this.entries.get(url);
    const failures = this.failures.get(url) ?? 0;
    const unconfirmed =
      failures > 0 && failures < UNREACHABLE_AFTER_FAILED_PROBES;
    if (!entry || unconfirmed) {
      void this.refresh(url);
    } else {
      const ttlMs = entry.reachable ? this.ttlMs : this.negativeTtlMs;
      if (this.now() - entry.checkedAt >= ttlMs) {
        void this.refresh(url);
      }
    }
    if (!entry) {
      return { reachable: 'unknown' };
    }
    return {
      reachable: entry.reachable,
      ...(entry.reason !== undefined && { reason: entry.reason }),
      checkedAt: entry.checkedAt,
    };
  }

  /**
   * Probe `url` now and cache the answer. Deduplicated: while a probe of the
   * same URL is in flight every caller gets that probe's promise. The probe
   * function is expected to resolve for every outcome; should it throw, the
   * endpoint is recorded as unreachable rather than left unknown forever. An
   * inconclusive answer is returned but not recorded.
   */
  refresh(url: string): Promise<EndpointProbeResult> {
    const pending = this.inFlight.get(url);
    if (pending) {
      return pending;
    }
    const run = this.probe(url)
      .catch((): EndpointProbeResult => ({
        reachable: false,
        reason: 'probe failed',
        checkedAt: this.now(),
      }))
      .then(result => {
        // A probe that resolves with something other than a result (a bug in an
        // injected probe) is recorded as unreachable, like a throwing one.
        const settled: EndpointProbeResult =
          result && typeof result.reachable === 'boolean'
            ? result
            : {
                reachable: false,
                reason: 'probe failed',
                checkedAt: this.now(),
              };
        if (settled.inconclusive) {
          // Every such line is a moment the process was too busy to measure
          // anything -- worth seeing in a pod's log, and bounded by the asks.
          this.logger?.info(
            `Endpoint probe inconclusive: ${url} (${settled.reason}); probing again on the next request`,
          );
          return settled;
        }
        this.record(url, settled);
        return settled;
      })
      .finally(() => {
        this.inFlight.delete(url);
      });
    this.inFlight.set(url, run);
    return run;
  }

  /**
   * Record `url` as unreachable now, for `reason`, without a probe: a real
   * request found what a probe cannot, such as an address that answers its
   * probe but has no MCP endpoint, or a connection that never completed. The
   * answer lasts the negative TTL like a probed one, and the next probe
   * replaces it.
   */
  markUnreachable(url: string, reason: string): void {
    this.failures.set(url, UNREACHABLE_AFTER_FAILED_PROBES);
    this.store(url, { reachable: false, reason, checkedAt: this.now() });
  }

  private record(url: string, result: EndpointProbeResult) {
    const failures = result.reachable ? 0 : (this.failures.get(url) ?? 0) + 1;
    this.failures.set(url, failures);
    if (failures > 0 && failures < UNREACHABLE_AFTER_FAILED_PROBES) {
      return;
    }
    this.store(url, result);
  }

  private store(url: string, result: EndpointProbeResult) {
    const previous = this.entries.get(url);
    this.entries.set(url, result);
    const changed =
      !previous ||
      previous.reachable !== result.reachable ||
      previous.reason !== result.reason;
    if (changed) {
      this.logger?.info(
        result.reachable
          ? `Endpoint reachable: ${url}`
          : `Endpoint not reachable from this portal: ${url} (${result.reason})`,
      );
    }
  }
}
