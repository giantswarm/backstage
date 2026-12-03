import { useEffect, useMemo, useRef } from 'react';
import { useMimirQuery } from '@giantswarm/backstage-plugin-gs';
import { useAgents } from '../components/AgentsDataProvider';
import { UNKNOWN_AGENT_LABEL } from '../lib/llmUsage';
import { organizationsSeenQueryFor } from '../lib/llmUsageQueries';
import type { OrganizationDirectory } from '../lib/organizations';
import { tenantKindOf, tenantOf } from '../lib/tenants';
import {
  chargedNamespaces,
  publicNamespacesOf,
} from '../lib/usageOrganization';
import { useOrganizationDirectory } from '../components/OrganizationDirectoryProvider';
import type { UsageWindow } from '../lib/usageWindow';

export type UsageOrganizationsView = {
  /**
   * The namespaces the Organization scope offers, the platform tenant first,
   * then the organizations by name, then any other namespace. Empty while
   * nothing is known.
   */
  namespaces: string[];
  isLoading: boolean;
};

/** Platform first, then organizations, then other namespaces; by name within. */
const KIND_ORDER = { platform: 0, organization: 1, namespace: 2 } as const;

/**
 * `namespaces` in that order, by the name the Organization select shows. Each
 * namespace's kind and name are worked out once, not per comparison.
 */
function sortNamespaces(
  namespaces: Iterable<string>,
  directory: OrganizationDirectory,
  platform: string | undefined,
): string[] {
  return [...namespaces]
    .map(namespace => ({
      namespace,
      order: KIND_ORDER[tenantKindOf(namespace, directory, platform)],
      label: tenantOf(namespace, directory, platform),
    }))
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
    .map(({ namespace }) => namespace);
}

/**
 * The organizations the Usage screen's Organization scope can narrow to, on
 * one installation: every namespace the gateway attributed calls to in the
 * window (one small query, never itself narrowed, so a removed organization
 * whose spend is still in the window stays an option) plus every namespace
 * the roster's agents run in (so an organization with agents and no calls yet
 * is one too). Unattributed traffic is no scope: it has no namespace.
 *
 * The roster is the Agents provider's, already loaded for the by-agent
 * tables, so the second half costs nothing.
 *
 * An organization's public namespace is no option of its own: it is one of
 * the organization's two lines, which the organization's option covers
 * (`usageLinesOf`). Only where the installation's `list_organizations` names
 * it as the organization's `publicNamespace`; any other namespace stays an
 * option as it is.
 */
export function useUsageOrganizations(
  installation: string | undefined,
  window: UsageWindow,
): UsageOrganizationsView {
  const seen = useMimirQuery({
    installationName: installation ?? '',
    query: organizationsSeenQueryFor(
      window.kind === 'month' ? { month: window.month } : { days: window.days },
    ),
    enabled: Boolean(installation),
    // In a month still being written the query re-keys with the clock every
    // five minutes (`usageWindowSpec`): hold the options across that, so the
    // control neither empties nor vanishes for a round trip.
    keepPreviousAnswer: true,
  });
  const { rows: agents, isLoading: isLoadingAgents } = useAgents();
  const { directory, platformNamespaceOf, organizationsOf, isLoadingOf } =
    useOrganizationDirectory();
  // The platform's namespace on the installation, as its `get_info` names it.
  const platform = installation ? platformNamespaceOf(installation) : undefined;
  const listing = installation ? organizationsOf(installation) : undefined;
  const charged = useMemo(
    () => chargedNamespaces(publicNamespacesOf(listing)),
    [listing],
  );

  // The hold is for the clock alone. A list held across a change of
  // installation or window is another scope's, and an organization picked
  // from it may not exist here; it counts as no answer, as before the hold.
  const scope = `${installation ?? ''}\n${window.kind === 'month' ? window.month : `${window.days}d`}`;
  const answeredScope = useRef(scope);
  useEffect(() => {
    if (!seen.isPlaceholderData && seen.data !== undefined) {
      answeredScope.current = scope;
    }
  }, [seen.isPlaceholderData, seen.data, scope]);
  const heldFromAnotherScope =
    seen.isPlaceholderData && answeredScope.current !== scope;

  // While the installation's organizations are read, which public namespace
  // is whose is unknown: no option is offered that would then fold into its
  // organization.
  const organizationsUndecided =
    installation !== undefined && isLoadingOf(installation);
  const seenResult =
    heldFromAnotherScope || organizationsUndecided
      ? undefined
      : seen.data?.data?.result;
  const namespaces = useMemo(() => {
    const set = new Set<string>();
    // A public namespace offers its organization.
    const add = (namespace: string) =>
      set.add(charged.get(namespace) ?? namespace);
    for (const sample of seenResult ?? []) {
      const namespace = sample.metric?.agent_namespace ?? '';
      if (namespace !== '' && namespace !== UNKNOWN_AGENT_LABEL) {
        add(namespace);
      }
    }
    // The roster is every installation's; only this installation's agents
    // run in this page's organizations, and without one there is none.
    if (installation !== undefined && !organizationsUndecided) {
      for (const agent of agents) {
        if (agent.installation === installation) {
          add(agent.namespace);
        }
      }
    }
    return sortNamespaces(set, directory, platform);
  }, [
    seenResult,
    agents,
    installation,
    organizationsUndecided,
    directory,
    platform,
    charged,
  ]);

  return {
    namespaces,
    isLoading:
      Boolean(installation) &&
      (seen.isLoading ||
        heldFromAnotherScope ||
        organizationsUndecided ||
        isLoadingAgents),
  };
}
