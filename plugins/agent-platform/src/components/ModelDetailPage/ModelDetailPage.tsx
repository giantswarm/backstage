import { ReactNode, useCallback, useMemo } from 'react';
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import {
  toastApiRef,
  useApi,
  useRouteRef,
} from '@backstage/frontend-plugin-api';
import { Alert, Badge, Button, Flex, Link, Text } from '@backstage/ui';
import {
  ErrorsProvider,
  ModelConfig,
  useResource,
  useSelfSubjectAccessReview,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { useSignedInConfig } from '@giantswarm/backstage-plugin-gs-react';
import {
  DateComponent,
  EmptyStateCard,
  type Fact,
  LoadingIndicator,
  type RouteTabSpec,
  ShellPage,
  ShellPageBadgeSkeleton,
  ShellPageTitleSkeleton,
  StatusDot,
  useFactTextVariant,
  useProvidePageHeaderActions,
  useSplatBasePath,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  modelConfigEditOwner,
  modelConfigFormValues,
  isEditOwnerUndecided,
  modelConfigOwner,
  modelOrganizationOf,
} from '../../lib/modelConfigs';
import {
  type ContextWindowLookup,
  lookUpContextWindow,
} from '../../lib/contextWindows';
import { modelStatus } from '../../lib/customize';
import { markedIn, defaultIn, listed } from '../../lib/defaultModel';
import { publicNamespaceInSentence } from '../../lib/publicNamespaces';
import { tenantInSentence } from '../../lib/tenants';
import { useSetDefaultModelConfig } from '../../hooks/useSetDefaultModelConfig';
import { useOrganizationContentModeOf } from '../../hooks/useOrganizationContentMode';
import { useModelKeyAccess } from '../../hooks/useOrganizationAccess';
import { areChangesOff } from '../OrganizationPage/OrganizationStatusAlert';
import { useReplaceOrganizationCredential } from '../../hooks/useReplaceOrganizationCredential';
import { modelProblem } from '../../lib/modelProblem';
import { AgentManagerNotConnectedError } from '../../lib/agentManager';
import {
  MODEL_MANAGER_SERVER,
  ModelManagerNotConnectedError,
} from '../../lib/modelManagerBackends';
import { ConnectAgentManagerAlert } from '../ConnectAgentManagerAlert';
import { OrganizationWriteError } from '../OrganizationWriteError';
import { PullRequestOutcome } from '../PullRequestOutcome';
import {
  CONTENT_PULL_REQUEST_NEXT,
  CONTENT_PULL_REQUEST_UNCHANGED,
} from '../../lib/organizations';
import { PortalSessionEndedAlert } from '../PortalSessionEndedAlert';
import { PortalSessionEndedError } from '@giantswarm/backstage-plugin-muster-react';
import { useCustomizePaths } from '../../hooks/useCustomizePaths';
import {
  AgentManagerUnavailableError,
  useDeleteModelConfig,
} from '../../hooks/useDeleteModelConfig';
import { clientLookupOf } from '../../lib/serving';
import { modelEditRouteRef } from '../../routes';
import { useAgents } from '../AgentsDataProvider';
import { InstallationChip } from '../InstallationChip';
import { useModelConfigs } from '../ModelConfigsProvider';
import { toModelRow, toModelServedBy } from '../ModelsTable';
import { useServing } from '../ServingProvider';
import { ModelActionsMenu } from './ModelActionsMenu';
import { ModelOverviewTab } from './ModelOverviewTab';
import { modelPageTabs } from './modelTabs';
import { ModelUsageTab } from './ModelUsageTab';
import { ModelUsedByTab } from './ModelUsedByTab';
import {
  agentsUsingModel,
  describeContextWindow,
  modelConfigIdOf,
} from './modelUsage';
import { useModelUsage } from './useModelUsage';
import { useOrganizationDirectory } from '../OrganizationDirectoryProvider';
import { PublicBadge } from '../PublicBadge';
import type { CredentialRequestState } from '../ReplaceCredentialDialog';

/**
 * The page's outer frame: the platform-standard page frame (`ShellPage`) —
 * breadcrumbs reading "Customize / Models / <model>", the
 * model's name as the h1 at the standard scale, its status, environment and
 * provider beside it, and the tabs under it. The actions the page registers
 * land in that header's slot.
 *
 * A component of its own so every exit — loading, not found, and the model
 * itself — gets the same frame. It stacks its content with the page's gap,
 * so an alert above a tab (a failed delete check, a failed write) sits apart
 * from the tab's first box.
 */
function ModelFrame({
  title,
  heading,
  badges,
  meta,
  tabs,
  children,
}: {
  /** The shell header's h1, and the breadcrumbs' last entry. */
  title: string;
  /** The h1 instead of `title`, e.g. its skeleton while the model is read. */
  heading?: ReactNode;
  badges?: ReactNode;
  meta?: ReactNode;
  tabs?: RouteTabSpec[];
  children: ReactNode;
}) {
  const paths = useCustomizePaths();
  const { search } = useLocation();
  return (
    <ShellPage
      title={heading ?? title}
      breadcrumbs={[
        { label: 'Customize', href: paths.customize },
        { label: 'Models', href: paths.models },
        { label: title },
      ]}
      badges={badges}
      meta={meta}
      tabs={tabs}
      // The tab links keep the address's query, as on the workflow page.
      tabsSearch={search}
    >
      <Flex direction="column" gap="4">
        {children}
      </Flex>
    </ShellPage>
  );
}

/**
 * The tool that owns the model, and what that means here: no Edit, since the
 * tool would revert it. The page's header offers none, and this says why.
 * An organization's model agent-manager wrote is the exception
 * (`savesEdits`): Edit saves it through agent-manager.
 */
function ManagedByValue({
  owner,
  savesEdits = false,
  byPullRequest = false,
  pending = false,
}: {
  owner: string;
  savesEdits?: boolean;
  /** Edits open a pull request, which `owner` applies once merged. */
  byPullRequest?: boolean;
  /** Whether edits are saved here is not known yet: no sentence. */
  pending?: boolean;
}) {
  let note: string;
  if (byPullRequest) {
    note = `Edits made here open a pull request, which ${owner} applies once it is merged.`;
  } else if (savesEdits) {
    note = `Edits made here are saved through ${owner}.`;
  } else {
    note = `${owner} would revert edits made here, so change the model where ${owner} is configured.`;
  }
  return (
    <Flex direction="column" gap="1">
      <Text variant={useFactTextVariant()}>{owner}</Text>
      {pending ? null : (
        <Text variant="body-small" color="secondary">
          {note}
        </Text>
      )}
    </Flex>
  );
}

/** Whether the model is its namespace's default, and how it would become it. */
export type ModelDefaultState = {
  isDefault: boolean;
  /** The other models marked as the default there (`markedIn`). */
  otherMarks: string[];
  /** The owner inside a sentence (`tenantInSentence`). */
  where: string;
};

/** The Default model fact's value: yes or no, and what that means here. */
function DefaultModelValue({
  state,
  owner,
}: {
  state: ModelDefaultState;
  owner?: string;
}) {
  let note: string;
  if (state.isDefault) {
    note = `New agents for ${state.where} start with this model.`;
  } else if (owner === 'Helm') {
    note =
      "Helm manages this model: make it the default in its release's values.";
  } else if (owner) {
    note = `${owner} manages this model: make it the default where ${owner} is configured.`;
  } else if (state.otherMarks.length > 1) {
    note = `${state.where.charAt(0).toUpperCase()}${state.where.slice(1)} has no default: ${listed(state.otherMarks)} are all marked as the default.`;
  } else if (state.otherMarks.length === 1) {
    note = `The default for ${state.where} is ${state.otherMarks[0]}.`;
  } else {
    note = `${state.where.charAt(0).toUpperCase()}${state.where.slice(1)} has no default model.`;
  }
  return (
    <Flex direction="column" gap="1">
      <Text variant={useFactTextVariant()}>
        {state.isDefault ? 'Yes' : 'No'}
      </Text>
      <Text variant="body-small" color="secondary">
        {note}
      </Text>
    </Flex>
  );
}

/**
 * Why Delete is not offered when agent-manager's dry run could not answer:
 * a missing sign-in offers it, an ended portal session says so, and any
 * other failure is said as it came with a way to ask again.
 */
function DeleteCheckError({
  error,
  installation,
  onRetry,
}: {
  error: Error;
  installation: string;
  onRetry: () => void;
}) {
  if (error instanceof PortalSessionEndedError) {
    return <PortalSessionEndedAlert />;
  }
  if (error instanceof AgentManagerUnavailableError) {
    return (
      <Alert
        status="info"
        icon
        title="Delete is not offered here"
        description={error.message}
      />
    );
  }
  if (
    error instanceof AgentManagerNotConnectedError ||
    error instanceof ModelManagerNotConnectedError
  ) {
    return (
      <ConnectAgentManagerAlert
        installation={installation}
        server={
          error instanceof ModelManagerNotConnectedError
            ? MODEL_MANAGER_SERVER
            : undefined
        }
        message={error.message}
        action="Models are deleted"
        signInRequired={error.signInRequired}
        onSignedIn={onRetry}
      />
    );
  }
  return (
    <Alert
      status="warning"
      icon
      title="Could not check whether you can delete this model"
      description={`Delete is hidden until the check succeeds. It failed with: ${error.message}`}
      customActions={
        <Button size="small" variant="secondary" onPress={onRetry}>
          Check again
        </Button>
      }
    />
  );
}

/** Overview's plain facts: what it calls, where, who owns it, and since when. */
export function modelFacts({
  modelConfig,
  installation,
  contextWindow,
  owner,
  ownerSavesEdits,
  ownerPending,
  ownerUndecided = false,
  editsByPullRequest,
  defaultState,
}: {
  modelConfig: ModelConfig;
  installation: string;
  /** What the context-window table says about the model, when that is known. */
  contextWindow: ContextWindowLookup | undefined;
  /** The tool that asserts the model (`modelConfigOwner`), if any. */
  owner?: string;
  /** Edits are saved through `owner` (`modelConfigEditOwner`). */
  ownerSavesEdits?: boolean;
  /** Whether `owner` takes edits made here is still being read. */
  ownerPending?: boolean;
  /**
   * `owner` is agent-manager and the model may be the installation's own
   * (`isEditOwnerUndecided`): no sentence names it as where the default is
   * set.
   */
  ownerUndecided?: boolean;
  /** Edits made here open a pull request (`modelConfigEditOwner`). */
  editsByPullRequest?: boolean;
  /** Whether it is the default, once the namespace's models are read. */
  defaultState?: ModelDefaultState;
}): Fact[] {
  const created = modelConfig.getCreatedTimestamp();
  const provider = modelConfig.getProvider();
  const facts: Fact[] = [
    ...(provider ? [{ label: 'Provider', value: provider }] : []),
    { label: 'Model ID', value: modelConfig.getModel() ?? '—' },
    {
      label: 'Endpoint',
      value: modelConfig.getEndpoint() ?? 'Provider default',
    },
  ];
  if (contextWindow?.kind === 'window') {
    facts.push({
      label: 'Context window',
      value: describeContextWindow(contextWindow.tokens),
    });
  }
  facts.push({ label: 'Environment', value: installation });
  if (defaultState) {
    facts.push({
      label: 'Default model',
      value: (
        <DefaultModelValue
          state={defaultState}
          // An owner whose edits are saved through it (agent-manager, for an
          // organization's model) is no reason to move the mark elsewhere.
          owner={ownerSavesEdits || ownerUndecided ? undefined : owner}
        />
      ),
    });
  }
  if (owner) {
    facts.push({
      label: 'Managed by',
      value: (
        <ManagedByValue
          owner={owner}
          savesEdits={ownerSavesEdits}
          byPullRequest={editsByPullRequest}
          pending={ownerPending}
        />
      ),
    });
  }
  if (created) {
    facts.push({
      label: 'Created',
      // Relative, as the shell's other "Created" facts; the shell's local
      // clock puts the full timestamp in its title.
      value: <DateComponent value={created} relative />,
    });
  }
  return facts;
}

function ModelDetailPageContent() {
  const navigate = useNavigate();
  const modelEditRoute = useRouteRef(modelEditRouteRef);
  const paths = useCustomizePaths();
  const basePath = useSplatBasePath();
  const { search } = useLocation();
  const { config } = useSignedInConfig();
  const {
    installation = '',
    namespace = '',
    name = '',
  } = useParams<'installation' | 'namespace' | 'name'>();

  const {
    resource: modelConfig,
    isLoading,
    errors,
  } = useResource(
    installation,
    ModelConfig,
    // We type against a single version (v1alpha3), so skip API discovery —
    // same reasoning as ModelConfigsProvider.
    { name, namespace, enableDiscovery: false },
  );

  const owner = modelConfig ? modelConfigOwner(modelConfig) : undefined;
  const isUnsupportedProvider = modelConfig
    ? !modelConfigFormValues(modelConfig)
    : false;

  // What the serving layer says about the model behind this config, for the
  // status badge and the Overview's serving block.
  const { servingStateFor, capabilitiesFor, backends } = useServing();
  const servingState = modelConfig
    ? servingStateFor(installation, clientLookupOf(modelConfig))
    : undefined;
  // The served model's own backend where one is found: an installation may
  // run several behind one model-manager.
  const servedBy = servingState
    ? toModelServedBy(
        servingState,
        capabilitiesFor(installation, servingState.model?.backend),
        servingState.model?.backend ?? backends[installation],
      )
    : undefined;

  const { allowed: mayUpdate, isLoading: isCheckingPermission } =
    useSelfSubjectAccessReview(
      installation,
      {
        group: ModelConfig.group,
        resource: ModelConfig.plural,
        namespace,
        // Named, so a grant restricted via `resourceNames` answers accurately.
        name,
        verb: 'update',
      },
      { enabled: Boolean(modelConfig) },
    );

  const deletion = useDeleteModelConfig(modelConfig);

  // The default as the marks say it (`markedIn`): this model as just
  // read, the namespace's others as listed. Unknown until the list has
  // answered.
  const toastApi = useApi(toastApiRef);
  const { modelConfigsFor, isLoading: isLoadingModels } = useModelConfigs();
  const { directory, platformNamespaceOf, organizationsOf } =
    useOrganizationDirectory();
  // The person's organizations here, which name the public namespaces of
  // their own: a model there is its organization's, as in its organization
  // namespace, and carries the Public badge.
  const listing = organizationsOf(installation);
  const modelOrganization = modelOrganizationOf(namespace, directory, listing);
  // Replace key, for an organization's model that has a key, to a person
  // who may add the organization's models there and replace its Secrets: its
  // admins, as on the organization page's former Models tab.
  const hasOrganizationKey = Boolean(
    modelOrganization && modelConfig?.getApiKeySecret(),
  );
  const keyAccess = useModelKeyAccess(installation, namespace, {
    enabled: hasOrganizationKey,
  });
  // Off on Pending erase and while Erasing, as on the organization page.
  const listedOrganization = listing?.organizations.find(
    organization => organization.name === modelOrganization?.organization,
  );
  const keyOff = listedOrganization ? areChangesOff(listedOrganization) : false;
  const keyRequest = useReplaceOrganizationCredential(installation, {
    namespace,
    organization: modelOrganization?.organization ?? '',
    ...(modelOrganization?.public ? { public: true } : {}),
  });
  const offersReplaceKey =
    hasOrganizationKey && keyAccess.models && keyAccess.credentials;
  // Memoized, as the deletion is: it goes into the header's actions.
  const {
    mutate: requestKey,
    reset: resetKeyRequest,
    isPending: isRequestingKey,
    error: keyRequestError,
    data: keyRequestData,
  } = keyRequest;
  const keyRequestState = useMemo<CredentialRequestState>(
    () => ({
      mutate: requestKey,
      reset: resetKeyRequest,
      isPending: isRequestingKey,
      error: keyRequestError,
      data: keyRequestData,
    }),
    [
      requestKey,
      resetKeyRequest,
      isRequestingKey,
      keyRequestError,
      keyRequestData,
    ],
  );
  // A public model's place by its organization, as the listing names it:
  // the other places' sentence knows no public namespace.
  const publicPlace = modelOrganization?.publicOwner
    ? publicNamespaceInSentence(modelOrganization.publicOwner)
    : undefined;
  const defaultState = useMemo<ModelDefaultState | undefined>(() => {
    if (!modelConfig || isLoadingModels) {
      return undefined;
    }
    const namespaceModels = [
      ...modelConfigsFor(installation).filter(
        mc => (mc.getNamespace() ?? '') === namespace && mc.getName() !== name,
      ),
      modelConfig,
    ];
    return {
      isDefault: defaultIn(namespaceModels, namespace) === name,
      otherMarks: markedIn(namespaceModels, namespace).filter(
        mark => mark !== name,
      ),
      where:
        publicPlace ??
        tenantInSentence(
          namespace,
          directory,
          platformNamespaceOf(installation),
        ),
    };
  }, [
    modelConfig,
    isLoadingModels,
    modelConfigsFor,
    installation,
    namespace,
    directory,
    platformNamespaceOf,
    publicPlace,
    name,
  ]);
  // An organization's model agent-manager wrote, in its organization
  // namespace or its public namespace, is edited, and made the default,
  // through it: agent-manager is no owner that withholds either. So is one
  // Flux applies from its organization's git path, where agent-manager
  // changes it by pull request.
  const contentMode = useOrganizationContentModeOf(installation, namespace);
  // Until that mode is known, a Flux model of an organization neither offers
  // its changes nor says Flux reverts them.
  // Until the platform's namespace is known, a model agent-manager wrote
  // outside the known organizations may be the installation's, saved through
  // it: neither its changes nor that agent-manager reverts them are said.
  const platformUndecided = Boolean(
    modelConfig &&
    isEditOwnerUndecided(
      modelConfig,
      directory,
      platformNamespaceOf(installation),
      listing,
    ),
  );
  const ownerPending =
    (owner === 'Flux' && !contentMode && Boolean(modelOrganization)) ||
    platformUndecided;
  const ownerSavesEdits = Boolean(
    owner &&
    modelConfig &&
    !modelConfigEditOwner(modelConfig, {
      directory,
      listing,
      platform: platformNamespaceOf(installation),
      contentMode,
    }),
  );
  const editsByPullRequest = ownerSavesEdits && owner === 'Flux';
  const settingDefault = useSetDefaultModelConfig();
  const { setDefault, isSetting, reset: resetSetDefault } = settingDefault;
  const canSetDefault =
    Boolean(defaultState) &&
    !defaultState?.isDefault &&
    mayUpdate &&
    !isCheckingPermission &&
    !ownerPending;
  const onSetDefault = useCallback(async () => {
    if (!modelConfig || !defaultState) {
      return;
    }
    resetSetDefault();
    let commit: unknown;
    try {
      ({ commit } = await setDefault({ modelConfig }));
    } catch {
      // Left on the page: the error renders in the alert above the tabs.
      return;
    }
    if (commit) {
      // The pull request shows above the tabs: the mark moves once it merges.
      return;
    }
    toastApi.post({
      title: `${modelConfig.getDisplayName()} is now the default model`,
      description: `New agents for ${defaultState.where} start with it. Agents that already run on another model keep it.`,
      status: 'success',
      timeout: 6000,
    });
  }, [modelConfig, defaultState, resetSetDefault, setDefault, toastApi]);

  // Read here, above the tabs, so Used by and the Usage tab share one
  // result. Only for a model there is: the not-found and error frames
  // never show it.
  const usage = useModelUsage(
    modelConfig ? installation : undefined,
    modelConfig?.getModel(),
    modelConfig?.getDisplayName() ?? name,
  );

  // The agents whose spec names this ModelConfig, for Used by and its count.
  const {
    rows: agentRows,
    isLoading: agentsLoading,
    unreachableInstallations,
  } = useAgents();
  const using = useMemo(
    () =>
      agentsUsingModel(
        agentRows,
        modelConfigIdOf(installation, namespace, name),
      ),
    [agentRows, installation, namespace, name],
  );
  const agentsUnreachable = unreachableInstallations.includes(installation);

  const isEditable =
    Boolean(modelConfig) &&
    (!owner || ownerSavesEdits) &&
    !isUnsupportedProvider &&
    mayUpdate &&
    !isCheckingPermission;

  const openEdit = useCallback(() => {
    const href = modelEditRoute?.({ installation, namespace, name });
    if (href) {
      navigate(href);
    }
  }, [modelEditRoute, installation, namespace, name, navigate]);

  // Memoized so the header actions slot only updates when the handlers change.
  // The kebab gets the page's deletion result as a prop: it renders in the
  // shared header, outside the plugin's QueryClientProvider.
  const actions = useMemo(
    () => (
      <Flex gap="2" align="center">
        {canSetDefault && (
          <Button
            variant="secondary"
            onPress={onSetDefault}
            isDisabled={(Boolean(owner) && !ownerSavesEdits) || isSetting}
          >
            {isSetting ? 'Setting as default…' : 'Set as default'}
          </Button>
        )}
        {isEditable && modelEditRoute && (
          <Button variant="secondary" onPress={openEdit}>
            Edit
          </Button>
        )}
        {modelConfig && (
          <ModelActionsMenu
            modelConfig={modelConfig}
            deletion={deletion}
            keyRequest={offersReplaceKey ? keyRequestState : undefined}
            keyOff={keyOff}
          />
        )}
      </Flex>
    ),
    [
      canSetDefault,
      onSetDefault,
      owner,
      ownerSavesEdits,
      isSetting,
      isEditable,
      modelEditRoute,
      openEdit,
      modelConfig,
      deletion,
      offersReplaceKey,
      keyOff,
      keyRequestState,
    ],
  );
  useProvidePageHeaderActions(actions);

  // Loading only while there is no model to show: one already in the query
  // cache renders at once, even while the persisted cache restores on the
  // provider's mount. Meanwhile the loaded page's frame, with skeletons where
  // the read will fill in (T95).
  if (isLoading && !modelConfig) {
    return (
      <ModelFrame
        title="Model"
        heading={<ShellPageTitleSkeleton label="Loading model" />}
        badges={<ShellPageBadgeSkeleton />}
        tabs={modelPageTabs({ usedBy: undefined, isLoading: true })}
      >
        <LoadingIndicator label="Reading the model…" />
      </ModelFrame>
    );
  }

  if (!modelConfig) {
    return (
      <ModelFrame title="Model">
        {/* As the agent page: a failed read is an error with the way back, a
            model that is not there an empty state with it. */}
        {errors.length > 0 ? (
          <Flex direction="column" gap="3">
            <Alert
              status="danger"
              title="Could not load this model"
              description={`ModelConfig ${namespace}/${name} on ${installation} could not be read. It may have been deleted, or you may not have permission to read it.`}
            />
            {paths.models && <Link href={paths.models}>Back to models</Link>}
          </Flex>
        ) : (
          <EmptyStateCard
            title="Model not found"
            description={`ModelConfig ${namespace}/${name} does not exist on ${installation}.`}
            actions={
              paths.models && <Link href={paths.models}>Back to models</Link>
            }
          />
        )}
      </ModelFrame>
    );
  }

  const status = modelStatus(toModelRow(modelConfig, servedBy));
  // Unknown while the signed-in config loads, and when it has no table at
  // all: app-config.yaml ships one, so a missing table means the config did
  // not load (the loader publishes an empty one once its retries run out), not
  // that no model has a window. Unknown, too, for a model without a model id,
  // which no pattern can name. Unknown says nothing either way.
  const contextWindowTable = config?.getOptional<Record<string, unknown>>(
    'agentPlatform.models.contextWindows',
  );
  const modelId = modelConfig.getModel();
  const contextWindow =
    contextWindowTable && modelId
      ? lookUpContextWindow(modelId, contextWindowTable)
      : undefined;
  const facts = modelFacts({
    modelConfig,
    installation,
    contextWindow,
    owner,
    ownerSavesEdits,
    ownerPending,
    ownerUndecided: platformUndecided,
    editsByPullRequest,
    defaultState,
  });

  return (
    <ModelFrame
      title={modelConfig.getDisplayName()}
      badges={
        <>
          <span title={status.detail}>
            <StatusDot tone={status.tone} label={status.label} />
          </span>
          {defaultState?.isDefault && <Badge size="small">Default</Badge>}
          {modelOrganization?.publicOwner && (
            <PublicBadge owner={modelOrganization.publicOwner} noun="model" />
          )}
          <InstallationChip installation={installation} />
        </>
      }
      meta={modelConfig.getProvider()}
      tabs={modelPageTabs({
        usedBy: agentsUnreachable ? undefined : using.length,
        isLoading: agentsLoading,
      })}
    >
      {settingDefault.error && (
        <OrganizationWriteError
          error={settingDefault.error}
          installation={installation}
          organization={modelOrganization?.organization}
          signInAction="An organization's default model is set"
          adminAction="sets its default model"
          title="Could not make this the default model"
          onSignedIn={resetSetDefault}
        />
      )}
      {settingDefault.pullRequest && (
        <PullRequestOutcome
          commit={settingDefault.pullRequest}
          next={CONTENT_PULL_REQUEST_NEXT}
          unchanged={CONTENT_PULL_REQUEST_UNCHANGED}
          testId="model-default-pull-request"
        />
      )}
      {deletion.checkError && (
        <DeleteCheckError
          error={deletion.checkError}
          installation={installation}
          onRetry={deletion.recheckDeletable}
        />
      )}
      <Routes>
        <Route
          index
          element={
            <ModelOverviewTab
              // Technical details start afresh per model.
              key={`${installation}/${namespace}/${name}`}
              modelConfig={modelConfig}
              installation={installation}
              facts={facts}
              contextWindow={contextWindow}
              servedBy={servedBy}
              owner={owner}
              isUnsupportedProvider={isUnsupportedProvider}
              problem={modelProblem(modelConfig, {
                canEdit: isEditable && Boolean(modelEditRoute),
                owner,
              })}
            />
          }
        />
        <Route
          path="usage"
          element={
            <ModelUsageTab
              installation={installation}
              model={modelConfig.getModel()}
              usage={usage}
            />
          }
        />
        <Route
          path="used-by"
          element={
            <ModelUsedByTab
              installation={installation}
              using={using}
              isLoading={agentsLoading}
              isUnreachable={agentsUnreachable}
              usage={usage}
            />
          }
        />
        {/* An address the page no longer has lands on Overview. */}
        <Route
          path="*"
          element={<Navigate to={`${basePath}${search}`} replace />}
        />
      </Routes>
    </ModelFrame>
  );
}

/**
 * One model (`<customize>/models/<installation>/<namespace>/<name>`, routed
 * by the app's Customize page), as a read view with Edit as an action, in
 * three tabs, each its own address under the model's:
 *
 * - **Overview** (the index): whether the serving layer serves it, why it
 *   cannot be edited here, what it calls, where and since when, then
 *   "Technical details" with the resource and the controller's conditions.
 * - **Usage** (`usage`): the gateway's figures for the model over the last
 *   30 days and its spend per day.
 * - **Used by** (`used-by`), counted in the tab: the agents that run on it,
 *   each with what it spent on the model.
 *
 * Any other address under the model's, the former `details` among them,
 * redirects to Overview. A model agents cannot use yet says why at the top
 * of Overview in plain words (`modelProblem`), from the condition that
 * failed, and its Technical details open on arrival; the alert's Show
 * conditions reveals them. **Edit** opens the Connect-a-model flow prefilled
 * (`EditModelPage`), the same way agents and skills are edited. A CR the
 * portal must not write (tool-owned, no RBAC, or a provider the form does not
 * speak) offers no Edit, and an alert says why where the reason is not just
 * the reader's permissions.
 *
 * Mounted inside the plugin's query client, a `ServingProvider` and an
 * `AgentsDataProvider`, as `CustomizeModelPage` mounts it.
 *
 * This is the page's one `ErrorsProvider`, and it is required, not
 * decorative: the Technical details' `GitOpsCard` reports the failures of its
 * Flux lookups through `useShowErrors`, which throws without this context, as
 * on the agent page. The route keeps the page outside muster's provider, so no
 * other errors panel sits above it.
 */
export function ModelDetailPage() {
  return (
    <ErrorsProvider>
      <ModelDetailPageContent />
    </ErrorsProvider>
  );
}
