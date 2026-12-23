import { useApi } from '@backstage/core-plugin-api';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { useQueryClient } from '@tanstack/react-query';
import type { ModelConfig } from '@giantswarm/backstage-plugin-kubernetes-react';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';

import {
  type CommitResult,
  finishedWrite,
  KeyNotSavedError,
} from '../lib/resourceResults';
import {
  isVertexAIProvider,
  modelConfigFormChanged,
  MODEL_MANAGER_MANAGED_BY,
  modelConfigFormValues,
  modelPlaceArguments,
  providerHasEndpoint,
  type ModelConfigFormValues,
} from '../lib/modelConfigs';
import {
  modeArgument,
  modelNameTakenMessage,
  type OrganizationNamespace,
} from '../lib/organizations';
import {
  changedModelSettingsArguments,
  type ModelSettingsArguments,
  modelSettingRefusal,
  newModelSettingsArguments,
} from '../lib/modelSettings';
import {
  AgentManagerError,
  AgentManagerNotConnectedError,
} from '../lib/agentManager';
import {
  credentialRequestErrorMessage,
  ModelGitOpsNameError,
} from '../lib/credentialRequestErrors';
import {
  PortalSessionEndedError,
  useMusterPluginApi,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  type AgentModelWriteTool,
  createModel,
  type ModelFields,
  modelManagerAcceptsWriteArguments,
  replaceModelKey,
  updateModel,
  setDefaultModel,
} from '../apis/ModelManagerToolsClient';
import {
  MODEL_MANAGER_TOOLS,
  ModelManagerNotConnectedError,
  ModelManagerToolError,
} from '../lib/modelManagerBackends';
import { useOrganizationDirectory } from '../components/OrganizationDirectoryProvider';
import { invalidateModelReads, readDefaultMarks } from './defaultModelWrites';
import { modelScopeRefusal, platformModelsUnknown } from './modelScope';
import { modelKeyReference, type ModelKeyReference } from './modelKeyReference';
import { useAgentManagerClient } from './useAgentManager';
import { useEnsureModelOperations } from './useEnsureModelOperations';
import { useOrganizationContentMode } from './useOrganizationContentMode';

export type SaveOrganizationModelInput = {
  /**
   * The organization namespace the model is in, or goes to; with `public`,
   * the organization's public namespace (`modelOrganizationOf`), whose
   * models go out with `public: true`.
   */
  organization?: OrganizationNamespace & { public?: boolean };
  namespace?: string;
  values: ModelConfigFormValues;
  /** The model being edited, as last read; absent for a create. */
  original?: ModelConfig;
  /**
   * Edit only: what the form opened with. The save sends what differs from
   * it, never a field someone else changed since. Default: `original`'s.
   */
  initialValues?: ModelConfigFormValues;
  /** Create only: move the organization's default mark to the new model. */
  makeDefault?: boolean;
  /**
   * Create only: no model of the namespace carries the default mark, so the
   * new one becomes the default. The marks are read again once the model is
   * added; agent-manager's list cannot say it, as it reports no default for
   * several marks either.
   */
  defaultIfNone?: boolean;
  /** Create only: a key already used by a model in the same organization namespace. */
  existingCredential?: ModelKeyReference;
  /** Edit only: ask the person for a new key. */
  replaceKey?: boolean;
};

export type SaveOrganizationModelResult = {
  /** Whether the organization's default model is this one after the write. */
  isDefault: boolean;
  /** Create only: why the model that was added is not the default. */
  defaultProblem?: string;
  /** Edit only: the model's own fields are changed, live. */
  changed?: boolean;
  /** Edit only: the new key is saved, live. */
  keyReplaced?: boolean;
  /**
   * Edit only: the new key's own pull request, when the change opened one
   * too (`commit`).
   */
  keyCommit?: CommitResult;
  /**
   * The pull request the write opened, in mode commit: nothing is written
   * live until it is merged.
   */
  commit?: CommitResult;
};

