import { useQueryClient } from '@tanstack/react-query';
import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';

import { callModelManagerTool } from '../apis/ModelManagerToolsClient';
import {
  modelManagerToolName,
  classifyModelManagerToolError,
  MODEL_MANAGER_TOOLS,
} from '../lib/modelManagerBackends';
import { isToolNotFound } from '../lib/musterTools';
import type { ModelConfig } from '@giantswarm/backstage-plugin-kubernetes-react';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';

import { useOrganizationDirectory } from '../components/OrganizationDirectoryProvider';
import { type CommitResult, finishedWrite } from '../lib/resourceResults';
import { modelOrganizationOf, modelPlaceArguments } from '../lib/modelConfigs';
import { modeArgument } from '../lib/organizations';
import { invalidateModelReads } from './defaultModelWrites';
import { modelScopeRefusal } from './modelScope';
import { useEnsureModelOperations } from './useEnsureModelOperations';
import { useAgentManagerClients } from './useAgentManager';
import { useOrganizationContentMode } from './useOrganizationContentMode';

export type SetDefaultModelConfigResult = {
  /**
   * The pull request that moves the mark, in mode commit: the model is not
   * the default until it is merged.
   */
  commit?: CommitResult;
};
export type SetDefaultModelConfigInput = {
  modelConfig: ModelConfig;
};

/**
 * Selects the default ModelConfig in its namespace using the configured write mode.
 */
export function useSetDefaultModelConfig() {
  const queryClient = useQueryClient();
  const agentManagerOf = useAgentManagerClients();
  const musterApi = useMusterPluginApi();
  const ensureModelOperations = useEnsureModelOperations();
  const contentMode = useOrganizationContentMode();
  const organizations = useOrganizationDirectory();
  const mutation = useTrackedMutation<
    SetDefaultModelConfigResult,
    Error,
    SetDefaultModelConfigInput
  >({
    event: ({ commit }) =>
      commit ? null : { name: 'AgentPlatform.defaultModelSet', attributes: {} },
    mutationFn: async ({ modelConfig }) => {
      const installation = modelConfig.cluster;
      const namespace = modelConfig.getNamespace() ?? '';
      const scopeRefusal = modelScopeRefusal(
        organizations,
        installation,
        namespace,
      );
      if (scopeRefusal) throw new Error(scopeRefusal);
      try {
        const mode = await contentMode(installation, namespace);
        const place = modelPlaceArguments(
          modelOrganizationOf(
            namespace,
            organizations.directory,
            organizations.organizationsOf(installation),
          ),
        );
        if (musterApi) {
          const tool = MODEL_MANAGER_TOOLS.setDefaultModel;
          const detail = await musterApi
            .describeTool(modelManagerToolName(tool), installation)
            .catch(error => {
              if (!isToolNotFound(error))
                throw classifyModelManagerToolError(error);
              return undefined;
            });
          if (detail?.inputSchema?.properties?.name) {
            const models = await callModelManagerTool<{ namespace: string }>(
              musterApi,
              installation,
              'list_models',
              place,
            );
            if (models.namespace !== namespace) {
              throw new Error(
                'Model Manager resolved a different namespace. The default model was not changed.',
              );
            }
            const result =
              await callModelManagerTool<SetDefaultModelConfigResult>(
                musterApi,
                installation,
                tool,
                {
                  ...place,
                  name: modelConfig.getName(),
                  ...modeArgument(mode),
                },
              );
            return result.commit ? { commit: result.commit } : {};
          }
        }
        if (!agentManagerOf) {
          throw new Error(
            'The portal cannot reach a model manager on this installation.',
          );
        }
        await ensureModelOperations(installation);
        const result = await agentManagerOf(installation)
          .setOrganizationModel({
            namespace,
            ...place,
            name: modelConfig.getName(),
            default: true,
            requestId: crypto.randomUUID(),
            ...modeArgument(mode),
          })
          .then(finishedWrite);
        return result.commit ? { commit: result.commit } : {};
      } finally {
        await invalidateModelReads(queryClient, installation, namespace);
      }
    },
  });
  return {
    setDefault: mutation.mutateAsync,
    isSetting: mutation.isPending,
    error: mutation.error,
    /** The pull request the last move opened, in mode commit. */
    pullRequest: mutation.data?.commit,
    reset: mutation.reset,
  };
}
