import { useEffect, useMemo, useState } from 'react';
import {
  Agent,
  useResources,
} from '@giantswarm/backstage-plugin-kubernetes-react';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- Installation scope is shared by the shell and plugin pages.
import {
  applyInstallationScope,
  useInstallationInventory,
  useInstallationScope,
} from '@giantswarm/backstage-plugin-gs';
import { getAgentsRefetchInterval } from '../components/AgentsDataProvider/helpers';
import { useOrganizationDirectory } from '../components/OrganizationDirectoryProvider';
import {
  buildAgentIndex,
  type SessionAgent,
  type SessionAgentIndex,
} from '../components/SessionsDataProvider/helpers';
import { useNamespacedFallback } from './useNamespacedResources';

const AGENTS_OPTIONS = {
  enableDiscovery: false,
  refetchInterval: getAgentsRefetchInterval,
};

/**
 * Session agent identities from the scoped Agent lists and the shell's
 * public-agent directory. Agent objects take precedence over summaries.
 * Only Agent resources are queried; models and tool configuration are not
 * needed to name a session or build its agent's avatar URL.
 */
export function useSessionAgentIndex(): SessionAgentIndex {
  const directory = useOrganizationDirectory();
  const inventory = useInstallationInventory();
  const { scope, home } = useInstallationScope();
  const scopedInstallations = applyInstallationScope(
    inventory.installationsWith('kagent'),
    scope,
  );

  const [answeredHome, setAnsweredHome] = useState<string>();
  const homeSettled =
    home === undefined ||
    !scopedInstallations.includes(home) ||
    answeredHome === home;
  const queriedInstallations = homeSettled
    ? scopedInstallations
    : scopedInstallations.filter(installation => installation === home);

  const { resources, clustersData, errors } = useNamespacedFallback(
    useResources(queriedInstallations, Agent, {}, AGENTS_OPTIONS),
    Agent,
    AGENTS_OPTIONS,
  );

  const homeAnswered =
    home !== undefined &&
    (clustersData.some(({ cluster }) => cluster === home) ||
      errors.some(({ cluster }) => cluster === home));
  useEffect(() => {
    if (homeAnswered) {
      setAnsweredHome(home);
    }
  }, [homeAnswered, home]);

  const agents: SessionAgent[] = [
    ...resources.map(agent => ({
      installation: agent.cluster,
      namespace: agent.getNamespace() ?? '',
      technicalName: agent.getName(),
      name: agent.getDisplayName(),
    })),
    ...scopedInstallations.flatMap(installation =>
      directory.publicAgentsOf(installation).flatMap(agent =>
        agent.deleting
          ? []
          : [
              {
                installation,
                namespace: agent.namespace,
                technicalName: agent.name,
                name: agent.displayName || agent.name,
              },
            ],
      ),
    ),
  ];
  const agentsKey = JSON.stringify(agents);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => buildAgentIndex(agents), [agentsKey]);
}
