import { useApi } from '@backstage/core-plugin-api';
import { toastApiRef } from '@backstage/frontend-plugin-api';
import { useQueryClient } from '@tanstack/react-query';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';
import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';

import { AgentManagerClient } from '../apis/AgentManagerClient';
import type { EgressDestination } from '../lib/agentManager';
import { modeArgument } from '../lib/organizations';
import {
  musterAgentManagerEgressPoliciesQueryKey,
  musterToolSchemaQueryKey,
} from '../lib/queryKeys';
import { finishedWrite } from '../lib/resourceResults';
import {
  EGRESS_POLICY_TOOL,
  type EgressPolicyTarget,
} from './useEgressPolicyAccess';
import { useOrganizationContentMode } from './useOrganizationContentMode';

type SaveEgressPolicy = {
  target: EgressPolicyTarget;
  name: string;
  destinations: EgressDestination[];
  original?: EgressDestination[];
};

export function useSaveEgressPolicy() {
  const musterApi = useMusterPluginApi();
  const queryClient = useQueryClient();
  const contentMode = useOrganizationContentMode();
  const toast = useApi(toastApiRef);

  return useTrackedMutation({
    event: ({ commit, created }) => ({
      name: 'AgentPlatform.organizationEgressPolicySaved',
      attributes: {
        operation: created ? 'create' : 'edit',
        mode: commit ? 'commit' : 'apply',
      },
    }),
    mutationFn: async ({
      target,
      name,
      destinations,
      original,
    }: SaveEgressPolicy) => {
      if (!musterApi) {
        throw new Error('agent-manager is not reachable on this installation.');
      }
      const { installation, namespace, organization } = target;
      const tool = await queryClient.fetchQuery({
        queryKey: musterToolSchemaQueryKey(installation, EGRESS_POLICY_TOOL),
        queryFn: () => musterApi.describeTool(EGRESS_POLICY_TOOL, installation),
        staleTime: 0,
      });
      const fields = tool.inputSchema?.properties ?? {};
      if (
        !Object.hasOwn(fields, 'mode') ||
        !Object.hasOwn(fields, original ? 'expectedDestinations' : 'create')
      ) {
        throw new Error(
          'This environment’s agent-manager does not support this network policy change.',
        );
      }
      const mode = modeArgument(await contentMode(installation, namespace));
      const client = new AgentManagerClient(musterApi, installation);
      return finishedWrite(
        await client.setOrganizationEgressPolicy({
          organization: organization.organization,
          ...(organization.public ? { public: true } : {}),
          name,
          destinations,
          requestId: crypto.randomUUID(),
          ...mode,
          ...(original ? { expectedDestinations: original } : { create: true }),
        }),
      );
    },
    onSuccess: ({ commit }, { target }) => {
      if (commit) {
        return undefined;
      }
      toast.post({
        title: 'Network policy saved',
        status: 'success',
        timeout: 5000,
      });
      return queryClient.invalidateQueries({
        queryKey: musterAgentManagerEgressPoliciesQueryKey(
          target.installation,
          target.namespace,
        ),
      });
    },
  });
}
