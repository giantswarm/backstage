import { useQueryClient } from '@tanstack/react-query';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import type { ModelConfig } from '@giantswarm/backstage-plugin-kubernetes-react';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';

import { useOrganizationDirectory } from '../components/OrganizationDirectoryProvider';
import {
  credentialFormOf,
  type CredentialCommit,
  preparedCredentialOperation,
} from '../lib/credentialOperations';
import {
  modelOrganizationOf,
  modelPlaceArguments,
} from '../lib/modelConfigs';
import { modeArgument } from '../lib/organizations';
import { modelCredentialsRouteRef } from '../routes';
import { invalidateModelReads } from './defaultModelWrites';
import { modelScopeRefusal } from './modelScope';
import { useEnsureModelOperations } from './useEnsureModelOperations';
import { useAgentManagerClients } from './useAgentManager';
import { useOrganizationContentMode } from './useOrganizationContentMode';

export type SetDefaultModelConfigResult = {
  form?: string;
  /**
   * The pull request that moves the mark, in mode commit: the model is not
   * the default until it is merged.
   */
  commit?: CredentialCommit;
};
export type SetDefaultModelConfigInput = {
  modelConfig: ModelConfig;
};

/**
 * Moves a namespace's default mark to a model (`set_organization_model` with
 * `default`), in its organization's mode ({@link useOrganizationContentMode}):
 * the installation's models, which are no organization's, live. A model of
 * an organization's public namespace goes out by the organization's name
 * with `public: true` (`modelOrganizationOf`).
 */
export function useSetDefaultModelConfig() {
  const queryClient = useQueryClient();
  const agentManagerOf = useAgentManagerClients();
  const ensureModelOperations = useEnsureModelOperations();
  const contentMode = useOrganizationContentMode();
  const organizations = useOrganizationDirectory();
  const credentialForm = useRouteRef(modelCredentialsRouteRef);
  const mutation = useTrackedMutation<
    SetDefaultModelConfigResult,
    Error,
    SetDefaultModelConfigInput
  >({
    event: ({ form, commit }) =>
      form || commit
        ? null
        : { name: 'AgentPlatform.defaultModelSet', attributes: {} },
    mutationFn: async ({ modelConfig }) => {
      if (!agentManagerOf)
        throw new Error('agent-manager is not reachable on this installation.');
      const installation = modelConfig.cluster;
      const namespace = modelConfig.getNamespace() ?? '';
      const scopeRefusal = modelScopeRefusal(
        organizations,
        installation,
        namespace,
      );
      if (scopeRefusal) throw new Error(scopeRefusal);
      try {
        await ensureModelOperations(installation);
        const mode = await contentMode(installation, namespace);
        const result = await agentManagerOf(installation).setOrganizationModel({
          namespace,
          ...modelPlaceArguments(
            modelOrganizationOf(
              namespace,
              organizations.directory,
              organizations.organizationsOf(installation),
            ),
          ),
          name: modelConfig.getName(),
          default: true,
          requestId: crypto.randomUUID(),
          ...modeArgument(mode),
        });
        const operation = preparedCredentialOperation(result);
        if (!operation) return result.commit ? { commit: result.commit } : {};
        return {
          form: credentialFormOf(
            credentialForm,
            { installation, namespace, operation },
            'This model needs a credential, but the credential form is unavailable.',
          ),
        };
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
