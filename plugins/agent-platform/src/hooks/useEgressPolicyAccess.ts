import { useApi } from '@backstage/core-plugin-api';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { useQueries } from '@tanstack/react-query';
import {
  createSelfSubjectAccessReview,
  KAGENT_API_GROUP,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';

import { AGENT_MANAGER_TOOLS, agentManagerToolName } from '../lib/agentManager';
import { musterToolSchemaQueryKey } from '../lib/queryKeys';
import type { NetworkPolicySource } from './useNetworkPolicies';

export type EgressPolicyTarget = NetworkPolicySource & {
  organization: NonNullable<NetworkPolicySource['organization']>;
};

export function egressPolicyTargetKey(source: NetworkPolicySource): string {
  return `${source.installation}/${source.namespace}`;
}

export const EGRESS_POLICY_TOOL = agentManagerToolName(
  AGENT_MANAGER_TOOLS.setOrganizationEgressPolicy,
);

export function useEgressPolicyAccess(sources: NetworkPolicySource[]) {
  const kubernetesApi = useApi(kubernetesApiRef);
  const musterApi = useMusterPluginApi();
  const candidates = sources.filter((source): source is EgressPolicyTarget =>
    Boolean(source.organization && !source.changesOff),
  );
  const installations = [
    ...new Set(candidates.map(source => source.installation)),
  ];
  const schemas = useQueries({
    queries: installations.map(installation => ({
      queryKey: musterToolSchemaQueryKey(installation, EGRESS_POLICY_TOOL),
      queryFn: () => musterApi!.describeTool(EGRESS_POLICY_TOOL, installation),
      enabled: Boolean(musterApi),
      retry: false,
      staleTime: 60_000,
    })),
  });
  const targets = candidates.map(source => {
    const properties =
      schemas[installations.indexOf(source.installation)]?.data?.inputSchema
        ?.properties ?? {};
    const supportsMode = Object.hasOwn(properties, 'mode');
    return {
      source,
      create: supportsMode && Object.hasOwn(properties, 'create'),
      update: supportsMode && Object.hasOwn(properties, 'expectedDestinations'),
    };
  });

  const reviews = useQueries({
    queries: targets.flatMap(({ source, create, update }) =>
      (['create', 'update'] as const).map(verb => {
        const { namespace, installation } = source;
        return {
          queryKey: ['network-policy-access', installation, namespace, verb],
          enabled: verb === 'create' ? create : update,
          queryFn: () =>
            createSelfSubjectAccessReview({
              kubernetesApi,
              cluster: installation,
              resourceAttributes: {
                namespace,
                group: KAGENT_API_GROUP,
                resource: 'egresspolicies',
                verb,
              },
            }),
          retry: false,
          staleTime: 60_000,
          meta: { persist: false },
        };
      }),
    ),
  });

  return {
    createTargets: targets.flatMap(({ source, create }, index) =>
      create && reviews[index * 2].data === true ? [source] : [],
    ),
    editTargets: new Set(
      targets.flatMap(({ source, update }, index) =>
        update && reviews[index * 2 + 1].data === true
          ? [egressPolicyTargetKey(source)]
          : [],
      ),
    ),
  };
}
