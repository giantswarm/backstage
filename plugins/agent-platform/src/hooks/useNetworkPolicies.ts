import { useCallback, useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';
import { PLATFORM_OWNER_KEY } from '@giantswarm/backstage-plugin-gs-common';
import { PLATFORM_OWNER_LABEL } from '@giantswarm/backstage-plugin-muster-react';
import {
  isAwaitingData,
  tableRowId,
} from '@giantswarm/backstage-plugin-ui-react';

import { useOrganizationDirectory } from '../components/OrganizationDirectoryProvider';
import { areChangesOff } from '../components/OrganizationPage/OrganizationStatusAlert';
import {
  EGRESS_POLICIES_CAPABILITY,
  type AgentManagerEgressPolicy,
} from '../lib/agentManager';
import type { OrganizationNamespace } from '../lib/organizations';
import { musterAgentManagerEgressPoliciesQueryKey } from '../lib/queryKeys';
import {
  agentManagerInfoQuery,
  useAgentManagerClients,
} from './useAgentManager';
import { classifyReadFailure } from './useAgentManagerAgent';
import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';

/**
 * A namespace whose network policies the list reads: the platform's, an
 * organization's own, or an organization's public namespace.
 */
export type NetworkPolicySource = {
  installation: string;
  namespace: string;
  kind: 'platform' | 'organization' | 'public';
  /**
   * The Owner filter's key: the namespace, or muster's platform key for the
   * platform's.
   */
  owner: string;
  /** The owner as the person reads it: Platform, or the organization's name. */
  ownerName: string;
  organization?: OrganizationNamespace & { public?: true };
  /**
   * The organization is Pending erase or Erasing: nothing of it is changed
   * any more.
   */
  changesOff?: boolean;
};

/** One network policy (a kagent EgressPolicy) where it was read. */
export type NetworkPolicyRow = AgentManagerEgressPolicy & {
  id: string;
  installation: string;
  source: NetworkPolicySource;
};

/** A namespace whose policies could not be read, and why. */
export type NetworkPolicyReadFailure = {
  source: NetworkPolicySource;
  message: string;
};

/**
 * An installation whose policies are not all known, and why: nothing could
 * be read there (`installation`), or its organizations could not be listed
 * while the platform's policies were read (`organizations`).
 */
export type NetworkPolicyInstallationFailure = {
  installation: string;
  message: string;
  what: 'installation' | 'organizations';
};

export type NetworkPoliciesState = {
  /** Every policy read so far, by owner and name. */
  rows: NetworkPolicyRow[];
  sources: NetworkPolicySource[];
  /** A read is still out: its installation's or namespace's rows may follow. */
  isLoading: boolean;
  /** The namespaces whose read failed: the rest are listed. */
  failures: NetworkPolicyReadFailure[];
  /**
   * The installations whose agent-manager or organizations could not be
   * read, so none of their policies is known.
   */
  installationFailures: NetworkPolicyInstallationFailure[];
  /**
   * The installations whose agent-manager does not announce the
   * `egressPolicies` capability: it serves no network policies there.
   */
  unsupportedInstallations: string[];
  /** The installations whose policies are read. */
  supportedInstallations: string[];
  /** Reads again what failed. */
  recheck: () => void;
};

/**
 * The network policies (kagent EgressPolicies) the person can read on
 * `installations`, through agent-manager's `list_egress_policies` as the
 * person, one call per namespace: agent-manager lists one namespace at a
 * time. The namespaces are the platform's (`get_info`'s
 * `namespaces.default`) and, for each organization `list_organizations`
 * lists the person in, its own and its public namespace. Asked only where
 * agent-manager announces the `egressPolicies` capability. Inside an
 * `OrganizationDirectoryProvider`; the reads share their cache with the New
 * agent form's picker.
 */
export function useNetworkPolicies(
  installations: readonly string[],
  { membersOnly = false }: { membersOnly?: boolean } = {},
): NetworkPoliciesState {
  const musterApi = useMusterPluginApi();
  const clientOf = useAgentManagerClients();
  const { organizationsOf, failureOf, isLoadingOf, recheck } =
    useOrganizationDirectory();

  const infos = useQueries({
    queries: installations.map(installation => ({
      ...agentManagerInfoQuery(musterApi, installation),
      enabled: Boolean(clientOf),
    })),
  });

  const supportedInstallations: string[] = [];
  const unsupportedInstallations: string[] = [];
  const installationFailures: NetworkPolicyInstallationFailure[] = [];
  const sources: NetworkPolicySource[] = [];
  let isLoading = false;
  installations.forEach((installation, index) => {
    const info = infos[index];
    if (info.error) {
      installationFailures.push({
        installation,
        message: classifyReadFailure(info.error).message,
        what: 'installation',
      });
      return;
    }
    if (!info.data) {
      isLoading ||= isAwaitingData(info);
      return;
    }
    if (info.data.capabilities?.[EGRESS_POLICIES_CAPABILITY] !== true) {
      unsupportedInstallations.push(installation);
      return;
    }
    supportedInstallations.push(installation);
    const platform = info.data.namespaces?.default;
    if (platform) {
      sources.push({
        installation,
        namespace: platform,
        kind: 'platform',
        owner: PLATFORM_OWNER_KEY,
        ownerName: PLATFORM_OWNER_LABEL,
      });
    }
    const listing = organizationsOf(installation);
    if (!listing) {
      const failure = failureOf(installation);
      if (failure) {
        installationFailures.push({
          installation,
          message: failure,
          what: platform ? 'organizations' : 'installation',
        });
      } else {
        isLoading ||= isLoadingOf(installation);
      }
      return;
    }
    for (const organization of listing.organizations) {
      if (membersOnly && !organization.permissions?.member) {
        continue;
      }
      const ownerName = organization.displayName || organization.name;
      if (organization.namespace) {
        sources.push({
          installation,
          namespace: organization.namespace,
          kind: 'organization',
          owner: organization.namespace,
          ownerName,
          organization: {
            namespace: organization.namespace,
            organization: organization.name,
          },
          changesOff: areChangesOff(organization),
        });
      }
      if (organization.publicNamespace) {
        sources.push({
          installation,
          namespace: organization.publicNamespace,
          kind: 'public',
          owner: organization.publicNamespace,
          ownerName,
          organization: {
            namespace: organization.publicNamespace,
            organization: organization.name,
            public: true,
          },
          changesOff: areChangesOff(organization),
        });
      }
    }
  });

  const reads = useQueries({
    queries: sources.map(source => ({
      queryKey: musterAgentManagerEgressPoliciesQueryKey(
        source.installation,
        source.namespace,
      ),
      queryFn: () =>
        clientOf!(source.installation).listEgressPolicies(source.namespace),
      enabled: Boolean(clientOf),
      retry: false,
      staleTime: 60_000,
    })),
  });

  const failures: NetworkPolicyReadFailure[] = [];
  const unsorted: NetworkPolicyRow[] = [];
  sources.forEach((source, index) => {
    const read = reads[index];
    if (read.error) {
      failures.push({
        source,
        message: classifyReadFailure(read.error).message,
      });
      return;
    }
    if (!read.data) {
      isLoading ||= isAwaitingData(read);
      return;
    }
    for (const policy of read.data) {
      unsorted.push({
        ...policy,
        id: tableRowId(
          'network-policy',
          `${source.installation}/${source.namespace}/${policy.name}`,
        ),
        installation: source.installation,
        source,
      });
    }
  });

  // Each render makes the rows afresh: the list keeps them while what was
  // read is the same.
  const rowsKey = JSON.stringify(unsorted);
  const rows = useMemo(
    () =>
      (JSON.parse(rowsKey) as NetworkPolicyRow[]).sort(
        (a, b) =>
          a.source.ownerName.localeCompare(b.source.ownerName) ||
          a.name.localeCompare(b.name) ||
          a.installation.localeCompare(b.installation),
      ),
    [rowsKey],
  );

  const failedInfos = infos.filter(info => info.error);
  const failedReads = reads.filter(read => read.error);
  const failedListings = installations.filter(installation =>
    failureOf(installation),
  );
  const recheckAll = useCallback(() => {
    failedInfos.forEach(info => info.refetch());
    failedReads.forEach(read => read.refetch());
    failedListings.forEach(installation => void recheck(installation));
  }, [failedInfos, failedReads, failedListings, recheck]);

  return {
    rows,
    sources,
    isLoading,
    failures,
    installationFailures,
    unsupportedInstallations,
    supportedInstallations,
    recheck: recheckAll,
  };
}
