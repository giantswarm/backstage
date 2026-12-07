import { mockServices } from '@backstage/backend-test-utils';
import type { EndpointProbeResult } from './probeEndpoint';
import {
  DEFAULT_NEGATIVE_REACHABILITY_TTL_MS,
  DEFAULT_REACHABILITY_TTL_MS,
  ReachabilityCache,
  reachabilityFields,
  UNREACHABLE_AFTER_FAILED_PROBES,
} from './ReachabilityCache';

const URL_A =
  'https://muster.golem.example.io/.well-known/oauth-protected-resource';
const URL_B = 'https://kagent.wombat.example.io/api/sessions';

/** A probe whose answers are handed out in order, and whose promises the test controls. */
function controlledProbe() {
  const pending: Array<{
    url: string;
    resolve: (result: EndpointProbeResult) => void;
    reject: (error: unknown) => void;
  }> = [];
  const probe = jest.fn(
    (url: string) =>
      new Promise<EndpointProbeResult>((resolve, reject) => {
        pending.push({ url, resolve, reject });
      }),
  );
  return { probe, pending };
}

/** Lets the microtask queue drain so `.then` handlers after a resolve have run. */
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/** Probes `url` as often as it takes to report it unreachable. */
async function confirmUnreachable(cache: ReachabilityCache, url: string) {
  for (let probe = 0; probe < UNREACHABLE_AFTER_FAILED_PROBES; probe += 1) {
    await cache.refresh(url);
  }
}

