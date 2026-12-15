import { useEffect } from 'react';
import { configApiRef, useApi, SessionState } from '@backstage/core-plugin-api';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { isSessionExpiredError } from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  gsAuthProvidersApiRef,
  clusterAccessStatusApiRef,
} from '@giantswarm/backstage-plugin-gs-react';
import { ClusterTokenError } from '../../apis/auth/DefaultAuthConnector';
import { getOIDCScopes } from '../../apis/auth/scopes';
import { KubernetesClient } from '../../apis/kubernetes';

function assertNever(value: never): never {
  throw new Error(`Unhandled probe outcome: ${JSON.stringify(value)}`);
}

/**
 * Cheap, broadly-authorized apiserver endpoint used as a liveness probe. It is
 * served to any authenticated request, so a 2xx means both the broker token
 * mint and the apiserver round-trip succeeded.
 */
const HEALTH_PROBE_PATH = '/version';

/**
 * Per-probe timeout, deliberately shorter than the default proxy timeout (~10s).
 * The warm-up probes the whole fleet, so an unreachable cluster must release its
 * concurrency slot instead of holding it for the full default and dominating the
 * tail. Kept at 5s rather than lower because a too-tight budget flagged
 * slow-but-healthy clusters as `degraded` during load spikes; a genuinely
 * unreachable cluster still recovers its slot well before the default, and a
 * transiently slow one recovers via the retry/backoff loop and refresh interval.
 */
const PROBE_TIMEOUT_MS = 5000;

/**
 * Re-probe interval. Keeps the sidebar live (a recovered or newly-broken
 * cluster updates without visiting the clusters page) and keeps broker tokens
 * warm. Cheap because the proxy bounds concurrency.
 */
const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

const MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 1000;

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function describeProbeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/timed out/i.test(message)) {
    return 'API unreachable (timeout)';
  }
  return message || 'Cluster access failed';
}

function describeHttpError(status: number): string {
  if (status === 401 || status === 403) {
    return 'Access forbidden';
  }
  if (status === 404) {
    return 'API not found';
  }
  return `API request failed (${status})`;
}

/**
 * What to do with a single probe result. `skip` means another layer (the
 * cluster token provider) already recorded the precise state and we must not
 * overwrite it.
 */
export type ProbeOutcome =
  | { kind: 'healthy' }
  | { kind: 'degraded'; reason: string }
  | { kind: 'retry' }
  | { kind: 'skip' };

/** Maps a probe HTTP response to an outcome. 5xx is retried while attempts remain. */
export function classifyProbeResponse(
  response: Pick<Response, 'ok' | 'status'>,
  attempt: number,
  maxRetries: number,
): ProbeOutcome {
  if (response.ok) {
    return { kind: 'healthy' };
  }
  if (response.status >= 500 && attempt < maxRetries) {
    return { kind: 'retry' };
  }
  return { kind: 'degraded', reason: describeHttpError(response.status) };
}

/**
 * Maps a thrown probe error to an outcome. A token that could not be had is
 * skipped and never retried: either a broker mint failure (`ClusterTokenError`)
 * or the session-expired error the optional token path ends with when the mint
 * failed. The cluster token provider already recorded its precise state, and a
 * retry would only send the same failing refresh again. Transient apiserver and
 * network errors are retried while attempts remain.
 */
export function classifyProbeError(
  error: unknown,
  attempt: number,
  maxRetries: number,
): ProbeOutcome {
  if (error instanceof ClusterTokenError || isSessionExpiredError(error)) {
    return { kind: 'skip' };
  }
  if (attempt < maxRetries) {
    return { kind: 'retry' };
  }
  return { kind: 'degraded', reason: describeProbeError(error) };
}

/**
 * Probes each of `installations` from the browser: a cluster token minted
 * through the broker and an authenticated `/version` through the Kubernetes
 * proxy, once now and again on a slow interval, with the results written to
 * the cluster access status. A tick whose main session is gone probes
 * nothing until the person signs in again; a hidden tab skips its ticks and
 * probes once when shown again. Used where the backend's fleet
 * access answer does not cover an installation.
 */
