import { useApi } from '@backstage/core-plugin-api';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { useQueryClient } from '@tanstack/react-query';
import type { ModelConfig } from '@giantswarm/backstage-plugin-kubernetes-react';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';

import { type CommitResult, KeyNotSavedError } from '../lib/resourceResults';
import {
  changesTlsVerification,
  modelConfigFormChanged,
  modelConfigFormValues,
  modelPlaceArguments,
  type ModelConfigFormValues,
} from '../lib/modelConfigs';
import {
  modeArgument,
  modelNameTakenMessage,
  type OrganizationNamespace,
} from '../lib/organizations';
import {
  AgentManagerError,
  AgentManagerNotConnectedError,
} from '../lib/agentManager';
import { credentialRequestErrorMessage } from '../lib/credentialRequestErrors';
import {
  PortalSessionEndedError,
  useMusterPluginApi,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  agentManagerWriter,
  type ChangedModel,
  modelManagerWriter,
  type ModelWriter,
  type ModelWriteScope,
} from '../apis/modelWriters';
import {
  ModelManagerNotConnectedError,
  ModelManagerToolError,
} from '../lib/modelManagerBackends';
import { useOrganizationDirectory } from '../components/OrganizationDirectoryProvider';
import { invalidateModelReads, readModelConfigs } from './defaultModelWrites';
import { modelScopeRefusal, platformModelsUnknown } from './modelScope';
import type { ModelKeyReference } from '../lib/modelKeyReference';
import { useAgentManagerClient } from './useAgentManager';
import { useEnsureModelOperations } from './useEnsureModelOperations';
import { useOrganizationContentMode } from './useOrganizationContentMode';

export type SaveModelInput = {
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
   * added.
   */
  defaultIfNone?: boolean;
  /** Create only: a key already used by a model in the same organization namespace. */
  existingCredential?: ModelKeyReference;
  /** Edit only: ask the person for a new key. */
  replaceKey?: boolean;
};