/**
 * Creates or changes a model of an organization or of the installation, as
 * the person. The portal writes no Secret and sends no key: a write that needs
 * one asks the person for it on credential-api's page, in a new window, and
 * answers once it is saved there. Each write is finished when its call answers.
 *
 * model-manager writes the model where the installation's has the tools
 * (`create_model`, `update_model`, `replace_model_key`). agent-manager writes
 * it elsewhere, and in two cases: a changed TLS verification, which
 * model-manager has no input for, and mode commit, unless model-manager wrote
 * the model. Each manager edits only the files in its own directory of the
 * repository, so a model stays with the one that added its file. agent-manager
 * refuses a model that model-manager wrote, so an edit of one that
 * model-manager cannot save is refused before anything is written.
 *
 * A stored key is never sent to another address: a changed endpoint of a model
 * with a key is saved together with its new key, by `replace_model_key` and
 * before the other changes, or refused before anything is written.
 *
 * Through agent-manager:
 *
 * - A create is `set_organization_model`. A new key uses URL elicitation.
 *   Reuse sends the selected Secret and key reference. It first reads the namespace's
 *   models, for a quick answer on a name that is taken. It sends `create`
 *   where the installation's tool takes it, so a model of that name made
 *   since that read is refused (`already_exists`), not changed; an older
 *   agent-manager has only the read.
 * - An edit's change of the model id is `set_organization_model` (it asks
 *   for the key only when the key Secret is missing).
 * - A new key is `replace_organization_credential` on the Secret and key the
 *   model reads: it writes the Secret only, for every object that reads it.
 *   With a change too, the change is written first, then the key asked for.
 *
 * An organization's model also has its settings (the token limit and prompt
 * caching), sent only where the installation's tool takes them: a create
 * sends those of its provider, an edit only the ones the person changed, as
 * it sends the display name only when it changed. An omitted argument keeps
 * the stored value.
 *
 * An organization's model is written in its organization's mode
 * ({@link useOrganizationContentMode}): by pull request for one applied from
 * git where agent-manager opens pull requests, the new key too.
 *
 * The provider of an existing model does not change here: the stored key is
 * the old provider's, and agent-manager cannot write a new provider and its
 * new key in one step, so either order leaves the model on a key of the
 * wrong provider for a while.
 */
