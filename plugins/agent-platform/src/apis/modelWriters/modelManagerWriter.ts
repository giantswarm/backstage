import type { ModelConfig } from '@giantswarm/backstage-plugin-kubernetes-react';
import type { MusterApi } from '@giantswarm/backstage-plugin-muster-react';

import { markedIn } from '../../lib/defaultModel';
import {
  changesTlsVerification,
  isManagedByModelManager,
  type ModelConfigFormValues,
  providerHasEndpoint,
  vertexFields,
} from '../../lib/modelConfigs';
import {
  MODEL_MANAGER_TOOLS,
  ModelManagerToolError,
} from '../../lib/modelManagerBackends';
import {
  changedModelSettingsArguments,
  modelSettingRefusal,
  newModelSettingsArguments,
} from '../../lib/modelSettings';
import { modelNameTakenMessage } from '../../lib/organizations';
import {
  type AgentModelWriteTool,
  canWriteThroughModelManager,
  createModel,
  type ModelFields,
  replaceModelKey,
  setDefaultModel,
  updateModel,
} from '../ModelManagerToolsClient';
import type { ModelWriter, ModelWriteScope, NewModel } from './types';

/**
 * Writes models through model-manager.
 *
 * In mode commit it takes only the models it wrote: each manager edits only
 * the files in its own directory of the repository. It has no input for the
 * TLS verification of an endpoint.
 */
export function modelManagerWriter(
  musterApi: MusterApi,
  scope: ModelWriteScope,
  /** The models of the scope's namespace, read fresh. */
  readModels: () => Promise<ModelConfig[]>,
): ModelWriter {
  const { installation, namespace, place, isOrganizationModel } = scope;

  const takes = async (
    tool: AgentModelWriteTool,
    args: Record<string, unknown>,
    original?: ModelConfig,
  ) => {
    const mode = await scope.mode();
    if (
      mode.mode === 'commit' &&
      !(original && isManagedByModelManager(original))
    ) {
      return false;
    }
    return canWriteThroughModelManager(musterApi, installation, {
      tool,
      inputs: Object.keys({ ...args, ...mode }),
      namespace,
      place,
      name: original?.getName(),
      opensPages: true,
    });
  };

  return {
    keyChangesModelManifest: true,

    canCreate: async model =>
      !changesTlsVerification(model.values, undefined, isOrganizationModel) &&
      (await takes(
        MODEL_MANAGER_TOOLS.createModel,
        newModelFields(model, isOrganizationModel),
      )) &&
      (!(model.makeDefault || model.defaultIfNone) ||
        (await takes(MODEL_MANAGER_TOOLS.setDefaultModel, {}))),

    create: async model => {
      const { name, values, makeDefault, defaultIfNone } = model;
      const target = { name, ...place };
      const answer = await createModel(musterApi, installation, {
        ...target,
        ...newModelFields(model, isOrganizationModel),
      }).catch(error => {
        if (
          error instanceof ModelManagerToolError &&
          (error.code === 'already_exists' ||
            // model-manager 2.2.0-rc.39 and older.
            (error.code === 'conflict' &&
              error.message.includes('already exists')))
        ) {
          throw new Error(modelNameTakenMessage(namespace, name), {
            cause: error,
          });
        }
        throw modelSettingRefusal(error, values.provider) ?? error;
      });
      // Entering the key takes a while: a mark someone set meanwhile stays,
      // unless the person asked for this model.
      try {
        const setsDefault =
          makeDefault ||
          (defaultIfNone &&
            markedIn(await readModels(), namespace).length === 0);
        if (setsDefault) {
          await setDefaultModel(musterApi, installation, target);
        }
        return { isDefault: setsDefault || answer.model?.default === true };
      } catch (error) {
        return {
          isDefault: false,
          defaultProblem: `Make it the default on its page. ${(error as Error).message}`,
        };
      }
    },

    canUpdate: async ({ original, values, initial }) =>
      !changesTlsVerification(values, initial, isOrganizationModel) &&
      (await takes(
        MODEL_MANAGER_TOOLS.updateModel,
        changedModelFields(values, initial, isOrganizationModel),
        original,
      )),

    update: async ({ original, values, initial }) => {
      const { model, commit } = await updateModel(musterApi, installation, {
        name: original.getName(),
        ...place,
        ...changedModelFields(values, initial, isOrganizationModel),
        ...(await scope.mode()),
      }).catch(error => {
        throw modelSettingRefusal(error, values.provider) ?? error;
      });
      return {
        isDefault: model?.default === true,
        changed: !commit,
        ...(commit && { commit }),
      };
    },

    canReplaceKey: ({ original, baseUrl }) =>
      takes(
        MODEL_MANAGER_TOOLS.replaceModelKey,
        { requestId: '', ...(baseUrl !== undefined && { baseUrl }) },
        original,
      ),

    replaceKey: async ({ original, baseUrl }) =>
      replaceModelKey(musterApi, installation, {
        name: original.getName(),
        ...place,
        requestId: crypto.randomUUID(),
        ...(baseUrl !== undefined && { baseUrl }),
        ...(await scope.mode()),
      }),
  };
}

/** The `create_model` arguments beyond the model's name and place. */
function newModelFields(
  { values, existingCredential }: NewModel,
  isOrganizationModel: boolean,
) {
  const baseUrl = values.endpoint.trim();
  return {
    provider: values.provider,
    model: values.model.trim(),
    displayName: values.displayName.trim(),
    ...vertexFields(values),
    ...(!isOrganizationModel && providerHasEndpoint(values.provider) && baseUrl
      ? { baseUrl }
      : {}),
    // For the installation's models too: model-manager turns prompt caching
    // on only when asked.
    ...newModelSettingsArguments(values.provider, values),
    ...newModelCredential(values, existingCredential),
  };
}

/** Where `create_model` takes a new model's key from. */
function newModelCredential(
  values: ModelConfigFormValues,
  existing: NewModel['existingCredential'],
) {
  if (existing) {
    return { credential: { name: existing.secret, key: existing.key } };
  }
  return values.provider === 'Ollama' || values.noCredential
    ? { noCredential: true as const }
    : { requestId: crypto.randomUUID() };
}

/** The `update_model` fields the person changed. */
function changedModelFields(
  values: ModelConfigFormValues,
  initial: ModelConfigFormValues,
  isOrganizationModel: boolean,
): ModelFields {
  const changed = (field: 'model' | 'displayName' | 'endpoint' | 'location') =>
    values[field].trim() !== initial[field].trim();
  return {
    ...(changed('model') ? { model: values.model.trim() } : {}),
    // An empty display name removes the stored one.
    ...(changed('displayName')
      ? { displayName: values.displayName.trim() }
      : {}),
    ...(changed('location') ? { location: values.location.trim() } : {}),
    ...(!isOrganizationModel && changed('endpoint')
      ? { baseUrl: values.endpoint.trim() }
      : {}),
    ...(isOrganizationModel
      ? changedModelSettingsArguments(values.provider, values, initial)
      : {}),
  };
}
