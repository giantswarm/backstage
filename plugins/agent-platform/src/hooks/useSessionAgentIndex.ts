import { useEffect, useMemo, useState } from 'react';
import {
  Agent,
  useResources,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  applyInstallationScope,
  useInstallationInventory,
  useInstallationScope,
} from '@giantswarm/backstage-plugin-gs';
import { getAgentsRefetchInterval } from '../components/AgentsDataProvider/helpers';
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
 * The agents sessions are named after, from each installation's `Agent` list
 * alone: for a surface that shows sessions without the Agents list, which
 * also reads Harnesses, RemoteMCPServers, ModelConfigs and the organization
 * directory. The list's queries are the Agents list's, so the two share
 * their cache.
 *
 * Installations are read as the Agents list reads them: the kagent
 * installations in scope, the home alone until it has answered. A public
 * agent the person's read does not hold is not indexed, so its sessions keep
 * the label decoded from their `agent_id`. No model is resolved.
 */
export function useSessionAgentIndex(): SessionAgentIndex {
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

  const agents: SessionAgent[] = resources.map(agent => ({
    installation: agent.cluster,
    namespace: agent.getNamespace() ?? '',
    technicalName: agent.getName(),
    name: agent.getDisplayName(),
  }));
  const agentsKey = agents
    .map(
      agent =>
        `${agent.installation}/${agent.namespace}/${agent.technicalName}@${agent.name}`,
    )
    .join('|');

  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => buildAgentIndex(agents), [agentsKey]);
}
