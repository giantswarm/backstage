import { useCallback, useMemo } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';
import {
  Agent,
  CustomResourceMatcher,
  fetchResourceList,
  ModelConfig,
} from '@giantswarm/backstage-plugin-kubernetes-react';

import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';

import {
  deleteAgentModel,
  canWriteThroughModelManager,
  mayDeleteAgentModel,
  needsGitHubConnection,
} from '../apis/ModelManagerToolsClient';
import { AgentManagerError } from '../lib/agentManager';
import {
  MODEL_MANAGER_TOOLS,
  ModelManagerToolError,
} from '../lib/modelManagerBackends';
import type { CommitResult, ResourceResult } from '../lib/resourceResults';
import {
  isEditOwnerUndecided,
  modelConfigEditOwner,
  modelOrganizationOf,
  modelPlaceArguments,
} from '../lib/modelConfigs';
import { modeArgument } from '../lib/organizations';
import {
  musterAgentManagerModelConfigsQueryKey,
  musterModelDeleteCheckQueryKey,
} from '../lib/queryKeys';
import {
  organizationsUndecided,
  useOrganizationDirectory,
} from '../components/OrganizationDirectoryProvider';
import { useAgentManagerClient } from './useAgentManager';
import {
  useOrganizationContentMode,
  useOrganizationContentModeOf,
} from './useOrganizationContentMode';

/**
 * The portal has no agent-manager client for the installation (no Muster API
 * in this app), so it cannot ask whether the person may delete the model.
 */
export class AgentManagerUnavailableError extends Error {
  constructor(installation: string) {
    super(
      `The portal cannot reach agent-manager on ${installation}, which deletes models, so Delete is not offered.`,
    );
    this.name = 'AgentManagerUnavailableError';
  }
}

/**
 * Deleting one ModelConfig, and the checks that decide whether to offer it.
 *
 * Two gates decide the affordance: the CR must not be tool-owned (rendered by
 * Helm, applied by a Flux Kustomization, or asserted by agentlab — all of
 * which would fight the deletion or quietly re-create the model), and
 * the manager that deletes it must accept the deletion as this person: by the
 * permission model-manager's `get_model` answers where it writes the models
 * agents call, else by a dry run of agent-manager's
 * `delete_organization_object`. muster may ask the person to approve any call
 * of `delete_model`, a dry run too, so that one runs only when `get_model`
 * could not tell. A `forbidden` answer withholds the affordance; any other
 * failure leaves the question open (`checkError`), for the page to say why and
 * to check again.
 *
 * The mutation refuses to delete a model an `Agent` still references. That
 * check reads a **fresh** list at mutation time, not the query cache — a
 * cached list is the wrong basis for destroying something other objects
 * depend on — and a failed read refuses the delete: unlike an agent's shared
 * chart source (which agent-manager keeps whenever it cannot tell), here the
 * unsafe direction is proceeding, since deleting a referenced model breaks
 * every agent on it.
 *
 * An organization's model is deleted in its organization's mode
 * ({@link useOrganizationContentMode}): for one applied from git where
 * agent-manager opens pull requests, the delete (and its dry run) is a pull
 * request that removes the model's file, and the answer carries it
 * (`commit`); the model stays until it is merged. That mode also lets a model
 * Flux applies from the organization's path be deleted
 * (`modelConfigEditOwner`). A model of the organization's public namespace
 * is deleted, and checked, by the organization's name with `public: true`
 * (`modelOrganizationOf`).
 *
 * Call this from inside the plugin's `QueryClientProvider` — from the page,
 * not the actions element handed to `useProvidePageHeaderActions` (see
 * `useDeleteAgent`). `modelConfig` is optional for the same reason: the page
 * has none while it is still loading.
 */