export function useBrowserProbe(installations: readonly string[]) {
  const kubernetesApi = useApi(kubernetesApiRef);
  const authProvidersApi = useApi(gsAuthProvidersApiRef);
  const statusApi = useApi(clusterAccessStatusApiRef);
  const configApi = useApi(configApiRef);
  // The list's contents, not its identity, decide whether the probes restart.
  const installationsKey = installations.join('\n');

  useEffect(() => {
    if (installationsKey === '') {
      return undefined;
    }
    const probed = installationsKey.split('\n');
    let cancelled = false;
    // Installations with a probe loop (including its retry backoff) still
    // running, so a refresh tick never stacks a second loop on the same one.
    const inFlight = new Set<string>();

    const apply = (installation: string, outcome: ProbeOutcome): boolean => {
      switch (outcome.kind) {
        case 'healthy':
          statusApi.recordHealthy(installation);
          return true;
        case 'degraded':
          statusApi.recordDegraded(installation, outcome.reason);
          return true;
        case 'skip':
          return true;
        case 'retry':
          return false;
        default:
          return assertNever(outcome);
      }
    };

    const probe = async (installation: string) => {
      if (inFlight.has(installation)) {
        return;
      }
      inFlight.add(installation);
      try {
        for (let attempt = 0; ; attempt++) {
          if (cancelled) {
            return;
          }
          let outcome: ProbeOutcome;
          try {
            // Background warm-up: yields to foreground page reads and uses a
            // short timeout so an unreachable cluster does not hold a slot.
            const response = await kubernetesApi.proxy({
              clusterName: installation,
              path: HEALTH_PROBE_PATH,
              background: true,
              timeoutMs: PROBE_TIMEOUT_MS,
            } as Parameters<KubernetesClient['proxy']>[0]);
            outcome = classifyProbeResponse(response, attempt, MAX_RETRIES);
          } catch (error) {
            outcome = classifyProbeError(error, attempt, MAX_RETRIES);
          }
          if (cancelled) {
            return;
          }
          // A retry with capped backoff is what lets an initial-storm timeout
          // resolve on its own instead of sticking as degraded.
          if (!apply(installation, outcome)) {
            await delay(RETRY_BASE_DELAY_MS * 2 ** attempt);
            continue;
          }
          return;
        }
      } finally {
        inFlight.delete(installation);
      }
    };

    const connectAll = () => {
      probed.forEach(installation => {
        probe(installation);
      });
    };

    // A refresh tick first asks the main session once, silently. Without it
    // every installation's mint would refresh the dead session on its own,
    // a burst per tick for as long as the tab stays open; with it a tab whose
    // session is gone sends one refresh per tick and probes nothing.
    const mainAuthApi = authProvidersApi.getMainAuthApi();
    let paused = false;
    // A hidden tab skips its ticks and catches up once when shown again: no
    // one reads the sidebar meanwhile, and each tick costs a session refresh
    // and a cluster token per installation.
    let missedWhileHidden = false;
    const tick = async () => {
      if (document.visibilityState === 'hidden') {
        missedWhileHidden = true;
        return;
      }
      let accessToken: string | undefined;
      try {
        // getIdToken only requires openid; a cached session may lack the
        // configured scopes the Kubernetes providers request when refreshing.
        accessToken = await mainAuthApi.getAccessToken(
          getOIDCScopes(configApi),
          {
            optional: true,
          },
        );
      } catch {
        accessToken = undefined;
      }
      if (cancelled) {
        return;
      }
      paused = !accessToken;
      if (!paused) {
        connectAll();
      }
    };

    // A sign-in resumes the probes at once instead of at the next tick.
    const sessionSubscription = mainAuthApi
      .sessionState$()
      .subscribe(sessionState => {
        if (paused && sessionState === SessionState.SignedIn) {
          paused = false;
          void tick();
        }
      });

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && missedWhileHidden) {
        missedWhileHidden = false;
        void tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    void tick();
    const interval = setInterval(() => {
      void tick();
    }, REFRESH_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      sessionSubscription.unsubscribe();
    };
  }, [kubernetesApi, authProvidersApi, statusApi, configApi, installationsKey]);
}
