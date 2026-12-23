import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  toastApiRef,
  useApi,
  useRouteRef,
} from '@backstage/frontend-plugin-api';
import {
  Alert,
  Button,
  Card,
  CardBody,
  Flex,
  Link,
  Select,
  Text,
} from '@backstage/ui';
import type { ModelConfig } from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  DisabledAction,
  searchableIf,
  SectionHeader,
  useFieldValidation,
  useProvidePageHeaderActions,
  useSelectFieldError,
  WizardFrame,
  WizardStepHeading,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  ALL_INSTALLATIONS,
  useInstallationInventory,
  useInstallations,
  useInstallationScope,
} from '@giantswarm/backstage-plugin-gs-react';

import { modelsRouteRef, servingRouteRef } from '../../routes';
import { useCustomizePaths } from '../../hooks/useCustomizePaths';
import { useCloseHref } from '../../hooks/useCloseHref';
import { hasServingLayer, useOptionalServing } from '../ServingProvider';
import {
  INITIAL_MODEL_CONFIG_FORM,
  isListenerRouted,
  isVertexAIProvider,
  modelConfigFieldErrors,
  modelConfigFormChanged,
  modelConfigFormValues,
  ModelConfigFormValues,
  modelConfigEditOwner,
  modelOrganizationOf,
  type ModelProvider,
  providersFor,
} from '../../lib/modelConfigs';
import { isMarkedDefault, markedIn } from '../../lib/defaultModel';
import { slugify } from '../../lib/slugify';
import { ownerDisplayOf, tenantInSentence } from '../../lib/tenants';
import {
  publicNamespaceInSentence,
  publicOwnerName,
} from '../../lib/publicNamespaces';
import { useModelNamespaces } from '../../hooks/useModelNamespaces';
import { modelOwnerChoices } from '../../lib/modelOwners';
import {
  namespaceOfOwner,
  type Visibility,
} from '@giantswarm/backstage-plugin-ui-react';
import { ModelOwnerField, ModelOwnerSummary } from './ModelOwnerField';
import { platformModelsUnknown } from '../../hooks/modelScope';
import { useAgentManagerModelConfigs } from '../../hooks/useAgentManagerModelConfigs';
import { useSaveOrganizationModel } from '../../hooks/useSaveOrganizationModel';
import { useModelSettingsSupport } from '../../hooks/useModelSettingsSupport';
import { refusedSettingErrors } from '../../lib/modelSettings';
import { ModelGitOpsNameError } from '../../lib/credentialRequestErrors';
import { ConnectAgentManagerAlert } from '../ConnectAgentManagerAlert';
import { OrganizationWriteError } from '../OrganizationWriteError';
import { PullRequestOutcome } from '../PullRequestOutcome';
import type { CommitResult } from '../../lib/resourceResults';
import {
  CONTENT_PULL_REQUEST_NEXT,
  CONTENT_PULL_REQUEST_UNCHANGED,
} from '../../lib/organizations';
import { ModelConfigFormFields } from '../ModelConfigForm';
import { useModelConfigs } from '../ModelConfigsProvider';
import { DefaultModelChoice } from './DefaultModelChoice';
import {
  organizationsUndecided,
  useOrganizationDirectory,
} from '../OrganizationDirectoryProvider';

/**
 * Why the primary button stays off after a save opened a pull request: the
 * pull request holds the change, and the next edit comes after its merge.
 */
function PullRequestHeld({ id, commit }: { id: string; commit: CommitResult }) {
  if (!commit.pullRequest) {
    return (
      <Text id={id} variant="body-small" color="secondary">
        Git already holds this change.
      </Text>
    );
  }
  return (
    <Text id={id} variant="body-small" color="secondary">
      {commit.number ? 'Pull request ' : 'A '}
      <Link href={commit.pullRequest} variant="body-small">
        {commit.number ? `#${commit.number}` : 'pull request'}
      </Link>{' '}
      holds this change. Edit the model again after it is merged.
    </Text>
  );
}

/** Long enough to read two lines, short enough not to follow you to the next page. */
const TOAST_TIMEOUT_MS = 6000;

/** Why Add model waits while the Owner choices are read. */
const CHOOSING_OWNER_REASON =
  'Checking which Organizations you may add a model for…';

