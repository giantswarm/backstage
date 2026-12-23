import { modelKeyReference } from '../../lib/modelKeyReference';
import { AgentManagerError } from '../../lib/agentManager';
import { ModelGitOpsNameError } from '../../lib/credentialRequestErrors';
import {
  changesTlsVerification,
  isManagedByModelManager,
  providerHasEndpoint,
  vertexFields,
} from '../../lib/modelConfigs';
import {
  changedModelSettingsArguments,
  type ModelSettingsArguments,
  modelSettingRefusal,
  newModelSettingsArguments,
} from '../../lib/modelSettings';
import {
  modelNameTakenMessage,
  type ModelOperations,
  type OrganizationModelRequest,
} from '../../lib/organizations';
import { finishedWrite } from '../../lib/resourceResults';
import type { AgentManagerClient } from '../AgentManagerClient';
import type { ModelWriter, ModelWriteScope } from './types';

/**
 * Writes models through agent-manager, which refuses a model model-manager
 * wrote.
 *
 * - A create and a change are `set_organization_model`. A create sends
 *   `create` where the installation's tool takes it, so a model of that name
 *   made meanwhile is refused (`already_exists`), not changed. The settings
 *   (token limit, prompt caching) go only where the tool takes them.
 * - A new key is `replace_organization_credential` on the Secret and key the
 *   model reads: it writes the Secret only, for every object that reads it.
 *   It cannot move the model to another endpoint in the same write.
 */
export function agentManagerWriter(
  client: AgentManagerClient,
  scope: ModelWriteScope,
  /** What the installation's `set_organization_model` takes. */
  operations: () => Promise<ModelOperations>,
): ModelWriter {
  const { installation, namespace, place, isOrganizationModel } = scope;

  const setModel = async (
    request: OrganizationModelRequest,
    settings: ModelSettingsArguments,
    create = false,
  ) => {
    const supported = await operations();
    const mode = await scope.mode();
    const args = {
      ...request,
      ...place,
      ...(create && supported.createOnly ? { create: true } : {}),
      ...(supported.settings && isOrganizationModel ? settings : {}),
      ...mode,
    };
    try {
      if (
        supported.dryRun &&
        mode.mode === 'commit' &&
        create &&
        !request.noCredential &&
        !request.credentialSecret
      ) {
        finishedWrite(
          await client.setOrganizationModel({ ...args, dryRun: true }),
        );
      }
      return finishedWrite(await client.setOrganizationModel(args));
    } catch (error) {
      if (create && error instanceof AgentManagerError) {
        if (error.code === 'already_exists') {
          throw new Error(modelNameTakenMessage(namespace, request.name), {
            cause: error,
          });
        }
        if (
          error.code === 'invalid_request' &&
          error.message.includes(
            `/modelconfig-${request.name}.yaml is a secret file`,
          )
        ) {
          throw new ModelGitOpsNameError(
            installation,
            namespace,
            request.name,
            error,
          );
        }
      }
      throw modelSettingRefusal(error, request.provider) ?? error;
    }
  };

  return {
    keyChangesModelManifest: false,

    canCreate: async () => true,

    create: async ({ name, values, existingCredential, makeDefault }) => {
      const { defaultModel, commit } = await setModel(
        {
          namespace,
          name,
          provider: values.provider,
          model: values.model.trim(),
          displayName: values.displayName.trim(),
          ...vertexFields(values),
          ...(!isOrganizationModel && providerHasEndpoint(values.provider)
            ? {
                endpoint: values.endpoint.trim(),
                insecureSkipTLSVerify: values.insecureSkipTlsVerify,
              }
            : {}),
          noCredential: values.provider === 'Ollama' || values.noCredential,
          ...(existingCredential && {
            credentialSecret: existingCredential.secret,
            credentialKey: existingCredential.key,
          }),
          ...(makeDefault ? { default: true } : {}),
          requestId: crypto.randomUUID(),
        },
        newModelSettingsArguments(values.provider, values),
        true,
      );
      return { isDefault: defaultModel === name, ...(commit && { commit }) };
    },

    canUpdate: async ({ original }) => !isManagedByModelManager(original),

    update: async ({ original, values, initial }) => {
      const name = original.getName();
      const displayName = values.displayName.trim();
      const endpoint = values.endpoint.trim();
      const { defaultModel, commit } = await setModel(
        {
          namespace,
          name,
          provider: values.provider,
          model: values.model.trim(),
          ...vertexFields(values),
          // Only what changed: an endpoint moved since the form opened must
          // not come back beside the key of the new one.
          ...(!isOrganizationModel && endpoint !== initial.endpoint.trim()
            ? { endpoint }
            : {}),
          ...(changesTlsVerification(values, initial, isOrganizationModel)
            ? { insecureSkipTLSVerify: values.insecureSkipTlsVerify }
            : {}),
          // An omitted display name keeps the stored one; "" removes it.
          ...(displayName !== initial.displayName.trim()
            ? { displayName }
            : {}),
          noCredential: !original.getApiKeySecret(),
          requestId: crypto.randomUUID(),
        },
        changedModelSettingsArguments(values.provider, values, initial),
      );
      return {
        isDefault: defaultModel === name,
        changed: !commit,
        ...(commit && { commit }),
      };
    },

    canReplaceKey: async ({ original, baseUrl }) =>
      baseUrl === undefined && !isManagedByModelManager(original),

    replaceKey: async ({ original }) =>
      finishedWrite(
        await client.replaceOrganizationCredential({
          namespace,
          ...place,
          ...modelKeyReference(original),
          requestId: crypto.randomUUID(),
          ...(await scope.mode()),
        }),
      ),
  };
}