export type SaveModelResult = {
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

/** The first of `writers`, in their order, that takes the write. */
async function firstThat(
  writers: readonly ModelWriter[],
  takes: (writer: ModelWriter) => Promise<boolean>,
): Promise<ModelWriter | undefined> {
  for (const writer of writers) {
    if (await takes(writer)) return writer;
  }
  return undefined;
}

/**
 * Creates or changes a model of an organization or of the installation, as
 * the person. The portal writes no Secret and sends no key: a write that needs
 * one asks the person for it on credential-api's page, in a new window, and
 * answers once it is saved there. Each write is finished when its call answers.
 *
 * Each write goes through the first manager that takes it on this
 * installation ({@link ModelWriter}): model-manager, else agent-manager. A
 * write neither takes is refused before anything is written.
 *
 * A stored key is never sent to another address: a changed endpoint of a model
 * with a key is saved together with its new key and before the other changes,
 * or refused before anything is written. Any other change is written first,
 * then the key asked for.
 *
 * An edit sends only what the person changed. A model is written in its
 * organization's mode ({@link useOrganizationContentMode}): by pull request
 * for one applied from git, the new key too.
 *
 * The provider of an existing model does not change here: the stored key is
 * the old provider's, and no manager writes a new provider and its new key in
 * one step, so either order leaves the model on a key of the wrong provider
 * for a while.
 */
export function useSaveModel(installation: string | undefined) {
  const client = useAgentManagerClient(installation);
  const musterApi = useMusterPluginApi();
  const kubernetesApi = useApi(kubernetesApiRef);
  const ensureModelOperations = useEnsureModelOperations();
  const contentMode = useOrganizationContentMode();
  const organizations = useOrganizationDirectory();
  const queryClient = useQueryClient();

  const mutation = useTrackedMutation<SaveModelResult, Error, SaveModelInput>({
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
      if (!client || !musterApi || !installation) {
        throw new Error(
          'Models cannot be saved: muster is not reachable on this installation.',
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
      const readModels = () =>
        readModelConfigs(kubernetesApi, installation, namespace);
      const writeScope: ModelWriteScope = {
        installation,
        namespace,
        place,
        isOrganizationModel: Boolean(organization),
        mode: modeOf,
      };
      const writers = [
        modelManagerWriter(musterApi, writeScope, readModels),
        agentManagerWriter(client, writeScope, () =>
          ensureModelOperations(installation),
        ),
      ];
      const initial = original
        ? (initialValues ?? modelConfigFormValues(original))
        : undefined;

      if (!original) {
        const name = values.name.trim();
        // The fresh read gives immediate feedback; the write itself refuses a
        // name taken since.
        const existing = await readModels();
        if (existing.some(model => model.getName() === name)) {
          throw new Error(modelNameTakenMessage(namespace, name));
        }
        if (
          existingCredential &&
          (!organization ||
            !existing.some(
              model =>
                model.getProvider() === values.provider &&
                model.getCondition('Accepted')?.status === 'True' &&
                model.getCondition('ResolvedRefs')?.status === 'True' &&
                model.getApiKeySecret() === existingCredential.secret &&
                model.getApiKeySecretKey() === existingCredential.key,
            ))
        ) {
          throw new Error(
            'The selected key is no longer available for this provider in the organization namespace. Choose a key again.',
          );
        }
        const model = {
          name,
          values,
          existingCredential,
          makeDefault,
          defaultIfNone,
        };
        const writer = await firstThat(writers, candidate =>
          candidate.canCreate(model),
        );
        if (!writer) {
          throw new Error(
            'No manager on this installation can add this model.',
          );
        }
        return writer.create(model);
      }

      if (values.provider !== original.getProvider()) {
        throw new Error(
          'An organization’s model keeps its provider: its key is the provider’s. Add a model for the other provider instead.',
        );
      }
      if (!initial)
        throw new Error('This provider cannot be edited through this form.');
      const changesTls = changesTlsVerification(
        values,
        initial,
        Boolean(organization),
      );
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
      const replacement = { original, baseUrl: newEndpoint };
      const keyWriter = replaceKey
        ? await firstThat(writers, writer => writer.canReplaceKey(replacement))
        : undefined;
      if (replaceKey && !keyWriter) {
        throw new Error(
          newEndpoint === undefined
            ? 'Model Manager added this model and cannot replace its key on this installation yet. Nothing was saved.'
            : 'Model Manager on this installation cannot save an endpoint together with its key yet. Add a new model for the endpoint instead. Nothing was saved.',
        );
      }
      // The endpoint is saved with the new key, not with the other changes.
      const edited =
        newEndpoint === undefined
          ? values
          : { ...values, endpoint: initial.endpoint };
      const changesModel = modelConfigFormChanged(edited, initial);
      if (
        changesModel &&
        keyWriter?.keyChangesModelManifest &&
        (await modeOf()).mode === 'commit'
      ) {
        throw new Error(
          'The other changes and the new key would be two pull requests for the same file. Save the other changes first, and enter the new key once that pull request is merged and applied. Nothing was saved.',
        );
      }
      const change = { original, values: edited, initial };
      const changeWriter = changesModel
        ? await firstThat(writers, writer => writer.canUpdate(change))
        : undefined;
      if (changesModel && !changeWriter) {
        throw new Error(
          `Model Manager added this model and cannot change ${
            changesTls ? 'its TLS verification' : 'all of these fields'
          } on this installation yet. Nothing was saved.`,
        );
      }
      const unchanged: ChangedModel = { isDefault: false, changed: false };
      // A new endpoint and its key go first: the other changes may be for that
      // endpoint only, and a cancelled key entry leaves the model as it was.
      const keyFirst = newEndpoint !== undefined;
      const before =
        changeWriter && !keyFirst
          ? await changeWriter.update(change)
          : unchanged;
      if (!keyWriter) {
        return before;
      }
      let keyCommit: CommitResult | undefined;
      try {
        keyCommit = (await keyWriter.replaceKey(replacement)).commit;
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
      if (!changeWriter || !keyFirst) {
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
        return { ...(await changeWriter.update(change)), keyReplaced: true };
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