export function useDeleteModelConfig(modelConfig: ModelConfig | undefined) {
  const kubernetesApi = useApi(kubernetesApiRef);
  const queryClient = useQueryClient();

  const cluster = modelConfig?.cluster ?? '';
  const client = useAgentManagerClient(cluster);
  const musterApi = useMusterPluginApi();
  const organizations = useOrganizationDirectory();
  const { directory, platformNamespaceOf } = organizations;
  const name = modelConfig?.getName();
  const namespace = modelConfig?.getNamespace();
  // The person's organizations here, which name the public namespaces of
  // their own.
  const listing = organizations.organizationsOf(cluster);
  // How agent-manager's tools take the model's organization, if it has one.
  const place = modelPlaceArguments(
    modelOrganizationOf(namespace ?? '', directory, listing),
  );
  const contentMode = useOrganizationContentMode();
  const pageMode = useOrganizationContentModeOf(
    modelConfig ? cluster : undefined,
    namespace,
  );
  const owner = modelConfig
    ? modelConfigEditOwner(modelConfig, {
        directory,
        listing,
        platform: platformNamespaceOf(cluster),
        contentMode: pageMode,
      })
    : undefined;

  const sendDelete = async (
    dryRun: boolean,
  ): Promise<Pick<ResourceResult, 'deleted' | 'commit'>> => {
    if (!client || !namespace || !name) {
      throw new Error('agent-manager is not reachable on this installation.');
    }
    const options = {
      ...(dryRun ? { dryRun } : {}),
      ...place,
      ...modeArgument(await contentMode(cluster, namespace)),
    };
    const tool = MODEL_MANAGER_TOOLS.deleteAgentModel;
    if (
      musterApi &&
      (await canWriteThroughModelManager(musterApi, cluster, {
        tool,
        inputs: Object.keys(options),
        namespace,
        place,
        name,
        opensPages: !dryRun,
      }))
    ) {
      if (dryRun) {
        const allowed = await mayDeleteAgentModel(musterApi, cluster, {
          name,
          ...place,
        });
        if (allowed === false) {
          throw new ModelManagerToolError(
            'forbidden: you may not delete this model',
            'forbidden',
          );
        }
        if (allowed) {
          return { deleted: false };
        }
      }
      return deleteAgentModel(musterApi, cluster, { name, ...options });
    }
    return client.deleteModel(namespace, name, options);
  };

  const deleteCheck = useQuery({
    queryKey: musterModelDeleteCheckQueryKey(
      cluster,
      namespace ?? '',
      name ?? '',
    ),
    enabled: Boolean(client && modelConfig && namespace && name && !owner),
    queryFn: async () => {
      try {
        await sendDelete(true);
      } catch (error) {
        const code =
          error instanceof AgentManagerError ||
          error instanceof ModelManagerToolError
            ? error.code
            : undefined;
        if (code === 'forbidden') {
          return false;
        }
        // How the model is applied stands in the way, not the person's
        // right: the delete stays offered, and its confirm shows
        // the manager's sentence.
        // A missing GitHub connection does not either: the confirmed delete
        // asks for it.
        if (
          code === 'conflict' ||
          code === 'gitops_owned' ||
          needsGitHubConnection(error)
        ) {
          return true;
        }
        throw error;
      }
      return true;
    },
    staleTime: 60_000,
    retry: false,
  });
  const isAllowed = deleteCheck.data === true;
  // A Flux model of an organization waits for the mode, which decides
  // whether it is offered at all.
  // A model agent-manager wrote outside the known organizations, while the
  // platform's namespace is not known: it may be the installation's own.
  // While the directory reads, it waits; once that failed, it says why.
  const platformUndecided = Boolean(
    modelConfig &&
    isEditOwnerUndecided(
      modelConfig,
      directory,
      platformNamespaceOf(cluster),
      listing,
    ),
  );
  const platformFailure =
    platformUndecided && !organizations.isLoadingOf(cluster)
      ? `Could not tell whether this is one of ${cluster}'s own models, which are deleted through agent-manager. ${
          organizationsUndecided(organizations, cluster) ??
          'agent-manager has not named the namespace of its models.'
        }`
      : undefined;
  const modePending =
    (!pageMode && place.organization !== undefined) ||
    (platformUndecided && !platformFailure);
  const isCheckingPermission = deleteCheck.isLoading || modePending;
  const unavailable = useMemo(
    () =>
      modelConfig && !client
        ? new AgentManagerUnavailableError(cluster)
        : undefined,
    [modelConfig, client, cluster],
  );
  const undecided = useMemo(
    () => (platformFailure ? new Error(platformFailure) : undefined),
    [platformFailure],
  );
  const checkError =
    unavailable ?? undecided ?? (deleteCheck.error as Error | null);
  const { refetch } = deleteCheck;
  const recheckDeletable = useCallback(() => {
    refetch();
  }, [refetch]);

  const invalidateReads = async (gvks: CustomResourceMatcher[]) => {
    await Promise.all(
      gvks.flatMap(gvk =>
        ['list', 'get'].map(operation =>
          queryClient.invalidateQueries({
            queryKey: [
              'cluster',
              cluster,
              operation,
              gvk.group,
              gvk.apiVersion,
              gvk.plural,
            ].filter(Boolean),
          }),
        ),
      ),
    );
  };

  const mutation = useTrackedMutation<
    { deleted: boolean; commit?: CommitResult },
    Error,
    void
  >({
    // Only a deletion this call made: a model already gone was deleted by
    // someone else, or by an earlier attempt that reported it already.
    event: ({ deleted }) =>
      deleted ? { name: 'AgentPlatform.modelDeleted', attributes: {} } : null,
    mutationFn: async () => {
      if (!modelConfig || !name) {
        throw new Error(
          'The model could not be read, so it cannot be deleted from here. Try reloading the page.',
        );
      }

      // Agents resolve `spec.modelConfig.name` in their own namespace,
      // and this plugin co-locates agents with their model — so the model's
      // namespace is where its dependents are. A read failure surfaces as a
      // refusal rather than an empty list read as "nothing references it".
      let referencingAgents: string[];
      try {
        const items = await fetchResourceList<Agent['jsonData']>({
          kubernetesApi,
          cluster,
          gvk: Agent.getGVK(),
          namespace,
        });
        referencingAgents = items
          .map(item => new Agent(item, cluster))
          .filter(agent => {
            const ref = agent.getModelConfigName();
            return ref === name || ref === `${namespace}/${name}`;
          })
          .map(agent => agent.getName());
      } catch (error) {
        throw new Error(
          `Could not verify that no agent still uses this model, so it was not deleted. Reason: ${
            (error as Error).message
          }`,
        );
      }

      if (referencingAgents.length > 0) {
        throw new Error(
          `This model is still used by ${
            referencingAgents.length === 1 ? 'agent' : 'agents'
          } ${referencingAgents.join(', ')}. Delete or re-configure ${
            referencingAgents.length === 1 ? 'it' : 'them'
          } first.`,
        );
      }

      const gvk = modelConfig.getResolvedGVK();
      const result = await sendDelete(false);
      await Promise.all([
        invalidateReads([gvk]),
        // The organization page lists the namespace's models through
        // agent-manager: its row goes too.
        queryClient.invalidateQueries({
          queryKey: musterAgentManagerModelConfigsQueryKey(
            cluster,
            namespace ?? '',
          ),
        }),
      ]);
      // A pull request deletes nothing until it is merged.
      return {
        deleted: Boolean(result.deleted),
        ...(result.commit ? { commit: result.commit } : {}),
      };
    },
  });

  const { mutateAsync, reset } = mutation;
  const deleteModelConfig = useCallback(async (): Promise<{
    commit?: CommitResult;
  }> => {
    const { commit } = await mutateAsync();
    return commit ? { commit } : {};
  }, [mutateAsync]);

  // Memoized as a whole because the page passes this straight into the element
  // it registers as the header's actions (see useDeleteAgent).
  return useMemo(
    () => ({
      /** Whether to offer the deletion at all. */
      isDeletable: Boolean(modelConfig) && !owner && isAllowed,
      /** Still establishing the above. Withhold the affordance rather than guess. */
      isCheckingDeletable: Boolean(modelConfig) && isCheckingPermission,
      /**
       * Why the manager's dry run could not say whether this person may
       * delete the model (not a refusal: that withholds the affordance).
       */
      // An undecided owner withholds it too, and says why once the
      // directory failed (`platformFailure`).
      checkError:
        modelConfig && (!owner || platformUndecided) ? checkError : null,
      recheckDeletable,
      /**
       * The tool that owns the CR (`'Helm'`, `'Flux'`, `'agentlab'`, …), when
       * that is what withholds the affordance — for the page to explain. None
       * while it may be the installation's own model (`isEditOwnerUndecided`).
       */
      owner: platformUndecided ? undefined : owner,
      deleteModelConfig,
      isDeleting: mutation.isPending,
      error: mutation.error as Error | null,
      /** The pull request the delete opened, in mode commit. */
      pullRequest: mutation.data?.commit,
      reset,
    }),
    [
      modelConfig,
      owner,
      platformUndecided,
      isAllowed,
      isCheckingPermission,
      checkError,
      recheckDeletable,
      deleteModelConfig,
      mutation.isPending,
      mutation.error,
      mutation.data,
      reset,
    ],
  );
}

/** What {@link useDeleteModelConfig} hands to the confirmation UI. */
export type UseDeleteModelConfigResult = ReturnType<
  typeof useDeleteModelConfig
>;
