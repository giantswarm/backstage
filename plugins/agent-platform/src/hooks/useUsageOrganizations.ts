import { useEffect, useMemo, useRef } from 'react';
import {
  useMimirQuery,
  type UsageWindow,
} from '@giantswarm/backstage-plugin-gs-react';
import { useAgents } from '../components/AgentsDataProvider';
import { useUsageRecordingCoverage } from './useUsageRecordingCoverage';
import { UNKNOWN_AGENT_LABEL } from '../lib/llmUsage';
import {
  namespacesPresentQuery,
  organizationsSeenQueryFor,
} from '../lib/llmUsageQueries';
import {
  organizationNamespacesOf,
  type OrganizationDirectory,
} from '../lib/organizations';
import { tenantKindOf, tenantOf } from '../lib/tenants';
import {
  chargedNamespaces,
  publicNamespacesOf,
  removedNamespacesOf,
} from '../lib/usageOrganization';
import { useOrganizationDirectory } from '../components/OrganizationDirectoryProvider';

export type UsageOrganizationsView = {
  /**
   * The namespaces the Organization scope offers, the platform tenant first,
   * then the organizations by name, then any other namespace. Empty while
   * nothing is known.
   */
  namespaces: string[];
  /**
   * The namespaces of `namespaces` that are a removed organization's
   * (`removedNamespacesOf`): offered after the current ones, marked.
   */
  removed: ReadonlySet<string>;
  isLoading: boolean;
};

/** Platform first, then organizations, then other namespaces; by name within. */
const KIND_ORDER = { platform: 0, organization: 1, namespace: 2 } as const;

/**
 * `namespaces` in that order, by the name the Organization select shows, the
 * namespaces of removed organizations last. Each namespace's kind and name
 * are worked out once, not per comparison.
 */
function sortNamespaces(
  namespaces: Iterable<string>,
  directory: OrganizationDirectory,
  platform: string | undefined,
  removed: ReadonlySet<string>,
): string[] {
  return [...namespaces]
    .map(namespace => ({
      namespace,
      order:
        (removed.has(namespace) ? 3 : 0) +
        KIND_ORDER[tenantKindOf(namespace, directory, platform)],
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
 *
 * A removed organization's namespace stays an option, so its spend stays
 * reachable, but is no current one (`removed`): the cluster no longer has
 * it, as kube-state-metrics reports the namespaces (one more small query,
 * never narrowed), and nothing else names it as current
 * (`removedNamespacesOf`). The selection (`selected`) is judged too, also
 * where the window has no calls of it, since the select offers it then as
 * well. The options wait for that answer too, so none is marked after it
 * showed; a first read that failed marks none.
 */
export function useUsageOrganizations(
  installation: string | undefined,
  window: UsageWindow,
  /** The namespace the page is narrowed to, if any (`?organization=`). */
  selected?: string,
  /** How long the answers stay cached once unread; see `useMimirQuery`. */
  gcTime?: number,
): UsageOrganizationsView {
  const coverage = useUsageRecordingCoverage(installation, gcTime);
  const seen = useMimirQuery({
    installationName: installation ?? '',
    gcTime,
    query: organizationsSeenQueryFor(
      window.kind === 'month'
        ? { month: window.month, recordedSeconds: coverage.recordedSeconds }
        : { days: window.days, recordedSeconds: coverage.recordedSeconds },
    ),
    enabled: Boolean(installation) && !coverage.isLoading,
    // In a month still being written the query re-keys with the clock every
    // five minutes (`usageWindowSpec`): hold the options across that, so the
    // control neither empties nor vanishes for a round trip.
    keepPreviousAnswer: true,
  });
  const present = useMimirQuery({
    installationName: installation ?? '',
    gcTime,
    query: namespacesPresentQuery(),
    enabled: Boolean(installation),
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
  // Which namespaces the cluster has is still read: no option shows that
  // would then be marked as removed.
  const presenceUndecided = installation !== undefined && present.isLoading;
  const seenResult =
    heldFromAnotherScope || organizationsUndecided || presenceUndecided
      ? undefined
      : seen.data?.data?.result;
  // A refetch that failed keeps the last answer; only a first read that
  // failed leaves it unknown.
  const presentResult = present.data?.data?.result;
  // The organization namespaces of this installation: the directory holds
  // every installation's, and another's of the same name is not this one's.
  const listed = useMemo(
    () =>
      new Set(organizationNamespacesOf(listing).map(entry => entry.namespace)),
    [listing],
  );
  const { namespaces, removed } = useMemo(() => {
    const set = new Set<string>();
    // A public namespace offers its organization.
    const add = (namespace: string) =>
      set.add(charged.get(namespace) ?? namespace);
    const seenNamespaces = new Set<string>();
    for (const sample of seenResult ?? []) {
      const namespace = sample.metric?.agent_namespace ?? '';
      if (namespace !== '' && namespace !== UNKNOWN_AGENT_LABEL) {
        seenNamespaces.add(namespace);
        add(namespace);
      }
    }
    // The roster is every installation's; only this installation's agents
    // run in this page's organizations, and without one there is none.
    const running = new Set<string>();
    if (installation !== undefined && !organizationsUndecided) {
      for (const agent of agents) {
        if (agent.installation === installation) {
          running.add(agent.namespace);
          add(agent.namespace);
        }
      }
    }
    // Judged only once the organizations and the cluster's namespaces are
    // known, as the options are offered.
    const decided = !organizationsUndecided && !presenceUndecided;
    const candidates = decided
      ? [...seenNamespaces, ...(selected ? [selected] : [])]
      : [];
    const gone = removedNamespacesOf(
      candidates,
      presentResult === undefined
        ? undefined
        : new Set(
            presentResult.flatMap(sample =>
              sample.metric?.namespace ? [sample.metric.namespace] : [],
            ),
          ),
      namespace =>
        namespace === platform ||
        listed.has(namespace) ||
        charged.has(namespace) ||
        running.has(namespace),
    );
    return {
      namespaces: sortNamespaces(set, directory, platform, gone),
      removed: gone,
    };
  }, [
    seenResult,
    presentResult,
    agents,
    installation,
    organizationsUndecided,
    presenceUndecided,
    selected,
    directory,
    listed,
    platform,
    charged,
  ]);

  return {
    namespaces,
    removed,
    isLoading:
      Boolean(installation) &&
      (coverage.isLoading ||
        seen.isLoading ||
        heldFromAnotherScope ||
        organizationsUndecided ||
        presenceUndecided ||
        isLoadingAgents),
  };
}