describe('ReachabilityCache', () => {
  let clock = 1_000_000;
  const now = () => clock;

  beforeEach(() => {
    clock = 1_000_000;
  });

  it("answers 'unknown' until the first probe settles, then the answer", async () => {
    const { probe, pending } = controlledProbe();
    const cache = new ReachabilityCache({ probe, now });

    expect(cache.get(URL_A)).toEqual({ reachable: 'unknown' });
    expect(probe).toHaveBeenCalledTimes(1);
    expect(probe).toHaveBeenCalledWith(URL_A);

    pending[0].resolve({ reachable: true, checkedAt: now() });
    await settle();

    expect(cache.get(URL_A)).toEqual({ reachable: true, checkedAt: now() });
  });

  it('carries the probe reason for an unreachable endpoint', async () => {
    const cache = new ReachabilityCache({
      probe: async () => ({
        reachable: false,
        reason: 'DNS lookup failed (ENOTFOUND)',
        checkedAt: now(),
      }),
      now,
    });

    await confirmUnreachable(cache, URL_A);

    expect(cache.get(URL_A)).toEqual({
      reachable: false,
      reason: 'DNS lookup failed (ENOTFOUND)',
      checkedAt: now(),
    });
  });

  it('reports an endpoint unreachable only after two failed probes in a row, probing again at once after the first', async () => {
    const { probe, pending } = controlledProbe();
    const cache = new ReachabilityCache({ probe, now });
    const unreachable = {
      reachable: false,
      reason: 'no answer within 5000 ms',
      checkedAt: now(),
    };

    cache.get(URL_A);
    pending[0].resolve(unreachable);
    await settle();

    expect(cache.get(URL_A)).toEqual({ reachable: 'unknown' });
    expect(probe).toHaveBeenCalledTimes(2);

    pending[1].resolve(unreachable);
    await settle();

    expect(cache.get(URL_A)).toEqual(unreachable);
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it('keeps serving a reachable answer after one failed probe, and starts the count over after a reachable one', async () => {
    const { probe, pending } = controlledProbe();
    const cache = new ReachabilityCache({ probe, now });
    const unreachable = {
      reachable: false,
      reason: 'no answer within 5000 ms',
      checkedAt: now(),
    };
    const reachable = { reachable: true, checkedAt: now() };

    cache.get(URL_A);
    pending[0].resolve(reachable);
    await settle();
    void cache.refresh(URL_A);
    pending[1].resolve(unreachable);
    await settle();

    expect(cache.get(URL_A)).toEqual(reachable);
    expect(probe).toHaveBeenCalledTimes(3);

    pending[2].resolve(reachable);
    await settle();
    void cache.refresh(URL_A);
    pending[3].resolve(unreachable);
    await settle();

    expect(cache.get(URL_A)).toEqual(reachable);
  });

  it('serves a fresh answer from the cache without re-probing', async () => {
    const probe = jest.fn(async () => ({ reachable: true, checkedAt: now() }));
    const cache = new ReachabilityCache({ probe, now });

    await cache.refresh(URL_A);
    clock += DEFAULT_REACHABILITY_TTL_MS - 1;
    cache.get(URL_A);
    cache.get(URL_A);
    cache.get(URL_A);

    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('re-probes in the background once the answer is stale, still serving the old one', async () => {
    const { probe, pending } = controlledProbe();
    const cache = new ReachabilityCache({ probe, now });

    cache.get(URL_A);
    pending[0].resolve({ reachable: true, checkedAt: now() });
    await settle();
    const firstCheckedAt = now();

    clock += DEFAULT_REACHABILITY_TTL_MS;
    // Stale: the request is answered immediately with the previous result and
    // a refresh starts behind it.
    expect(cache.get(URL_A)).toEqual({
      reachable: true,
      checkedAt: firstCheckedAt,
    });
    expect(probe).toHaveBeenCalledTimes(2);

    const refused = {
      reachable: false,
      reason: 'connection refused (ECONNREFUSED)',
      checkedAt: now(),
    };
    pending[1].resolve(refused);
    await settle();
    // One failure is not a finding yet: the old answer stays, probed again.
    expect(cache.get(URL_A)).toEqual({
      reachable: true,
      checkedAt: firstCheckedAt,
    });
    pending[2].resolve(refused);
    await settle();

    expect(cache.get(URL_A)).toEqual(refused);
  });

  it('honours a custom TTL', async () => {
    const probe = jest.fn(async () => ({ reachable: true, checkedAt: now() }));
    const cache = new ReachabilityCache({ probe, now, ttlMs: 10 });

    await cache.refresh(URL_A);
    clock += 10;
    cache.get(URL_A);

    expect(probe).toHaveBeenCalledTimes(2);
  });

  it('re-probes a negative answer after the shorter negative TTL, a positive one only after the full TTL', async () => {
    const refused: EndpointProbeResult = {
      reachable: false,
      reason: 'connection refused (ECONNREFUSED)',
      checkedAt: 0,
    };
    const answers: EndpointProbeResult[] = [
      refused,
      refused,
      { reachable: true, checkedAt: 0 },
    ];
    const probe = jest.fn(async () => ({
      ...answers.shift()!,
      checkedAt: now(),
    }));
    const cache = new ReachabilityCache({ probe, now });

    await confirmUnreachable(cache, URL_A);
    clock += DEFAULT_NEGATIVE_REACHABILITY_TTL_MS - 1;
    cache.get(URL_A);
    expect(probe).toHaveBeenCalledTimes(2);

    clock += 1;
    // Stale: the negative answer is still served while the re-probe runs.
    expect(cache.get(URL_A).reachable).toBe(false);
    expect(probe).toHaveBeenCalledTimes(3);
    await settle();
    expect(cache.get(URL_A).reachable).toBe(true);

    // A positive answer keeps the full TTL.
    clock += DEFAULT_NEGATIVE_REACHABILITY_TTL_MS;
    cache.get(URL_A);
    expect(probe).toHaveBeenCalledTimes(3);
    clock += DEFAULT_REACHABILITY_TTL_MS;
    answers.push({ reachable: true, checkedAt: 0 });
    cache.get(URL_A);
    expect(probe).toHaveBeenCalledTimes(4);
  });

  it('honours a custom negative TTL', async () => {
    const probe = jest.fn(async () => ({
      reachable: false,
      reason: 'no answer within 3000 ms',
      checkedAt: now(),
    }));
    const cache = new ReachabilityCache({ probe, now, negativeTtlMs: 10 });

    await confirmUnreachable(cache, URL_A);
    clock += 9;
    cache.get(URL_A);
    expect(probe).toHaveBeenCalledTimes(2);
    clock += 1;
    cache.get(URL_A);
    expect(probe).toHaveBeenCalledTimes(3);
  });

  it('deduplicates concurrent probes of the same URL', async () => {
    const { probe, pending } = controlledProbe();
    const cache = new ReachabilityCache({ probe, now });

    // Three requests for the same endpoint while the first probe is still out,
    // plus an explicit refresh: one probe.
    cache.get(URL_A);
    cache.get(URL_A);
    cache.get(URL_A);
    const refreshed = cache.refresh(URL_A);

    expect(probe).toHaveBeenCalledTimes(1);

    pending[0].resolve({ reachable: true, checkedAt: now() });
    await expect(refreshed).resolves.toEqual({
      reachable: true,
      checkedAt: now(),
    });

    // Once settled, a stale request starts a new probe again.
    clock += DEFAULT_REACHABILITY_TTL_MS;
    cache.get(URL_A);
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it('keys per URL', async () => {
    const probe = jest.fn(async (url: string) => ({
      reachable: url === URL_A,
      ...(url !== URL_A && { reason: 'connection refused (ECONNREFUSED)' }),
      checkedAt: now(),
    }));
    const cache = new ReachabilityCache({ probe, now });

    await Promise.all([cache.refresh(URL_A), confirmUnreachable(cache, URL_B)]);

    expect(cache.get(URL_A).reachable).toBe(true);
    expect(cache.get(URL_B)).toEqual({
      reachable: false,
      reason: 'connection refused (ECONNREFUSED)',
      checkedAt: now(),
    });
    expect(probe).toHaveBeenCalledTimes(3);
  });

  it('records a probe that resolves with nothing as unreachable', async () => {
    const cache = new ReachabilityCache({
      probe: async () => undefined as unknown as EndpointProbeResult,
      now,
    });

    await confirmUnreachable(cache, URL_A);

    expect(cache.get(URL_A)).toEqual({
      reachable: false,
      reason: 'probe failed',
      checkedAt: now(),
    });
  });

  it('records a throwing probe as unreachable rather than unknown forever', async () => {
    const cache = new ReachabilityCache({
      probe: async () => {
        throw new Error('bug in the probe');
      },
      now,
    });

    await confirmUnreachable(cache, URL_A);

    expect(cache.get(URL_A)).toEqual({
      reachable: false,
      reason: 'probe failed',
      checkedAt: now(),
    });
  });

  describe('markUnreachable', () => {
    it('reports the endpoint unreachable at once, for the negative TTL, then lets a probe replace it', async () => {
      const { probe, pending } = controlledProbe();
      const cache = new ReachabilityCache({ probe, now });
      cache.get(URL_A);
      pending[0].resolve({ reachable: true, checkedAt: now() });
      await settle();

      cache.markUnreachable(URL_A, 'no MCP endpoint answers');

      expect(cache.get(URL_A)).toEqual({
        reachable: false,
        reason: 'no MCP endpoint answers',
        checkedAt: now(),
      });
      expect(probe).toHaveBeenCalledTimes(1);

      clock += DEFAULT_NEGATIVE_REACHABILITY_TTL_MS;
      expect(cache.get(URL_A).reachable).toBe(false);
      expect(probe).toHaveBeenCalledTimes(2);
      pending[1].resolve({ reachable: true, checkedAt: now() });
      await settle();

      expect(cache.get(URL_A).reachable).toBe(true);
    });

    it('keeps the endpoint unreachable when the next probe fails too', async () => {
      const { probe, pending } = controlledProbe();
      const cache = new ReachabilityCache({ probe, now });

      cache.markUnreachable(URL_A, 'the MCP session did not open in time');
      clock += DEFAULT_NEGATIVE_REACHABILITY_TTL_MS;
      cache.get(URL_A);
      pending[0].resolve({
        reachable: false,
        reason: 'no answer within 3000 ms',
        checkedAt: now(),
      });
      await settle();

      expect(cache.get(URL_A)).toEqual({
        reachable: false,
        reason: 'no answer within 3000 ms',
        checkedAt: now(),
      });
    });

    it('logs the change once', () => {
      const logger = mockServices.logger.mock();
      const cache = new ReachabilityCache({
        probe: () => new Promise(() => {}),
        now,
        logger,
      });

      cache.markUnreachable(URL_A, 'no MCP endpoint answers');
      cache.markUnreachable(URL_A, 'no MCP endpoint answers');

      expect(logger.info).toHaveBeenCalledTimes(1);
      expect(logger.info).toHaveBeenCalledWith(
        `Endpoint not reachable from this portal: ${URL_A} (no MCP endpoint answers)`,
      );
    });
  });

  describe('an inconclusive answer', () => {
    const REASON =
      'no answer within 3000 ms while this process was busy (event loop 97% utilised)';
    const inconclusive = (checkedAt: number): EndpointProbeResult => ({
      reachable: false,
      reason: REASON,
      checkedAt,
      inconclusive: true,
    });

    it("is not recorded: 'unknown' stays, the next ask probes again, one line is logged", async () => {
      const logger = mockServices.logger.mock();
      const { probe, pending } = controlledProbe();
      const cache = new ReachabilityCache({ probe, now, logger });

      cache.get(URL_A);
      pending[0].resolve(inconclusive(now()));
      await settle();

      expect(cache.get(URL_A)).toEqual({ reachable: 'unknown' });
      // That ask started another probe, because nothing was cached.
      expect(probe).toHaveBeenCalledTimes(2);
      expect(logger.info).toHaveBeenCalledTimes(1);
      expect(logger.info).toHaveBeenCalledWith(
        `Endpoint probe inconclusive: ${URL_A} (${REASON}); probing again on the next request`,
      );

      pending[1].resolve({ reachable: true, checkedAt: now() });
      await settle();

      expect(cache.get(URL_A)).toEqual({ reachable: true, checkedAt: now() });
      expect(logger.info).toHaveBeenLastCalledWith(
        `Endpoint reachable: ${URL_A}`,
      );
    });

    it('keeps serving the previous answer, which stays stale so the next ask probes again', async () => {
      const { probe, pending } = controlledProbe();
      const cache = new ReachabilityCache({ probe, now });

      const first = cache.refresh(URL_A);
      pending[0].resolve({ reachable: true, checkedAt: now() });
      await first;
      const firstCheckedAt = now();

      clock += DEFAULT_REACHABILITY_TTL_MS;
      expect(cache.get(URL_A)).toEqual({
        reachable: true,
        checkedAt: firstCheckedAt,
      });
      pending[1].resolve(inconclusive(now()));
      await settle();

      expect(cache.get(URL_A)).toEqual({
        reachable: true,
        checkedAt: firstCheckedAt,
      });
      expect(probe).toHaveBeenCalledTimes(3);
    });

    it('is handed to a caller awaiting the refresh', async () => {
      const probe = jest.fn(async () => inconclusive(now()));
      const cache = new ReachabilityCache({ probe, now });

      await expect(cache.refresh(URL_A)).resolves.toEqual(inconclusive(now()));
      expect(cache.get(URL_A).reachable).toBe('unknown');
    });
  });

  describe('logging', () => {
    it('logs one INFO line per state change and nothing per request', async () => {
      const logger = mockServices.logger.mock();
      const answers: EndpointProbeResult[] = [
        { reachable: true, checkedAt: 1 },
        { reachable: true, checkedAt: 2 },
        {
          reachable: false,
          reason: 'connection refused (ECONNREFUSED)',
          checkedAt: 3,
        },
        {
          reachable: false,
          reason: 'connection refused (ECONNREFUSED)',
          checkedAt: 4,
        },
        { reachable: true, checkedAt: 5 },
      ];
      const cache = new ReachabilityCache({
        probe: async () => answers.shift()!,
        logger,
        now,
      });

      for (let i = 0; i < 5; i += 1) {
        // `refresh` forces a probe; the answer stays fresh, so the requests in
        // between hit the cache and must not log (or probe).
        await cache.refresh(URL_A);
        cache.get(URL_A);
        cache.get(URL_A);
      }

      expect(logger.info).toHaveBeenCalledTimes(3);
      expect(logger.info).toHaveBeenNthCalledWith(
        1,
        `Endpoint reachable: ${URL_A}`,
      );
      expect(logger.info).toHaveBeenNthCalledWith(
        2,
        `Endpoint not reachable from this portal: ${URL_A} (connection refused (ECONNREFUSED))`,
      );
      expect(logger.info).toHaveBeenNthCalledWith(
        3,
        `Endpoint reachable: ${URL_A}`,
      );
      expect(logger.warn).not.toHaveBeenCalled();
      expect(logger.error).not.toHaveBeenCalled();
    });

    it('logs a changed reason even when the endpoint stays unreachable', async () => {
      const logger = mockServices.logger.mock();
      const answers: EndpointProbeResult[] = [
        { reachable: false, reason: 'no answer within 3000 ms', checkedAt: 1 },
        { reachable: false, reason: 'no answer within 3000 ms', checkedAt: 2 },
        {
          reachable: false,
          reason: 'DNS lookup failed (ENOTFOUND)',
          checkedAt: 3,
        },
      ];
      const cache = new ReachabilityCache({
        probe: async () => answers.shift()!,
        logger,
        now,
      });

      await cache.refresh(URL_A);
      await cache.refresh(URL_A);
      await cache.refresh(URL_A);

      expect(logger.info).toHaveBeenCalledTimes(2);
    });
  });
});

describe('reachabilityFields', () => {
  it('emits reason only when there is one', () => {
    expect(reachabilityFields({ reachable: 'unknown' })).toEqual({
      reachable: 'unknown',
    });
    expect(reachabilityFields({ reachable: true, checkedAt: 5 })).toEqual({
      reachable: true,
    });
    expect(
      reachabilityFields({
        reachable: false,
        reason: 'connection refused (ECONNREFUSED)',
        checkedAt: 5,
      }),
    ).toEqual({
      reachable: false,
      reason: 'connection refused (ECONNREFUSED)',
    });
  });
});
