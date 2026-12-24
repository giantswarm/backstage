import {
  type ProviderAppAuthStatus,
  useMcpServersAwaitingSignIn,
} from '@giantswarm/backstage-plugin-muster-react';

import type { AgentManagerEgressPolicy } from '../lib/agentManager';
import { useAgentManagerInfo } from './useAgentManager';
import { useAgentManagerAgent } from './useAgentManagerAgent';
import { useAgentManagerEgressPolicies } from './useAgentManagerEgressPolicies';

export type AgentProviderApps = {
  /**
   * muster's provider Apps whose login of the person the agent's
   * EgressPolicies use, by name, each with the person's own grant.
   */
  apps: ProviderAppAuthStatus[];
  isLoading: boolean;
  /** Why the Apps are not known. */
  failure?: string;
};

/** The name muster's credential provider is registered under with the gateway. */
const MUSTER_CREDENTIAL_PROVIDER = 'muster.giantswarm.io';

/**
 * The provider Apps whose credential the policies take from muster: the first
 * segment of each credential path (`<provider App>/<git|api>`).
 */
export function credentialProviderApps(
  policies: AgentManagerEgressPolicy[],
): string[] {
  const paths = policies
    .flatMap(policy => policy.destinations)
    .flatMap(destination => [destination, ...(destination.overrides ?? [])])
    .map(({ credentialProvider }) => credentialProvider)
    .filter(provider => provider?.name === MUSTER_CREDENTIAL_PROVIDER)
    .map(provider => provider?.path);
  return [...new Set(paths.flatMap(path => path?.split('/')[0] || []))].sort(
    (a, b) => a.localeCompare(b),
  );
}

/**
 * The services an agent on kagent 2 reaches with the person's own login: the
 * EgressPolicies it picks (`get_agent`, `list_egress_policies`), joined with
 * the provider Apps muster reports for the person (`auth://status`). As they
 * are now, which is what a running session has too: kagent applies a changed
 * policy to it. Reads nothing without an agent.
 */
export function useAgentProviderApps(
  installation: string,
  agentRef: { namespace: string; name: string } | undefined,
): AgentProviderApps {
  const target = agentRef ? installation : undefined;
  const info = useAgentManagerInfo(target);
  const agent = useAgentManagerAgent(
    target,
    agentRef?.namespace ?? '',
    agentRef?.name ?? '',
  );
  const refs = agent.agent?.egressPolicyRefs ?? [];
  const policies = useAgentManagerEgressPolicies(
    refs.length > 0 ? target : undefined,
    agentRef?.namespace,
  );
  const names = credentialProviderApps(
    policies.egressPolicies.filter(policy => refs.includes(policy.name)),
  );
  const status = useMcpServersAwaitingSignIn(target, {
    apps: names,
    enabled: names.length > 0,
  });

  if (!agentRef) {
    return { apps: [], isLoading: false };
  }
  if (
    info.isLoading ||
    agent.isLoading ||
    policies.isLoading ||
    status.isLoading
  ) {
    return { apps: [], isLoading: true };
  }
  const failure = agent.failure ?? policies.failure;
  if (failure) {
    return { apps: [], isLoading: false, failure: failure.message };
  }
  if (!agent.agent || (refs.length > 0 && !policies.supported)) {
    return {
      apps: [],
      isLoading: false,
      failure: 'agent-manager does not report the agent’s EgressPolicies',
    };
  }
  if (names.length > 0 && !status.isAvailable) {
    return {
      apps: [],
      isLoading: false,
      failure: 'muster does not report your connected services',
    };
  }
  return { apps: status.providerApps, isLoading: false };
}
