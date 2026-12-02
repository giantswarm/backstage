import { useCallback, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';

import {
  AgentManagerError,
  AgentManagerNotConnectedError,
  type AgentApprovalChange,
  type AgentSpec,
  type CommitAgentResult,
  type CreateAgentResult,
} from '../lib/agentManager';
import { markAgentDeployed } from '../lib/pendingAgentCreations';
import {
  musterOrganizationsAgentsQueryKey,
  musterPublicAgentsQueryKey,
} from '../lib/queryKeys';
import { useAgentManagerClient } from './useAgentManager';

/**
 * Why a write did not land, for the review page to say in agent-manager's own
 * words: `refused` carries the apiserver's Forbidden for a viewer, a `conflict`
 * for an existing name or a GitOps-owned namespace, a schema violation;
 * `not-connected` means the person's muster session has to be connected to
 * agent-manager first; `error` is everything else.
 */
export type CreateAgentFailure = {
  kind: 'refused' | 'not-connected' | 'error';
  code?: AgentManagerError['code'];
  message: string;
  /**
   * A `not-connected` that is muster asking for the person's sign-in
   * (`AgentManagerNotConnectedError.signInRequired`), not one a sign-in may
   * not fix.
   */
  signInRequired?: boolean;
};

/**
 * A live create: the result, and when the approval settings `create_agent`
 * does not take were refused afterwards, agent-manager's words (the agent
 * exists, with the connectors' settings where those would have been).
 */
export type DeployAgentResult = CreateAgentResult & {
  approvalFailure?: string;
};

export type CreateAgentState = {
  /**
   * `create_agent` as the person: applies the release live; then, with
   * `followUp`, `set_agent_approval` for what `create_agent` does not take
   * (an `Allow` over a connector's `Ask`, an allowing default).
   */
  deploy: (
    spec: AgentSpec,
    followUp?: AgentApprovalChange,
  ) => Promise<DeployAgentResult>;
  /** `create_agent` with `mode: commit`: a pull request instead. */
  commit: (spec: AgentSpec) => Promise<CommitAgentResult>;
  isDeploying: boolean;
  isCommitting: boolean;
  failure: CreateAgentFailure | undefined;
  reset: () => void;
};

export function classifyCreateFailure(error: unknown): CreateAgentFailure {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof AgentManagerNotConnectedError) {
    return {
      kind: 'not-connected',
      message,
      signInRequired: error.signInRequired,
    };
  }
  if (error instanceof AgentManagerError) {
    return { kind: 'refused', code: error.code, message };
  }
  return { kind: 'error', message };
}

/**
 * The create flow's write, through agent-manager over muster as the signed-in
 * person. agent-manager composes the release, validates it against the chart
 * schema and applies it with the person's own credentials — the HelmRelease's
 * `managedFields` name the person. On success the installation's cached kagent
 * reads are dropped, and the Agents list polls on the transitional tier until it
 * lists the new agent (see `markAgentDeployed`): the refetch the invalidation
 * triggers usually lands before Flux has rendered the `Agent`.
 */
export function useCreateAgent(
  installation: string | undefined,
): CreateAgentState {
  const client = useAgentManagerClient(installation);
  const queryClient = useQueryClient();

  const requireClient = useCallback(() => {
    if (!client) {
      throw new AgentManagerNotConnectedError(
        'agent-manager is reached through muster, and the muster plugin is not installed in this portal.',
      );
    }
    return client;
  }, [client]);

  const onDeployed = useCallback(
    (spec: AgentSpec) => {
      if (!installation) {
        return Promise.resolve();
      }
      markAgentDeployed(installation, spec);
      // Every api.kagent.dev list on this installation, keyed the way the
      // kubernetes-react read hooks key them; the roster re-reads on its next
      // render and the detail page reads fresh anyway. So do an
      // organization's own lists, and the public listing, which names a
      // public namespace only once it holds an agent.
      return Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['cluster', installation, 'list', 'api.kagent.dev'],
        }),
        queryClient.invalidateQueries({
          queryKey: musterOrganizationsAgentsQueryKey(installation),
        }),
        queryClient.invalidateQueries({
          queryKey: musterPublicAgentsQueryKey(installation),
        }),
      ]);
    },
    [queryClient, installation],
  );

  const deployMutation = useTrackedMutation({
    mutationFn: async ({
      spec,
      followUp,
    }: {
      spec: AgentSpec;
      followUp?: AgentApprovalChange;
    }): Promise<DeployAgentResult> => {
      const agentManager = requireClient();
      const result = await agentManager.createAgent(spec);
      if (!followUp) {
        return result;
      }
      try {
        await agentManager.setAgentApproval(
          spec.namespace,
          spec.name,
          followUp,
        );
        return result;
      } catch (error) {
        return {
          ...result,
          approvalFailure: classifyCreateFailure(error).message,
        };
      }
    },
    event: () => ({
      name: 'AgentPlatform.agentCreated',
      attributes: { mode: 'deploy' },
    }),
    onSuccess: (_result, { spec }) => onDeployed(spec),
  });
  const commitMutation = useTrackedMutation({
    mutationFn: (spec: AgentSpec) => requireClient().commitAgent(spec),
    event: () => ({
      name: 'AgentPlatform.agentCreated',
      attributes: { mode: 'commit' },
    }),
  });

  const { mutateAsync: deployAsync, reset: resetDeploy } = deployMutation;
  const deploy = useCallback(
    (spec: AgentSpec, followUp?: AgentApprovalChange) =>
      deployAsync({ spec, followUp }),
    [deployAsync],
  );
  const { mutateAsync: commit, reset: resetCommit } = commitMutation;
  const error = deployMutation.error ?? commitMutation.error;

  return useMemo(
    () => ({
      deploy,
      commit,
      isDeploying: deployMutation.isPending,
      isCommitting: commitMutation.isPending,
      failure: error ? classifyCreateFailure(error) : undefined,
      reset: () => {
        resetDeploy();
        resetCommit();
      },
    }),
    [
      deploy,
      commit,
      deployMutation.isPending,
      commitMutation.isPending,
      error,
      resetDeploy,
      resetCommit,
    ],
  );
}
