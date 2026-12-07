import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@backstage/core-plugin-api';
import { toastApiRef, useRouteRef } from '@backstage/frontend-plugin-api';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';
import { ModelConfig } from '@giantswarm/backstage-plugin-kubernetes-react';

import {
  credentialFormOf,
  type CredentialCommit,
  type CredentialResourceResult,
  preparedCredentialOperation,
} from '../lib/credentialOperations';
import { modeArgument, type OrganizationNamespace } from '../lib/organizations';
import {
  musterAgentManagerModelConfigsQueryKey,
  musterOrganizationConnectorsQueryKey,
} from '../lib/queryKeys';
import {
  modelCredentialsRouteRef,
  organizationCredentialsRouteRef,
} from '../routes';
import { useAgentManagerClient } from './useAgentManager';
import { useOrganizationContentMode } from './useOrganizationContentMode';
import { readModelKeyReference } from './modelKeyReference';

/**
 * What is asked of agent-manager: a new key for a model (its Secret and key
 * read from the model first), or a new value for one key of a credential
 * Secret (a connector's, as `list_organization_connectors` names it).
 */
export type CredentialRequest =
  | { kind: 'model-key'; name: string }
  | { kind: 'credential'; secret: string; key: string };

/**
 * Asks agent-manager, as the person, for a new key or credential value for
 * an existing object (`replace_organization_credential`, which writes the
 * Secret only, never the object). The
 * tool takes no value; it prepares a credential request and answers its id
 * (`credentialOperation`), and the person is taken to the portal's own form
 * for that id. agent-manager's own link (`credentials[].formUrl`) is never
 * followed. An answer without a request (the credential already exists) is
 * a finished write: the lists are read again.
 *
 * The write's mode follows the organization ({@link useOrganizationContentMode}):
 * by pull request for one applied from git where agent-manager opens pull
 * requests, and the credential form then says so. An answer with a pull
 * request and no request is the pull request opened (`commit`).
 */
export function useOrganizationCredentialRequest(
  installation: string,
  /**
   * The organization the request is for, with its organization namespace;
   * with `public`, its public namespace instead, whose model and key its
   * admins set.
   */
  organization: OrganizationNamespace & { public?: boolean },
) {
  const client = useAgentManagerClient(installation);
  const contentMode = useOrganizationContentMode();
  const kubernetesApi = useApi(kubernetesApiRef);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const formLink = useRouteRef(organizationCredentialsRouteRef);
  const modelFormLink = useRouteRef(modelCredentialsRouteRef);
  const toastApi = useApi(toastApiRef);

  const send = async (request: CredentialRequest) => {
    if (!client) {
      throw new Error('agent-manager is not reachable on this installation.');
    }
    const { namespace } = organization;
    // The public namespace goes out with `public: true`, by its
    // organization's name, as every organization tool takes it.
    const place = organization.public ? { public: true } : {};
    const requestId = crypto.randomUUID();
    const mode = modeArgument(await contentMode(installation, namespace));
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
      result: CredentialResourceResult;
      form?: string;
      /** The pull request a write in mode commit opened. */
      commit?: CredentialCommit;
    },
    Error,
    CredentialRequest
  >({
    event: null,
    untrackedReason:
      'Only prepares a credential request: the credential form reports the save (AgentPlatform.organizationCredentialSaved).',
    mutationFn: async request => {
      const result = await send(request);
      const operation = preparedCredentialOperation(result);
      if (!operation) {
        return result.commit ? { result, commit: result.commit } : { result };
      }
      // A model's request opens where every model's does, wherever it was
      // started; a connector's stays under its organization.
      const unavailable =
        'The credential form is not configured. Ask the portal administrator to enable the organization credential route, then start again.';
      const form =
        request.kind === 'credential'
          ? credentialFormOf(
              formLink,
              {
                installation,
                name: organization.organization,
                operation,
              },
              unavailable,
            )
          : credentialFormOf(
              modelFormLink,
              {
                installation,
                namespace: organization.namespace,
                operation,
              },
              unavailable,
            );
      return { result, form };
    },
    onSuccess: ({ form, commit }, request) => {
      if (form) {
        navigate(form);
        return undefined;
      }
      // Nothing is written yet: the dialog shows the pull request.
      if (commit) {
        return undefined;
      }
      toastApi.post({
        title: 'Credential request completed',
        status: 'success',
        timeout: 5000,
      });
      return Promise.all([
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
        // The model's own page reads it from the cluster.
        ...(request.kind === 'model-key'
          ? [
              queryClient.invalidateQueries({
                predicate: ({ queryKey }) =>
                  queryKey[0] === 'cluster' &&
                  queryKey[1] === installation &&
                  queryKey.includes(ModelConfig.group) &&
                  queryKey.includes(ModelConfig.plural),
              }),
            ]
          : []),
      ]);
    },
  });
}