export function useSaveOrganizationModel(installation: string | undefined) {
  const client = useAgentManagerClient(installation);
  const musterApi = useMusterPluginApi();
  const kubernetesApi = useApi(kubernetesApiRef);
  const ensureModelOperations = useEnsureModelOperations();
  const contentMode = useOrganizationContentMode();
  const organizations = useOrganizationDirectory();
  const queryClient = useQueryClient();

  const mutation = useTrackedMutation<
    SaveOrganizationModelResult,
    Error,
    SaveOrganizationModelInput
  >({
    // A pull request writes nothing live until it is merged.
    event: ({ changed, keyReplaced, commit }, { original }) => {
      if (original) {
        return changed || keyReplaced
          ? { name: 'AgentPlatform.modelUpdated', attributes: {} }
          : null;
      }
      return commit
        ? null
        : { name: 'AgentPlatform.modelCreated', attributes: {} };
    },
    mutationFn: async ({
      organization,
      namespace: requestedNamespace,
      values,
      original,
      initialValues,
      makeDefault = false,
      defaultIfNone = false,
      replaceKey = false,
      existingCredential,
    }) => {
      if (!client || !installation) {
        throw new Error(
          'agent-manager is not reachable on this installation. Models are saved through it.',
        );
      }
      // A model of no organization is the installation's, in the platform's
      // namespace its `get_info` names: never written on a guess.
      const namespace =
        organization?.namespace ??
        requestedNamespace ??
        organizations.platformNamespaceOf(installation);
      if (!namespace) {
        throw new Error(platformModelsUnknown(organizations, installation));
      }
      // The organization, by its name, as the model tools take it: the one
      // given, or the one the listing names for the namespace.
      const organizationName =
        organization?.organization ??
        organizations.directory.get(namespace)?.organization;
      // A model of the organization's public namespace goes out with
      // `public: true`: the name alone is the organization namespace.
      const place = modelPlaceArguments(
        organizationName
          ? { organization: organizationName, public: organization?.public }
          : undefined,
      );
      const scopeRefusal = organization
        ? undefined
        : modelScopeRefusal(organizations, installation, namespace);
      if (scopeRefusal) throw new Error(scopeRefusal);
      // An organization's model follows its organization; the
      // installation's models, which are no organization's, are live. Read
      // at the first write, once.
      let mode: Promise<{ mode?: 'commit' }> | undefined;
      const modeOf = () =>
        (mode ??= contentMode(installation, namespace).then(modeArgument));
      const setModel = async (
        request: Parameters<typeof client.setOrganizationModel>[0],
        {
          create = false,
          modelSettings = {},
        }: { create?: boolean; modelSettings?: ModelSettingsArguments } = {},
      ) => {
        const { createOnly, settings, dryRun } =
          await ensureModelOperations(installation);
        const writeMode = await modeOf();
        const argumentsForWrite = {
          ...request,
          ...place,
          ...(create && createOnly ? { create: true } : {}),
          ...(settings ? modelSettings : {}),
          ...writeMode,
        };
        try {
          if (
            dryRun &&
            writeMode.mode === 'commit' &&
            create &&
            !request.noCredential &&
            !request.credentialSecret
          ) {
            finishedWrite(
              await client.setOrganizationModel({
                ...argumentsForWrite,
                dryRun: true,
              }),
            );
          }
          return finishedWrite(
            await client.setOrganizationModel(argumentsForWrite),
          );
        } catch (error) {
          if (
            create &&
            error instanceof AgentManagerError &&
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
          throw modelSettingRefusal(error, request.provider) ?? error;
        }
      };
      const initial = original
        ? (initialValues ?? modelConfigFormValues(original))
        : undefined;
      const changesTls =
        !organization &&
        providerHasEndpoint(values.provider) &&
        values.insecureSkipTlsVerify !==
          (initial?.insecureSkipTlsVerify ?? false);
      const isManagedByModelManager =
        original?.getLabels()?.['app.kubernetes.io/managed-by'] ===
        MODEL_MANAGER_MANAGED_BY;
      const modelManagerTakes = async (
        tool: AgentModelWriteTool,
        args: Record<string, unknown>,
      ) =>
        musterApi !== undefined &&
        ((await modeOf()).mode !== 'commit' || isManagedByModelManager) &&
        (await modelManagerAcceptsWriteArguments(musterApi, installation, {
          tool,
          inputs: Object.keys({ ...args, ...place, ...(await modeOf()) }),
          namespace,
          place,
          name: original?.getName(),
        }));
      const configuration = {
        ...vertexFields(values),
        ...(!organization && providerHasEndpoint(values.provider)
          ? {
              endpoint: values.endpoint.trim(),
              insecureSkipTLSVerify: values.insecureSkipTlsVerify,
            }
          : {}),
      };

      if (!original) {
        const name = values.name.trim();
        // The fresh read gives immediate feedback; create guards the write race.
        const existing = await client.listModelConfigs(namespace);
        if (existing.some(model => model.name === name)) {
          throw new Error(modelNameTakenMessage(namespace, name));
        }
        if (
          existingCredential &&
          (!organization ||
            !existing.some(
              model =>
                model.namespace === namespace &&
                model.provider === values.provider &&
                model.accepted === true &&
                model.resolvedRefs === true &&
                model.credentialSecret === existingCredential.secret &&
                model.credentialKey === existingCredential.key,
            ))
        ) {
          throw new Error(
            'The selected key is no longer available for this provider in the organization namespace. Choose a key again.',
          );
        }
        const fields = {
          provider: values.provider,
          model: values.model.trim(),
          displayName: values.displayName.trim(),
          ...vertexFields(values),
          ...(configuration.endpoint
            ? { baseUrl: configuration.endpoint }
            : {}),
          // For the installation's models too: agent-manager turns prompt caching
          // on for every new Anthropic model, model-manager only when asked.
          ...newModelSettingsArguments(values.provider, values),
          ...newModelCredential(values, existingCredential),
        };
        if (
          musterApi &&
          !changesTls &&
          (await modelManagerTakes(MODEL_MANAGER_TOOLS.createModel, fields)) &&
          (!(makeDefault || defaultIfNone) ||
            (await modelManagerTakes(MODEL_MANAGER_TOOLS.setDefaultModel, {})))
        ) {
          const target = { name, ...place };
          const answer = await createModel(musterApi, installation, {
            ...target,
            ...fields,
          }).catch(error => {
            // Someone made a model of that name since the read.
            if (
              error instanceof ModelManagerToolError &&
              error.code === 'conflict' &&
              error.message.includes('already exists')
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
                (await readDefaultMarks(kubernetesApi, installation, namespace))
                  .length === 0);
            if (setsDefault) {
              await setDefaultModel(musterApi, installation, target);
            }
            return {
              isDefault: setsDefault || answer.model?.default === true,
            };
          } catch (error) {
            return {
              isDefault: false,
              defaultProblem: `Make it the default on its page. ${(error as Error).message}`,
            };
          }
        }
        const result = await setModel(
          {
            namespace,
            name,
            ...configuration,
            displayName: values.displayName.trim(),
            noCredential: values.provider === 'Ollama' || values.noCredential,
            provider: values.provider,
            model: values.model.trim(),
            ...(existingCredential && {
              credentialSecret: existingCredential.secret,
              credentialKey: existingCredential.key,
            }),
            ...(makeDefault ? { default: true } : {}),
            requestId: crypto.randomUUID(),
          },
          {
            create: true,
            modelSettings: organization
              ? newModelSettingsArguments(values.provider, values)
              : {},
          },
        ).catch(error => {
          // Someone made a model of that name since the read.
          if (
            error instanceof AgentManagerError &&
            error.code === 'already_exists'
          ) {
            throw new Error(modelNameTakenMessage(namespace, name), {
              cause: error,
            });
          }
          throw error;
        });
        return {
          isDefault: result.defaultModel === name,
          ...(result.commit ? { commit: result.commit } : {}),
        };
      }

      const name = original.getName();
      if (values.provider !== original.getProvider()) {
        throw new Error(
          'An organization’s model keeps its provider: its key is the provider’s. Add a model for the other provider instead.',
        );
      }
      const model = values.model.trim();
      if (!initial)
        throw new Error('This provider cannot be edited through this form.');
      const newEndpoint =
        !organization &&
        original.getApiKeySecret() &&
        values.endpoint.trim() !== initial.endpoint.trim()
          ? values.endpoint.trim()
          : undefined;
      if (newEndpoint !== undefined) {
        if (!replaceKey) {
          throw new Error(
            'The new endpoint needs its key: turn on "Enter a new key".',
          );
        }
        if (changesTls) {
          throw new Error(
            'Save the endpoint and the TLS verification one after the other: the endpoint is saved together with its key. Nothing was saved.',
          );
        }
      }
      const newEndpointArgument =
        newEndpoint === undefined ? {} : { baseUrl: newEndpoint };
      const modelManagerReplacesKey =
        replaceKey &&
        (await modelManagerTakes(MODEL_MANAGER_TOOLS.replaceModelKey, {
          requestId: '',
          ...newEndpointArgument,
        }));
      if (replaceKey && !modelManagerReplacesKey) {
        if (newEndpoint !== undefined) {
          throw new Error(
            'Model Manager on this installation cannot save an endpoint together with its key yet. Add a new model for the endpoint instead. Nothing was saved.',
          );
        }
        if (isManagedByModelManager) {
          throw new Error(
            'Model Manager added this model and cannot replace its key on this installation yet. Nothing was saved.',
          );
        }
      }
      // The endpoint is saved with the new key, not with the other changes.
      const edited =
        newEndpoint === undefined
          ? values
          : { ...values, endpoint: initial.endpoint };
      const fields = changedModelFields(edited, initial, Boolean(organization));
      const changesModel = modelConfigFormChanged(edited, initial);
      if (
        changesModel &&
        modelManagerReplacesKey &&
        (await modeOf()).mode === 'commit'
      ) {
        throw new Error(
          'The other changes and the new key would be two pull requests for the same file. Save the other changes first, and enter the new key once that pull request is merged and applied. Nothing was saved.',
        );
      }
      const modelManagerUpdates =
        changesModel &&
        !changesTls &&
        (await modelManagerTakes(MODEL_MANAGER_TOOLS.updateModel, fields));
      if (changesModel && !modelManagerUpdates && isManagedByModelManager) {
        throw new Error(
          `Model Manager added this model and cannot change ${
            changesTls ? 'its TLS verification' : 'all of these fields'
          } on this installation yet. Nothing was saved.`,
        );
      }
      const saveChanges = async (): Promise<{
        isDefault: boolean;
        changed: boolean;
        commit?: CommitResult;
      }> => {
        if (musterApi && modelManagerUpdates) {
          if (Object.keys(fields).length === 0) {
            return { isDefault: false, changed: false };
          }
          const { model: updated, commit } = await updateModel(
            musterApi,
            installation,
            { name, ...place, ...fields, ...(await modeOf()) },
          ).catch(error => {
            throw modelSettingRefusal(error, values.provider) ?? error;
          });
          return {
            isDefault: updated?.default === true,
            changed: !commit,
            ...(commit && { commit }),
          };
        }
        const displayName = values.displayName.trim();
        const { defaultModel, commit } = await setModel(
          {
            namespace,
            name,
            provider: values.provider,
            model,
            ...vertexFields(values),
            // Only what changed: an endpoint moved since this form opened
            // must not come back beside the key of the new one.
            ...(!organization &&
            edited.endpoint.trim() !== initial.endpoint.trim()
              ? { endpoint: edited.endpoint.trim() }
              : {}),
            ...(changesTls
              ? { insecureSkipTLSVerify: values.insecureSkipTlsVerify }
              : {}),
            // An omitted display name keeps the stored one; "" removes it.
            ...(displayName !== initial.displayName.trim()
              ? { displayName }
              : {}),
            noCredential: !original.getApiKeySecret(),
            requestId: crypto.randomUUID(),
          },
          {
            modelSettings: organization
              ? changedModelSettingsArguments(values.provider, values, initial)
              : {},
          },
        );
        // A pull request writes nothing live until it is merged.
        return {
          isDefault: defaultModel === name,
          changed: !commit,
          ...(commit && { commit }),
        };
      };
      // A new endpoint and its key go first: the other changes may be for that
      // endpoint only, and a cancelled key entry leaves the model as it was.
      const keyFirst = newEndpoint !== undefined;
      const before =
        changesModel && !keyFirst
          ? await saveChanges()
          : { isDefault: false, changed: false };
      if (!replaceKey) {
        return before;
      }
      let keyCommit: CommitResult | undefined;
      try {
        const replace = async () => {
          const requestId = crypto.randomUUID();
          const writeMode = await modeOf();
          if (musterApi && modelManagerReplacesKey) {
            return replaceModelKey(musterApi, installation, {
              name,
              ...place,
              requestId,
              ...newEndpointArgument,
              ...writeMode,
            });
          }
          return client.replaceOrganizationCredential({
            namespace,
            ...place,
            ...modelKeyReference(original),
            requestId,
            ...writeMode,
          });
        };
        keyCommit = finishedWrite(await replace()).commit;
      } catch (error) {
        if (!before.changed && !before.commit) {
          // Nothing was written: the page says why, with the sign-in to
          // the manager or the refusal of a person without the right.
          if (
            error instanceof AgentManagerNotConnectedError ||
            error instanceof ModelManagerNotConnectedError ||
            error instanceof ModelManagerToolError ||
            error instanceof PortalSessionEndedError ||
            error instanceof KeyNotSavedError ||
            (error instanceof AgentManagerError && error.code === 'forbidden')
          ) {
            throw error;
          }
          throw new Error(credentialRequestErrorMessage(error as Error), {
            cause: error,
          });
        }
        // A refused portal session: the change before it was saved, so the
        // session message's "nothing was sent" does not stand here.
        let why = '';
        if (error instanceof PortalSessionEndedError) {
          why =
            ' Your portal session ended: reload the page to sign in again, then ask for the new key.';
        } else if (!(error instanceof KeyNotSavedError)) {
          why = ` ${credentialRequestErrorMessage(error as Error)}`;
        }
        await invalidateModelReads(queryClient, installation, namespace);
        throw new Error(
          before.commit?.pullRequest
            ? `The pull request with the model change is opened (${before.commit.pullRequest}), but the new key was not saved.${why}`
            : `The model change is saved, but the new key was not saved.${why}`,
          { cause: error },
        );
      }
      if (!changesModel || !keyFirst) {
        const { isDefault, changed, commit } = before;
        return {
          isDefault,
          changed,
          keyReplaced: !keyCommit,
          ...(commit || keyCommit ? { commit: commit ?? keyCommit } : {}),
          ...(commit && keyCommit ? { keyCommit } : {}),
        };
      }
      try {
        return { ...(await saveChanges()), keyReplaced: true };
      } catch (error) {
        await invalidateModelReads(queryClient, installation, namespace);
        throw new Error(
          // The form still compares with the former endpoint, so a second save
          // from it would ask for the key again.
          `The endpoint and its key are saved, but the other changes are not. Reload the page before you save them again. ${(error as Error).message}`,
          { cause: error },
        );
      }
    },
    onSuccess: (
      { changed, keyReplaced },
      { organization, namespace, original },
    ) => {
      // Invalidate rather than edit the cache: the QueryClient is persisted.
      const wrote = original ? changed || keyReplaced : true;
      if (!installation || !wrote) {
        return undefined;
      }
      const written =
        organization?.namespace ??
        namespace ??
        organizations.platformNamespaceOf(installation);
      return written
        ? invalidateModelReads(queryClient, installation, written)
        : undefined;
    },
  });

  return {
    save: mutation.mutateAsync,
    isSaving: mutation.isPending,
    error: mutation.error,
    reset: mutation.reset,
  };
}

/** The Google project and location of a Vertex AI model. */
function vertexFields(values: ModelConfigFormValues): {
  projectID?: string;
  location?: string;
} {
  return isVertexAIProvider(values.provider)
    ? {
        projectID: values.projectID.trim(),
        location: values.location.trim(),
      }
    : {};
}

/** Where `create_model` takes a new model's key from. */
function newModelCredential(
  values: ModelConfigFormValues,
  existing: ModelKeyReference | undefined,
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
  organization: boolean,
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
    ...(!organization && changed('endpoint')
      ? { baseUrl: values.endpoint.trim() }
      : {}),
    ...(organization
      ? changedModelSettingsArguments(values.provider, values, initial)
      : {}),
  };
}