/** An existing model, for the flow to change instead of connecting a new one. */
export type ModelEdit = {
  installation: string;
  /**
   * The CR as last read: the form is seeded from it once, and the save
   * patches it. Only one the portal may write and whose provider the form
   * speaks — `EditModelPage` decides that before handing over.
   */
  modelConfig: ModelConfig;
  /** The model's own page: where Close, Cancel and a save lead. */
  detailHref: string;
  /**
   * A save opens a pull request (the organization's content is written in
   * mode commit) rather than changing the model live.
   */
  byPullRequest?: boolean;
};

/**
 * Add a model (`/customize/models/new`): one step that writes a
 * kagent ModelConfig and its key Secret. Plain fields first — display name,
 * provider and model, the optional API key — and the technical name (filled
 * in from the display name) and TLS verification under More options, the
 * agent wizard's idiom.
 *
 * With `edit`, the same flow changes an existing model (`EditModelPage`,
 * `/customize/models/<installation>/<namespace>/<name>/edit`): prefilled
 * from the CR, its environment and technical name fixed, the key field empty
 * meaning "keep the stored key", and **Save changes** waiting for a change.
 */
export function NewModelPage({ edit }: { edit?: ModelEdit } = {}) {
  const navigate = useNavigate();
  const toastApi = useApi(toastApiRef);
  const modelsLink = useRouteRef(modelsRouteRef);
  const { models: customizeModels } = useCustomizePaths();
  const listHref = useCloseHref(customizeModels, modelsLink?.());

  // Every reachable installation that runs kagent is offered, home first (the
  // gs installation inventory) — deliberately not just the ones that already
  // have models (the agent create flow's filter): an installation with none is
  // exactly where the first model gets added.
  const { installations, isLoading: isLoadingInstallations } =
    useInstallations();
  const inventory = useInstallationInventory();
  const reachableInstallations = inventory.installationsWith('kagent');
  const isProbing = inventory.isLoading || inventory.isProbing;

  // An existing model stays where it is.
  const [installation, setInstallation] = useState<string | undefined>(
    edit?.installation,
  );

  // A pinned installation scope is the obvious default here: the person came
  // from a list narrowed to it. Only ever fills an empty choice, and only once
  // the installation is known to run kagent.
  const { scope } = useInstallationScope();
  useEffect(() => {
    if (
      !edit &&
      installation === undefined &&
      scope !== ALL_INSTALLATIONS &&
      reachableInstallations.includes(scope)
    ) {
      setInstallation(scope);
    }
    // reachableInstallations is derived fresh each render; key on its contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit, installation, scope, reachableInstallations.join(',')]);

  // Seeded once: a later re-read of the CR does not reset what the person is
  // changing (the same rule as the agent edit wizard).
  const [initialValues] = useState<ModelConfigFormValues>(
    () =>
      (edit && modelConfigFormValues(edit.modelConfig)) ??
      INITIAL_MODEL_CONFIG_FORM,
  );
  const [values, setValues] = useState<ModelConfigFormValues>(initialValues);
  // Each field shows its own problem once the person leaves it having typed
  // in it, or tries to submit — not while they first type — and a blocked
  // submit moves the focus to the first one (the `forms` skill).
  const validation = useFieldValidation();
  const { reveal } = validation;
  // More options (technical name, TLS verification) starts folded, as its
  // defaults fit most models, unless TLS verification is off: a new endpoint
  // keeps that setting.
  const [moreOptionsOpen, setMoreOptionsOpen] = useState(
    initialValues.insecureSkipTlsVerify,
  );

  const organizationSave = useSaveOrganizationModel(installation);
  const organizationDirectory = useOrganizationDirectory();
  const { directory } = organizationDirectory;
  // The platform's namespace on the installation, as its `get_info` names
  // it: where the installation's own models go.
  const platform = installation
    ? organizationDirectory.platformNamespaceOf(installation)
    : undefined;
  // The person's organizations there, which name the public namespaces of
  // their own: an edited model there is its organization's.
  const listing = installation
    ? organizationDirectory.organizationsOf(installation)
    : undefined;
  // Edit of an organization's model: whether to ask for a new key.
  const [replaceKey, setReplaceKey] = useState(false);

  // Where the model goes: an existing one stays where it is; a new one goes
  // to the platform unless the person picks an Organization they administer.
  const { namespaces, isLoading: isLoadingNamespaces } = useModelNamespaces(
    edit ? undefined : installation,
  );
  // Its owner, the platform or one organization, and for an organization
  // who its model serves: its own agents or its public ones.
  const owners = useMemo(
    () => modelOwnerChoices(namespaces, directory, listing, platform),
    [namespaces, directory, listing, platform],
  );
  const [chosenOwner, setChosenOwner] = useState<string>();
  const [chosenVisibility, setChosenVisibility] = useState<Visibility>();
  const owner = owners.find(choice => choice.id === chosenOwner) ?? owners[0];
  // A new model's owners are still being learned.
  const choosingOwner = isLoadingNamespaces;
  // Why the installation's Organizations stay unknown once read, if they
  // do: a new model then goes to the platform, and the page says so.
  // The person has not signed in to agent-manager there: which Organizations
  // they may add a model for is unknown until they do, so the button waits
  // and the page offers the sign-in.
  const ownerSignIn =
    !edit && installation
      ? organizationDirectory.signInOf(installation)
      : undefined;
  const ownersUnknown =
    !edit && installation && !choosingOwner && !ownerSignIn
      ? organizationsUndecided(organizationDirectory, installation)
      : undefined;
  // Where the model goes: none yet while a new one's place is not known,
  // since the installation's `get_info` has not named the platform's
  // namespace and no Organization is offered.
  let target: string | undefined;
  if (edit) {
    target = edit.modelConfig.getNamespace();
  } else if (owner) {
    target = namespaceOfOwner(owner, chosenVisibility);
  } else {
    target = platform;
  }
  const namespace = target ?? '';
  let heldReason: string | undefined;
  if (ownerSignIn) {
    heldReason = `Sign in on ${installation} first: the connector tells which Organizations you may add a model for.`;
  } else if (choosingOwner) {
    heldReason = CHOOSING_OWNER_REASON;
  } else if (!edit && installation && !target) {
    heldReason = platformModelsUnknown(organizationDirectory, installation);
  }
  const routed = isListenerRouted(namespace, directory, listing);
  // An organization's model is saved in the organization; the platform's is
  // the installation's own.
  // One of its public namespace is saved with `public: true`.
  const organization = modelOrganizationOf(namespace, directory, listing);
  // An organization's model has its settings (token limit, prompt caching)
  // where the installation's agent-manager takes them; elsewhere they stay
  // hidden and are never sent.
  const settingsSupported = useModelSettingsSupport(
    organization ? installation : undefined,
  );
  const showSettings = Boolean(organization) && settingsSupported === true;
  const canReuseCredential =
    !edit && Boolean(organization) && values.provider !== 'Ollama';
  const { modelConfigs: credentialConsumers } = useAgentManagerModelConfigs(
    canReuseCredential ? installation : undefined,
    canReuseCredential ? namespace : '',
  );
  const [selectedCredential, setSelectedCredential] = useState<string>();
  const credentialChoices = new Map<
    string,
    { secret: string; key: string; label: string }
  >();
  for (const model of credentialConsumers) {
    if (
      model.namespace !== namespace ||
      model.provider !== values.provider ||
      model.accepted !== true ||
      model.resolvedRefs !== true ||
      !model.credentialSecret ||
      !model.credentialKey
    ) {
      continue;
    }
    const value = JSON.stringify([
      installation,
      namespace,
      values.provider,
      model.credentialSecret,
      model.credentialKey,
    ]);
    if (!credentialChoices.has(value)) {
      credentialChoices.set(value, {
        secret: model.credentialSecret,
        key: model.credentialKey,
        label: `${model.displayName || model.name} (${model.credentialSecret}/${model.credentialKey})`,
      });
    }
  }
  const existingCredential = selectedCredential
    ? credentialChoices.get(selectedCredential)
    : undefined;
  const { isSaving, error } = organizationSave;
  // agent-manager's refusal of a setting the form shows goes under it (the
  // `forms` skill), and leaves once that setting changes.
  const settingErrors = refusedSettingErrors(error);
  const { save: saveOrganization, reset: resetOrganization } = organizationSave;
  // The pull request a save opened, in mode commit: the page stays with it,
  // and nothing more is saved from it.
  const [pullRequest, setPullRequest] = useState<CommitResult>();
  const providers = useMemo<readonly ModelProvider[]>(() => {
    const offered = providersFor(namespace, directory, listing);
    return offered.includes(initialValues.provider) || !edit
      ? offered
      : [...offered, initialValues.provider];
  }, [namespace, edit, initialValues.provider, directory, listing]);
  // A provider the new place does not offer gives way to its first one.
  // The listener is a routed model's endpoint and takes its key, so a typed
  // endpoint and its settings go too.
  useEffect(() => {
    if (!providers.includes(values.provider)) {
      setValues(prev => ({ ...prev, provider: providers[0] }));
    }
    if (
      !edit &&
      routed &&
      (values.endpoint || values.insecureSkipTlsVerify || values.noCredential)
    ) {
      setValues(prev => ({
        ...prev,
        endpoint: '',
        insecureSkipTlsVerify: false,
        noCredential: false,
      }));
    }
  }, [
    providers,
    values.provider,
    edit,
    routed,
    values.endpoint,
    values.insecureSkipTlsVerify,
    values.noCredential,
  ]);

  // The namespace's default marks as listed, for the default choice. The save
  // reads them again before it writes.
  const { modelConfigsFor, isLoading: isLoadingModels } = useModelConfigs();
  const namespaceModels = useMemo(
    () =>
      installation
        ? modelConfigsFor(installation).filter(
            mc => (mc.getNamespace() ?? '') === namespace,
          )
        : [],
    [installation, modelConfigsFor, namespace],
  );
  const marks = useMemo(
    () => markedIn(namespaceModels, namespace),
    [namespaceModels, namespace],
  );
  const markOwner = namespaceModels
    .filter(isMarkedDefault)
    // agent-manager moves the mark of an organization's model itself.
    .map(mc => modelConfigEditOwner(mc, { directory, listing, platform }))
    .find(Boolean);
  const [makeDefault, setMakeDefault] = useState(false);

  // The sole installation on a single-management-cluster instance: nothing to
  // choose, so pick it instead of offering a one-option dropdown.
  const singleInstallation =
    !isLoadingInstallations && installations.length === 1
      ? installations[0].name
      : undefined;
  useEffect(() => {
    if (!edit && singleInstallation && installation !== singleInstallation) {
      setInstallation(singleInstallation);
    }
  }, [edit, singleInstallation, installation]);

  // The technical name is filled in from the display name until the person
  // types one of their own (the same rule as agent creation's slug). An
  // existing model's name is fixed.
  const [nameEdited, setNameEdited] = useState(false);
  const onChange = useCallback(
    (patch: Partial<ModelConfigFormValues>) => {
      if (patch.provider !== undefined) {
        setSelectedCredential(undefined);
      }
      if (patch.name !== undefined) {
        setNameEdited(true);
      }
      if (Object.keys(patch).some(field => field in settingErrors)) {
        resetOrganization();
      }
      setValues(prev => {
        const next = { ...prev, ...patch };
        if (patch.provider !== undefined) {
          next.noCredential = patch.provider === 'Ollama';
        }
        if (
          !edit &&
          patch.displayName !== undefined &&
          patch.name === undefined &&
          !nameEdited
        ) {
          next.name = slugify(patch.displayName);
        }
        return next;
      });
    },
    // settingErrors is derived fresh each render; key on its fields.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [edit, nameEdited, resetOrganization, Object.keys(settingErrors).join()],
  );

  const installationError =
    edit || installation ? undefined : 'Choose an environment.';
  const fieldErrors = modelConfigFieldErrors(values, {
    isEdit: Boolean(edit),
    original: edit ? initialValues : undefined,
    routed,
  });
  // A technical name that is only empty because the display name is: the
  // display name's own problem says it all, so More options is not opened on
  // a field the person never touched.
  if (!edit && !nameEdited && fieldErrors.displayName && !values.name) {
    delete fieldErrors.name;
  }
  const nameError =
    error instanceof ModelGitOpsNameError &&
    error.installation === installation &&
    error.namespace === namespace &&
    error.modelName === values.name.trim();
  if (nameError) fieldErrors.name = error.message;
  const errorCount =
    (installationError ? 1 : 0) + Object.keys(fieldErrors).length;
  const installationSelectError = useSelectFieldError(
    validation.errorFor('installation', installationError),
  );
  // A problem with a field behind More options opens it, so the field that
  // says what is wrong is never out of sight (nor out of the focus's reach).
  const hasHiddenProblem = Boolean(fieldErrors.name);
  // An edit with nothing changed has nothing to save — not a field's fault,
  // so the button waits instead of pointing at one.
  const isChanged =
    !edit || modelConfigFormChanged(values, initialValues) || replaceKey;
  // A stored key is not sent to another address: a changed endpoint asks for
  // the key again.
  const endpointNeedsKey =
    Boolean(edit) &&
    !initialValues.noCredential &&
    values.endpoint.trim() !== initialValues.endpoint.trim();
  const asksForKey = replaceKey || endpointNeedsKey;
  // A model whose save asks for its key in a new window: a new one, or one
  // whose key is replaced.
  const continuesToKey =
    values.provider !== 'Ollama' &&
    !values.noCredential &&
    !existingCredential &&
    (!edit || asksForKey);

  // Where Close and Cancel leave to: the model itself when editing; else the
  // shell's Customize screen's Models tab, or, where the app binds none, the
  // plugin's own Models address, which says the list is not available.
  const closeHref = edit ? edit.detailHref : listHref;

  const onSubmit = useCallback(async () => {
    if (errorCount > 0) {
      if (hasHiddenProblem) {
        setMoreOptionsOpen(true);
      }
      reveal();
      return;
    }
    if (!isChanged) {
      return;
    }
    resetOrganization();
    let saved: {
      isDefault: boolean;
      defaultProblem?: string;
      commit?: CommitResult;
      keyCommit?: CommitResult;
    };
    try {
      saved = await saveOrganization({
        organization,
        namespace: target,
        // Settings typed for another Owner go nowhere once they are hidden.
        values: showSettings
          ? values
          : {
              ...values,
              maxTokens: initialValues.maxTokens,
              promptCaching: initialValues.promptCaching,
              cacheTTL: initialValues.cacheTTL,
            },
        original: edit?.modelConfig,
        ...(edit && { initialValues }),
        makeDefault,
        defaultIfNone: marks.length === 0,
        replaceKey: Boolean(edit) && asksForKey,
        ...(existingCredential && {
          existingCredential: {
            secret: existingCredential.secret,
            key: existingCredential.key,
          },
        }),
      });
    } catch (saveError) {
      if (saveError instanceof ModelGitOpsNameError) {
        setMoreOptionsOpen(true);
        reveal();
      }
      return;
    }
    if (saved.keyCommit?.pullRequest) {
      // The page shows the change's pull request; the key's, opened on its
      // own, stays in a toast until closed.
      toastApi.post({
        title: `Pull request${saved.keyCommit.number ? ` #${saved.keyCommit.number}` : ''} opened`,
        description: `The new key is in it, apart from the other changes: merge both. ${CONTENT_PULL_REQUEST_NEXT}`,
        status: 'success',
        links: [
          { label: 'Review pull request', href: saved.keyCommit.pullRequest },
        ],
      });
    }
    if (saved.commit) {
      setPullRequest(saved.commit);
      return;
    }
    const label = values.displayName.trim() || values.name;
    if (edit) {
      toastApi.post({
        title: `Model "${label}" saved`,
        status: 'success',
        timeout: TOAST_TIMEOUT_MS,
      });
      navigate(edit.detailHref);
      return;
    }
    if (saved.defaultProblem) {
      toastApi.post({
        title: `Model "${label}" connected, but it is not the default`,
        description: saved.defaultProblem,
        status: 'warning',
      });
      if (modelsLink) {
        navigate(modelsLink());
      }
      return;
    }
    toastApi.post({
      title: saved.isDefault
        ? `Model "${label}" connected as the default`
        : `Model "${label}" connected`,
      // The controller still has to accept it (it resolves the key Secret
      // first), which the list's status column reports.
      description:
        'kagent is picking it up — the status column shows when it is accepted.',
      status: 'success',
      timeout: TOAST_TIMEOUT_MS,
    });
    if (modelsLink) {
      navigate(modelsLink());
    }
  }, [
    edit,
    values,
    target,
    organization,
    asksForKey,
    initialValues,
    showSettings,
    makeDefault,
    marks,
    saveOrganization,
    existingCredential,
    resetOrganization,
    toastApi,
    modelsLink,
    navigate,
    errorCount,
    hasHiddenProblem,
    isChanged,
    reveal,
  ]);

  // The way to self-hosted models, where a serving layer exists to host one.
  const servingRoute = useRouteRef(servingRouteRef);
  const serving = useOptionalServing();
  const hostingHref =
    servingRoute && serving && hasServingLayer(serving)
      ? servingRoute()
      : undefined;

  // Memoized so the frame's footer slot only updates when the handlers change,
  // not on every keystroke (see useProvidePageHeaderActions). Cancel belongs
  // to the frame's footer, so only the primary lives here.
  // After a save opened a pull request the page saves nothing more: the
  // line beside the button says why, and links the pull request.
  const pullRequestHeldId = useId();
  const actions = useMemo(() => {
    let label: string;
    if (continuesToKey) {
      label = isSaving ? 'Waiting for the key…' : 'Save and enter key';
    } else if (edit) {
      label = isSaving ? 'Saving…' : 'Save changes';
    } else {
      label = isSaving ? 'Adding…' : 'Add model';
    }
    const primary = (describedBy?: string) => (
      <Button
        variant="primary"
        onPress={onSubmit}
        isDisabled={
          Boolean(heldReason) || isSaving || !isChanged || Boolean(pullRequest)
        }
        aria-describedby={describedBy}
      >
        {label}
      </Button>
    );
    if (pullRequest) {
      return (
        <Flex align="center" gap="3" style={{ flexWrap: 'wrap' }}>
          <PullRequestHeld id={pullRequestHeldId} commit={pullRequest} />
          {primary(pullRequestHeldId)}
        </Flex>
      );
    }
    // Until the owners are known, a model sent now would go to the platform
    // although an Organization the person administers is still to be
    // offered: the button waits and says why.
    if (heldReason) {
      return <DisabledAction reason={heldReason}>{primary}</DisabledAction>;
    }
    return primary();
  }, [
    edit,
    onSubmit,
    isSaving,
    isChanged,
    continuesToKey,
    heldReason,
    pullRequest,
    pullRequestHeldId,
  ]);
  useProvidePageHeaderActions(actions);

  return (
    <WizardFrame
      title={edit ? 'Edit model' : 'Add a model'}
      documentTitle={
        edit
          ? [`Edit ${edit.modelConfig.getDisplayName()}`, 'Models']
          : undefined
      }
      context={
        edit
          ? `Customize / Models / ${edit.modelConfig.getDisplayName()}`
          : 'Customize / Models'
      }
      closeHref={closeHref}
      width="medium"
    >
      {edit ? (
        <WizardStepHeading title="Change the model">
          {edit.byPullRequest
            ? 'Saving opens a pull request. Agents on the model pick up the change after it is merged.'
            : 'Agents on it pick up the change when you save.'}
        </WizardStepHeading>
      ) : (
        <WizardStepHeading title="Describe the model">
          Agents run on the models you add here: a provider's model, reached
          with your key and billed by the provider per token.
          {hostingHref ? (
            <>
              {' '}
              To run a model on your own cluster nodes instead, billed by
              capacity, use <Link href={hostingHref}>Model hosting</Link>.
            </>
          ) : null}
        </WizardStepHeading>
      )}

      {edit && (
        <ModelOwnerSummary
          owner={
            organization?.publicOwner
              ? publicOwnerName(organization.publicOwner)
              : ownerDisplayOf(namespace, directory, platform)
          }
          visibility={
            organization
              ? (organization.public && 'public') || 'organization'
              : undefined
          }
        />
      )}

      {!edit && !singleInstallation && (
        <Card>
          <CardBody>
            <SectionHeader
              variant="title-x-small"
              title="Environment"
              description="Choose the management cluster this model becomes available on."
            />
            <Flex direction="column" gap="2">
              <Select
                aria-label="Environment"
                isRequired
                searchable={searchableIf(reachableInstallations)}
                options={reachableInstallations.map(name => ({
                  id: name,
                  label: name,
                }))}
                selectedKey={installation ?? null}
                onSelectionChange={key => {
                  setSelectedCredential(undefined);
                  setInstallation(key ? String(key) : undefined);
                }}
                {...installationSelectError.selectProps}
              />
              {installationSelectError.message}
              {isProbing && (
                <Text variant="body-small" color="secondary">
                  Still checking the remaining environments…
                </Text>
              )}
            </Flex>
          </CardBody>
        </Card>
      )}

      {ownerSignIn && installation && (
        <ConnectAgentManagerAlert
          installation={installation}
          message={ownerSignIn.message}
          action="Which Organizations you may add a model for is read"
          signInRequired={ownerSignIn.signInRequired}
          onSignedIn={() => organizationDirectory.recheck(installation)}
        />
      )}

      {ownersUnknown && (
        <Alert
          status="warning"
          title="Organizations unknown"
          description={
            target
              ? `Could not learn which Organizations you may add a model for on ${installation}, so this model goes to the platform. ${ownersUnknown}`
              : `Could not learn which Organizations you may add a model for on ${installation}, nor where its own models go, so no model can be added there now. ${ownersUnknown}`
          }
        />
      )}

      {!edit &&
        installation &&
        owner &&
        (owners.length > 1 || owner.publicNamespace) && (
          <ModelOwnerField
            installation={installation}
            owners={owners}
            owner={owner}
            visibility={chosenVisibility}
            onOwnerChange={id => {
              setChosenOwner(id);
              setSelectedCredential(undefined);
              setMakeDefault(false);
            }}
            onVisibilityChange={visibility => {
              setChosenVisibility(visibility);
              setSelectedCredential(undefined);
              setMakeDefault(false);
            }}
          />
        )}

      <ModelConfigFormFields
        providers={providers}
        routed={routed}
        subscription={edit?.modelConfig.isSubscription()}
        values={values}
        onChange={onChange}
        mode={edit ? 'edit' : 'create'}
        errors={fieldErrors}
        validation={validation}
        moreOptionsOpen={moreOptionsOpen}
        onMoreOptionsOpenChange={setMoreOptionsOpen}
        replaceKey={asksForKey}
        requiresNewKey={endpointNeedsKey}
        onReplaceKeyChange={setReplaceKey}
        settings={showSettings}
        settingErrors={settingErrors}
      />

      {canReuseCredential && credentialChoices.size > 0 && (
        <Select
          label={
            isVertexAIProvider(values.provider)
              ? 'Service account key'
              : 'API key'
          }
          selectedKey={existingCredential ? selectedCredential : 'new'}
          onSelectionChange={key =>
            setSelectedCredential(
              key === 'new' || !key ? undefined : String(key),
            )
          }
          options={[
            { value: 'new', label: 'Enter a new key' },
            ...Array.from(credentialChoices, ([value, credential]) => ({
              value,
              label: credential.label,
            })),
          ]}
        />
      )}

      {!edit && installation && target && (
        <DefaultModelChoice
          where={
            organization?.publicOwner
              ? publicNamespaceInSentence(organization.publicOwner)
              : tenantInSentence(target, directory, platform)
          }
          marks={marks.map(
            name =>
              namespaceModels
                .find(mc => mc.getName() === name)
                ?.getDisplayName() ?? name,
          )}
          markOwner={markOwner}
          isLoading={isLoadingModels || isLoadingNamespaces}
          isSelected={makeDefault}
          onChange={setMakeDefault}
        />
      )}

      {error &&
        !(error instanceof ModelGitOpsNameError) &&
        Object.keys(settingErrors).length === 0 && (
          <OrganizationWriteError
            error={error}
            installation={installation ?? ''}
            organization={organization?.organization}
            signInAction="An organization's models are saved"
            adminAction="adds or changes its models"
            title={
              edit ? 'Could not save the model' : 'Could not connect the model'
            }
            onSignedIn={resetOrganization}
          />
        )}

      {pullRequest && (
        <PullRequestOutcome
          commit={pullRequest}
          next={CONTENT_PULL_REQUEST_NEXT}
          unchanged={CONTENT_PULL_REQUEST_UNCHANGED}
          testId="model-pull-request"
        />
      )}
    </WizardFrame>
  );
}
