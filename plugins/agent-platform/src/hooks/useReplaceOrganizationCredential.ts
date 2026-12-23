import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@backstage/core-plugin-api';
import { toastApiRef } from '@backstage/frontend-plugin-api';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';
import { ModelConfig } from '@giantswarm/backstage-plugin-kubernetes-react';
import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';

import {
  canWriteThroughModelManager,
  replaceModelKey,
} from '../apis/ModelManagerToolsClient';
import { replaceConnectorCredential } from '../lib/connectorCredentials';
import {
  type CommitResult,
  type ResourceResult,
  finishedWrite,
} from '../lib/resourceResults';
import { MODEL_MANAGER_TOOLS } from '../lib/modelManagerBackends';
import { modeArgument, type OrganizationNamespace } from '../lib/organizations';
import {
  musterAgentManagerModelConfigsQueryKey,
  musterOrganizationConnectorsQueryKey,
} from '../lib/queryKeys';
import { useAgentManagerClient } from './useAgentManager';
import { useOrganizationContentMode } from './useOrganizationContentMode';
import { readModelKeyReference } from '../lib/modelKeyReference';
import { CONNECTOR_CREDENTIALS_QUERY_KEY } from './useConnectorCredentials';

/**
 * What is asked for: a new key for a model, or a new value for one key of a credential
 * Secret named by a ModelConfig or EgressPolicy. The selected key identifies
 * the replacement; agent-manager can require every key used in the Secret.
 */
export type CredentialReplacement =
  | { kind: 'model-key'; name: string }
  | { kind: 'credential'; secret: string; key: string }
  | { kind: 'connector-credential'; secret: string };

/**
 * Asks, as the person, for a new key or credential value for an existing
 * object. A model's key goes through model-manager's `replace_model_key`
 * where the installation has it, which gives the model a Secret of its own.
 * Everything else goes through agent-manager's
 * `replace_organization_credential`, which writes the Secret only, never the
 * object. Neither tool takes a value: the person enters
 * it on credential-api's page, in a new window, and the call answers once it
 * is saved there. The lists are then read again.
 *
 * The write's mode follows the organization ({@link useOrganizationContentMode}):
 * by pull request for one applied from git where agent-manager opens pull
 * requests. An answer with a pull request is the pull request opened
 * (`commit`).
 */
export function useReplaceOrganizationCredential(
  installation: string,
  /**
   * The organization the replacement is for, with its organization namespace;
   * with `public`, its public namespace instead, whose model and key its
   * admins set.
   */
  organization: OrganizationNamespace & { public?: boolean },
) {
  const client = useAgentManagerClient(installation);
  const musterApi = useMusterPluginApi();
  const contentMode = useOrganizationContentMode();
  const kubernetesApi = useApi(kubernetesApiRef);
  const queryClient = useQueryClient();
  const toastApi = useApi(toastApiRef);

  const send = async (request: CredentialReplacement) => {
    const { namespace } = organization;
    // The public namespace goes out with `public: true`, by its
    // organization's name, as every organization tool takes it.
    const place = organization.public ? { public: true as const } : {};
    const requestId = crypto.randomUUID();
    const mode = modeArgument(await contentMode(installation, namespace));
    if (request.kind === 'connector-credential') {
      if (!musterApi) {
        throw new Error(
          'connector-manager is not reachable on this installation.',
        );
      }
      return replaceConnectorCredential(musterApi, installation, {
        name: request.secret,
        organization: organization.organization,
        ...place,
        requestId,
        ...mode,
      });
    }
    if (request.kind === 'model-key' && musterApi) {
      const owner = { organization: organization.organization, ...place };
      if (
        await canWriteThroughModelManager(musterApi, installation, {
          tool: MODEL_MANAGER_TOOLS.replaceModelKey,
          inputs: ['requestId', ...Object.keys(mode)],
          namespace,
          place: owner,
          name: request.name,
          opensPages: true,
        })
      ) {
        return replaceModelKey(musterApi, installation, {
          name: request.name,
          ...owner,
          requestId,
          ...mode,
        });
      }
    }
    if (!client) {
      throw new Error('agent-manager is not reachable on this installation.');
    }
    switch (request.kind) {
      case 'model-key': {
        // A rotation writes the Secret only: the model is not sent again.
        const { secret, key } = await readModelKeyReference({
          kubernetesApi,
          installation,
          namespace,
          name: request.name,
        });
        return client.replaceOrganizationCredential({
          namespace,
          organization: organization.organization,
          ...place,
          secret,
          key,
          requestId,
          ...mode,
        });
      }
      default:
        return client.replaceOrganizationCredential({
          namespace,
          organization: organization.organization,
          ...place,
          secret: request.secret,
          key: request.key,
          requestId,
          ...mode,
        });
    }
  };

  return useTrackedMutation<
    {
      result: ResourceResult;
      /** The pull request a write in mode commit opened. */
      commit?: CommitResult;
    },
    Error,
    CredentialReplacement
  >({
    event: ({ commit }) => ({
      name: 'AgentPlatform.organizationCredentialSaved',
      attributes: { mode: commit ? 'commit' : 'apply' },
    }),
    mutationFn: async request => {
      const result = finishedWrite(await send(request));
      return result.commit ? { result, commit: result.commit } : { result };
    },
    onSuccess: ({ commit }) => {
      // Nothing is written live yet: the dialog shows the pull request.
      if (commit) {
        return undefined;
      }
      toastApi.post({
        title: 'Credential saved',
        status: 'success',
        timeout: 5000,
      });
      return Promise.all([
        queryClient.invalidateQueries({
          queryKey: CONNECTOR_CREDENTIALS_QUERY_KEY,
        }),
        queryClient.invalidateQueries({
          queryKey: musterAgentManagerModelConfigsQueryKey(
            installation,
            organization.namespace,
          ),
        }),
        queryClient.invalidateQueries({
          queryKey: musterOrganizationConnectorsQueryKey(
            installation,
            organization.organization,
          ),
        }),
        queryClient.invalidateQueries({
          predicate: ({ queryKey }) =>
            queryKey[0] === 'cluster' &&
            queryKey[1] === installation &&
            queryKey.includes(ModelConfig.group) &&
            queryKey.includes(ModelConfig.plural),
        }),
      ]);
    },
  });
}
