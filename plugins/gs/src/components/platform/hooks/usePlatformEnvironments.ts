import { useMemo } from 'react';
import { AGENT_MANAGER_SERVER } from '@giantswarm/backstage-plugin-gs-common';
import {
  type InstallationConfig,
  type InstallationInventoryEntry,
  useInstallationInventory,
  useInstallations,
} from '@giantswarm/backstage-plugin-gs-react';
import {
  isMusterTokenMintError,
  isPortalSessionRefusal,
  type MusterServerAvailability,
  useMusterServerAvailability,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  useManagementClusterVersions,
  type VersionCell,
} from '../../catalog/InstallationsPage/useManagementClusterVersionColumns';

/**
 * Whether the Agent Platform can be used on an environment from this portal,
 * as the person: whether its muster lists agent-manager, the same read the
 * agent pages take to decide where agents can be created.
 *
 * - `available`: muster lists agent-manager.
 * - `notAvailable`: muster answered without it, the installation runs no
 *   muster (the installation inventory's `/apis` probe), or the portal has
 *   no muster address for it.
 * - `notFromPortal`: the Agent Platform is there, but this portal reaches it
 *   only under a shared identity (no per-user sign-in), or the portal has no
 *   muster plugin at all.
 * - `unknown`: the read failed; `reason` is short, `detail` the error's text.
 */
export type AgentPlatformStatus =
  | { state: 'loading' }
  | { state: 'available' }
  | { state: 'notAvailable' }
  | { state: 'notFromPortal' }
  | { state: 'unknown'; reason: string; detail?: string };

/** One environment: an entry of `gs.installations`, with its live reads. */
export type PlatformEnvironment = {
  name: string;
  /** The providers, as the portal names them ("AWS", "Azure"). */
  providers: string[];
  region?: string;
  baseDomain?: string;
  /** `https://grafana.<name>.<baseDomain>`, where the base domain is known. */
  grafanaUrl?: string;
  /** The Kubernetes version of its management cluster, read as the person. */
  kubernetes: VersionCell;
  agentPlatform: AgentPlatformStatus;
};

export type PlatformEnvironments = {
  /** In the order of `gs.installations`. */
  environments: PlatformEnvironment[];
  /** The installations config has not loaded yet. */
  isLoading: boolean;
};

/** The Grafana an installation serves its customers, by Giant Swarm's pattern. */
export function grafanaUrlOf(
  name: string,
  baseDomain: string | undefined,
): string | undefined {
  return baseDomain ? `https://grafana.${name}.${baseDomain}` : undefined;
}

/** A failed read's short reason, in the words of the Installations page. */
export function readFailureReason(error: Error | undefined): string {
  if (!error) {
    return 'Not reachable from this portal';
  }
  const status = (error as { status?: unknown }).status;
  // The gs plugin's names for a lapsed sign-in, and muster-react's: the
  // portal refused the session (`PortalSessionEndedError` and the backends'
  // refusals it stands for), or the installation's token could not be minted
  // because the portal session is gone. A mint that failed for any other
  // reason (the broker unreachable) is no sign-in matter, as muster-react's
  // sign-in prompts read it, and stays a failed read.
  if (
    error.name === 'RejectedError' ||
    error.name === 'PortalSessionExpiredError' ||
    error.name === 'AuthenticationError' ||
    isPortalSessionRefusal(error) ||
    (isMusterTokenMintError(error) && error.reason === 'session-expired') ||
    status === 401
  ) {
    return 'Not signed in';
  }
  if (error.name === 'TimeoutError' || /timed out/i.test(error.message)) {
    return 'Timed out';
  }
  if (error.name === 'ForbiddenError' || status === 403) {
    return 'Access forbidden';
  }
  if (status === 503) {
    return 'Not reachable from this portal';
  }
  return 'Read failed';
}

/** One installation's Agent Platform status, from the reads below. */
export function agentPlatformStatusOf(
  name: string,
  availability: MusterServerAvailability,
  inventoryEntry: InstallationInventoryEntry | undefined,
): AgentPlatformStatus {
  if (availability.isUnavailable) {
    return { state: 'notFromPortal' };
  }
  // The API server says the installation runs no muster: muster-backend
  // derives an address for it anyway, so the list would only fail.
  if (
    inventoryEntry?.probe === 'answered' &&
    !inventoryEntry.components.muster
  ) {
    return { state: 'notAvailable' };
  }
  switch (availability.presenceOf(name)) {
    case 'available':
      return { state: 'available' };
    case 'missing':
      return { state: 'notAvailable' };
    case 'sharedIdentity':
      return { state: 'notFromPortal' };
    case 'unknown':
    default: {
      if (!availability.failedOf(name)) {
        return { state: 'loading' };
      }
      const error = availability.errorOf(name);
      return {
        state: 'unknown',
        reason: readFailureReason(error),
        detail: error?.message,
      };
    }
  }
}

/**
 * The infrastructure each provider of `gs.installations` runs on, in the
 * words a customer knows: the Cluster API provider names (`capa`) are Giant
 * Swarm's own. Any other value shows as configured.
 */
const PROVIDER_NAMES: Record<string, string> = {
  capa: 'AWS',
  aws: 'AWS',
  eks: 'AWS',
  capz: 'Azure',
  azure: 'Azure',
  capv: 'vSphere',
  vsphere: 'vSphere',
  capvcd: 'Cloud Director',
  'cloud-director': 'Cloud Director',
  vcd: 'Cloud Director',
};

/** An installation's providers, named for customers, each once. */
export function providersOf(installation: InstallationConfig): string[] {
  const names = (installation.providers ?? []).map(
    provider => PROVIDER_NAMES[provider.toLowerCase()] ?? provider,
  );
  return [...new Set(names)];
}

/** Read, but answered for neither the backend nor the browser. */
const NOT_CONNECTED: VersionCell = {
  state: 'absent',
  reason: 'This portal is not connected to the installation',
};

/**
 * The environments this portal knows (`gs.installations`, never the
 * catalog), each with its management cluster's Kubernetes version and
 * whether the Agent Platform is available there, both read live as the
 * signed-in person. An installation the person cannot reach is still listed,
 * its reads saying why they failed. Mount under a react-query client.
 */
export function usePlatformEnvironments(): PlatformEnvironments {
  const { installations, isLoading } = useInstallations();
  const names = useMemo(
    () => installations.map(({ name }) => name),
    [installations],
  );
  // No release: customers cannot read the management cluster's `Cluster`.
  const versions = useManagementClusterVersions({ withRelease: false });
  const availability = useMusterServerAvailability(AGENT_MANAGER_SERVER, names);
  const { entries } = useInstallationInventory('muster');

  const environments = useMemo(
    () =>
      installations.map(installation => ({
        name: installation.name,
        providers: providersOf(installation),
        region: installation.region,
        baseDomain: installation.baseDomain,
        grafanaUrl: grafanaUrlOf(installation.name, installation.baseDomain),
        kubernetes: versions[installation.name]?.kubernetes ?? NOT_CONNECTED,
        agentPlatform: agentPlatformStatusOf(
          installation.name,
          availability,
          entries.find(entry => entry.installation === installation.name),
        ),
      })),
    [installations, versions, availability, entries],
  );

  return { environments, isLoading };
}
