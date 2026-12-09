import { useEffect, useMemo, useState } from 'react';
import {
  configApiRef,
  errorApiRef,
  useApi,
  SessionState,
} from '@backstage/core-plugin-api';
import { gsAuthProvidersApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { clusterAccessStatusApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { useMutedInstallations } from '@giantswarm/backstage-plugin-gs-react';
import { QueryClientProvider } from '../QueryClientProvider';
import { partitionAccess } from './partitionAccess';
import { useBrowserProbe } from './useBrowserProbe';
import { useApplyServerAccess, useServerAccess } from './useServerAccess';

/**
 * Headless component that establishes cluster access for every
 * broker-covered installation, regardless of which page the user is on, and
 * keeps the sidebar's cluster access status current. Renders nothing.
 *
 * The backend checks the person's access to every installation it can read
 * as them in one request (`GET /api/gs/installations/access`); the browser
 * probes the ones it leaves out, and all of them when
 * `gs.clusterAccess.readOnServer` is false or the backend cannot answer.
 * Only broker-covered installations are checked, so this never triggers a
 * per-cluster login popup.
 *
 * Non-broker installations (per-cluster OIDC popup logins) can't be checked
 * for the same reason, so they are instead surfaced by mirroring their auth
 * session state: they appear while the user is signed in and drop off on
 * sign-out.
 */
export function ClusterAccessConnector() {
  return (
    <QueryClientProvider>
      <ClusterAccess />
    </QueryClientProvider>
  );
}

function ClusterAccess() {
  const configApi = useApi(configApiRef);
  const authProvidersApi = useApi(gsAuthProvidersApiRef);
  const statusApi = useApi(clusterAccessStatusApiRef);
  const errorApi = useApi(errorApiRef);

  // Track the user's muted set reactively so muting/unmuting re-runs the
  // effects (a muted installation must stop being checked and drop off the
  // status set; unmuting must resume checking). `useMutedInstallations`
  // returns a stable reference that only changes when the contents change.
  const muted = useMutedInstallations();

  // The broker-covered set and per-installation auth APIs are only known once
  // the installations config has loaded (post sign-in) and the lazy auth-
  // provider init has run. Gate the probe effects on that so they read a
  // populated set rather than an empty one at boot.
  const [authProvidersReady, setAuthProvidersReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    authProvidersApi.ensureInitialized().then(
      () => {
        if (!cancelled) {
          setAuthProvidersReady(true);
        }
      },
      error => {
        // Do not swallow the failure: `authProvidersReady` stays false and the
        // widget renders empty, which is indistinguishable from "no clusters"
        // unless we report why the readiness gate never opened.
        errorApi.post(error as Error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [authProvidersApi, errorApi]);

  const installations = useMemo(() => {
    if (!authProvidersReady) {
      return [];
    }
    const mutedSet = new Set(muted);
    return authProvidersApi
      .getBrokerCoveredInstallations()
      .filter(installation => !mutedSet.has(installation));
  }, [authProvidersApi, authProvidersReady, muted]);

  useEffect(() => {
    // Drop any muted installation from the status set -- it may have been
    // checked and recorded before being muted, and it must not linger in the
    // widget as healthy/degraded once switched off.
    for (const installation of muted) {
      statusApi.remove(installation);
    }
    // Seed the sidebar so it lists every covered installation immediately,
    // before any answer -- but only installations not already tracked, so a
    // mute/unmute does not reset resolved installations to grey.
    const tracked = new Set(
      statusApi.getSnapshot().map(entry => entry.installation),
    );
    for (const installation of installations) {
      if (!tracked.has(installation)) {
        statusApi.recordConnecting(installation);
      }
    }
  }, [statusApi, muted, installations]);

  const readOnServer =
    configApi.getOptionalBoolean('gs.clusterAccess.readOnServer') ?? true;
  const serverAccess = useServerAccess(
    readOnServer && installations.length > 0,
  );
  const sources = useMemo(
    () => partitionAccess(installations, serverAccess),
    [installations, serverAccess],
  );
  useApplyServerAccess(
    sources.server,
    serverAccess.kind === 'answered' ? serverAccess.response : undefined,
  );
  useBrowserProbe(sources.browser);

  // Non-broker installations can't be probed proactively: a proxy call on one
  // without a live session would pop up a per-cluster login. So instead of
  // probing apiserver health, we mirror their auth session state -- an
  // installation the user is signed in to shows up as accessible and drops off
  // the widget when signed out. This is the "different logic" from the broker
  // path above, which probes real apiserver health.
  useEffect(() => {
    if (!authProvidersReady) {
      return undefined;
    }
    const mutedSet = new Set(muted);
    // A muted non-broker installation must also drop off the status set.
    for (const installation of muted) {
      statusApi.remove(installation);
    }

    const kubernetesAuthApis = authProvidersApi.getKubernetesAuthApis();
    const brokerCovered = new Set(
      authProvidersApi.getBrokerCoveredInstallations(),
    );
    // getProviders() already excludes broker-covered installations; the
    // kubernetesAuthApis check drops MCP providers, the brokerCovered guard is
    // belt-and-suspenders so the two paths never both own an installation, and
    // muted installations are switched off app-wide.
    const nonBrokerProviders = authProvidersApi
      .getProviders()
      .filter(
        provider =>
          Boolean(kubernetesAuthApis[provider.providerName]) &&
          !brokerCovered.has(provider.installationName) &&
          !mutedSet.has(provider.installationName),
      );

    const subscriptions = nonBrokerProviders.map(provider =>
      kubernetesAuthApis[provider.providerName]
        .sessionState$()
        .subscribe(sessionState => {
          if (sessionState === SessionState.SignedIn) {
            statusApi.recordHealthy(provider.installationName);
          } else {
            // SignedOut -- no live session, so it is no longer accessed.
            statusApi.remove(provider.installationName);
          }
        }),
    );

    return () => {
      subscriptions.forEach(subscription => subscription.unsubscribe());
    };
  }, [authProvidersApi, statusApi, muted, authProvidersReady]);

  return null;
}
