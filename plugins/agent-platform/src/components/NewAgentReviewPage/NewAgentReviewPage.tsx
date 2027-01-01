import { useCallback, useMemo, useState } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import { Alert, Button, Flex, Text } from '@backstage/ui';
import { dump } from 'js-yaml';
import {
  CodeBlock,
  CommitSha,
  FileView,
  usePhoneLayout,
  useProvidePageHeaderActions,
  WizardStepHeading,
} from '@giantswarm/backstage-plugin-ui-react';

import { useAgentIconUrl } from '../../hooks/useAgentIconUrl';
import { AGENT_CREATED_STATE_KEY } from '../../hooks/useAgentCreatedHandoff';
import { useAgentManagerInfo } from '../../hooks/useAgentManager';
import { useWizardPlatformTools } from '../../hooks/useWizardPlatformTools';
import {
  noApprovalChartRefusal,
  supportsTags,
  type AgentApprovalChange,
} from '../../lib/agentManager';
import { ApprovalChartRefusal } from '../AgentApprovalSettings';
import {
  useCreateAgent,
  type CreateAgentFailure,
} from '../../hooks/useCreateAgent';
import { useMusterServers } from '../../hooks/useMusterServers';
import { useMusterToolCatalogue } from '../../hooks/useMusterToolCatalogue';
import { useSignInTool } from '../../hooks/useSignInTool';
import { useSkillCatalog } from '../../hooks/useSkillCatalog';
import { useToolsetResolution } from '../../hooks/useToolsetResolution';
import { useValidateAgent } from '../../hooks/useValidateAgent';
import { useConnectorsRefusal } from '../../hooks/useConnectorsRefusal';
import {
  helmInstallCommand,
  type AgentManagerErrorCode,
  type CommitAgentResult,
} from '../../lib/agentManager';
import { agentSpecOf } from '../../lib/agentSpec';
import { createApprovalSplit, reportSummary } from '../../lib/agentApproval';
import { useWizardApproval } from '../../hooks/useWizardApproval';
import { useAgentApprovalSupport } from '../../hooks/useAgentApprovalSupport';
import { ORGANIZATION_CONNECTORS_LABEL } from '../../lib/organizationConnectors';
import { PrivateSkillsNote } from '../PrivateSkillsNote';
import {
  harnessTitle,
  platformRuntimeLine,
  RUNTIME_LABEL,
} from '../../lib/harnesses';
import { parseEgressText } from '../../lib/egress';
import { PickedEgressPolicies } from '../PickedEgressPolicies';
import { pluginEntryOf, pluginSummary } from '../../lib/plugins';
import {
  buildCatalogue,
  declaredToolset,
  toolsetShape,
  unsignedServerSelectors,
} from '../../lib/toolset';
import { agentDetailRouteRef } from '../../routes';
import { useNewAgentForm } from '../NewAgentFormProvider';
import { useRuntimeChoices } from '../HarnessPicker';
import { AgentWizardFrame, useAgentWizardLinks } from '../AgentWizardFrame';
import { CommitOutcome } from '../CommitOutcome';
import { ToolsetResolutionList } from '../ToolsetResolutionList';
import { EditAgentReview } from './EditAgentReview';
import {
  ConnectAgentManager,
  Notes,
  PlainRow,
  SectionTitle,
  SignInToolChange,
  SummaryItem,
  toolsetSummaryLabel,
  UnderlyingModelItem,
  useReviewStyles,
  YAML_OPTS,
} from './reviewParts';
import { VALIDATION_REFUSAL_COPY } from '../../lib/egressCopy';
import { useFormHarnessRuntime } from '../../hooks/useFormHarnessRuntime';
import { ValidationRefusal } from '../ValidationRefusal';
import { useOrganizationDirectory } from '../OrganizationDirectoryProvider';
import {
  VISIBILITY_LABEL,
  visibilityText,
} from '@giantswarm/backstage-plugin-ui-react';
import { usePublicOwners } from '../NewAgentPage/hooks/usePublicOwners';
import type { Visibility } from '@giantswarm/backstage-plugin-ui-react';
import { OWNER_LABEL, ownerDisplayOf, tenantKindOf } from '../../lib/tenants';
import {
  contentNotKustomized,
  contentNotKustomizedReason,
  publicOwnerName,
} from '../../lib/publicNamespaces';

/**
 * A refused create in plain words where it is the public path's missing
 * kustomization file, else in agent-manager's.
 */
function refusalDescription(failure: {
  code?: AgentManagerErrorCode;
  message: string;
}): string {
  const refusal = contentNotKustomized(failure);
  return refusal ? contentNotKustomizedReason(refusal) : failure.message;
}

/** The headline for a refused write, by agent-manager's code. */
function refusalTitle(code: CreateAgentFailure['code']): string {
  if (code === 'forbidden') {
    return 'Not permitted';
  }
  if (code === 'conflict') {
    return 'Refused';
  }
  return 'Could not create the agent';
}

/**
 * The wizard's last step: "Check and create" for a new agent, "Check and
 * save" for an edited one (`EditAgentReview`).
 */
export function NewAgentReviewPage() {
  const { edit } = useNewAgentForm();
  return edit ? <EditAgentReview edit={edit} /> : <CreateAgentReview />;
}

/** The settings a create's follow-up carried, in words. */
function followUpLine(followUp: AgentApprovalChange | undefined): string {
  const parts = Object.entries(followUp?.settings ?? {}).map(
    ([selector, setting]) =>
      `${selector.replace(/^[a-z]+:/, '')} ${setting || 'without a setting'}`,
  );
  if (followUp?.default) {
    parts.push(`default ${followUp.default}`);
  }
  return parts.join(', ') || 'its approval settings';
}

function CreateAgentReview() {
  const classes = useReviewStyles();
  const navigate = useNavigate();
  const { details: newAgentLink, tools: toolsLink } = useAgentWizardLinks();
  const agentDetailLink = useRouteRef(agentDetailRouteRef);
  const { state, isComplete, isToolsetValid, discardDraft, clearSavedDraft } =
    useNewAgentForm();
  // Only to number the steps: with no skill repositories configured the skills
  // step doesn't exist. Cached by the time this page renders.
  const { hasRepositories } = useSkillCatalog(state.installation);

  // The toolset as the Tools step showed it — the same resolution for the same
  // person, from the same cached queries — so what is reviewed is exactly what
  // is applied, and the "selected without a sign-in" flag is repeated here.
  const toolCatalogue = useMusterToolCatalogue(state.installation);
  const { servers, labels } = useMusterServers(state.installation);
  // The selection with the sign-in tool the Tools step adds.
  const signIn = useSignInTool(
    state.installation,
    state.toolset,
    Boolean(state.signInToolDeclined),
  );
  const toolset = signIn.toolset;
  const resolution = useToolsetResolution(state.installation, toolset);
  const unsignedServers = useMemo(
    () =>
      unsignedServerSelectors(
        toolset,
        buildCatalogue(
          toolCatalogue.tools,
          servers,
          toolCatalogue.serversRequiringAuth,
        ),
      ),
    [toolset, toolCatalogue.tools, servers, toolCatalogue.serversRequiringAuth],
  );
  // What the release declares: the selection, or `preset:none` for none.
  const declared = useMemo(() => declaredToolset(toolset), [toolset]);
  const shape = toolsetShape(declared);

  // Persist the same deterministic avatar the UI renders onto the resource, as
  // the size-agnostic canonical URL on the installation's own avatars host —
  // what every A2A client loads, unlike the portal's backend-proxied `<img>`.
  // Seeded by the technical name so it matches the created agent; undefined
  // when the installation has no configured base domain (then the chart keeps
  // its default).
  const buildIconUrl = useAgentIconUrl();

  // The form as agent-manager's create contract. Memoized so the dry run is not
  // re-requested on every re-render — this page re-renders as the queries below
  // settle and as the deploy advances. Computed before the completeness guard
  // so the hook order stays stable (only rendered when complete).
  const { info, isLoading: isInfoLoading } = useAgentManagerInfo(
    state.installation,
  );
  const tagsSupported = supportsTags(info);
  // The approval settings, where agent-manager takes them: `create_agent`
  // takes all but an Allow over a connector's Ask and an allowing default,
  // which `set_agent_approval` sets right after (`followUp`).
  const platformTools = useWizardPlatformTools(state.installation, undefined);
  const approval = useWizardApproval(
    state.installation,
    toolset,
    state.approval,
    resolution,
    undefined,
    platformTools,
  );
  const approvalSplit = useMemo(
    () =>
      approval.supported
        ? createApprovalSplit(
            approval.tools,
            approval.default,
            approval.report.status === 'ready'
              ? approval.report.tools
              : undefined,
          )
        : undefined,
    [approval.supported, approval.tools, approval.default, approval.report],
  );
  const approvalPending =
    approval.support === 'reading' ||
    approval.coveragePending ||
    approval.report.status === 'loading';
  const spec = useMemo(() => {
    const composed = agentSpecOf(state, {
      toolset: declared,
      iconUrl: buildIconUrl(state.installation, state.slug),
      tags: tagsSupported,
    });
    if (!approvalSplit) {
      return composed;
    }
    const { toolset: _declared, ...rest } = composed;
    return {
      ...rest,
      tools: approvalSplit.tools,
      ...(approvalSplit.default && { default: approvalSplit.default }),
    };
  }, [state, declared, buildIconUrl, tagsSupported, approvalSplit]);
  const followUp = approvalSplit?.followUp;
  // agent-manager's preview of the follow-up (`validate_agent` with
  // `approval`), which says before the create whether the person may grant
  // its exceptions. Only a schema that surely has no `approval` skips it, and
  // `set_agent_approval` then decides after the create; an unread schema
  // still sends the follow-up, which agent-manager must confirm.
  const approvalPreviewSupport = useAgentApprovalSupport(
    approval.supported ? state.installation : undefined,
    'approval',
  );
  const previewsFollowUp =
    Boolean(followUp) && approvalPreviewSupport !== 'unsupported';
  const previewSupportPending =
    Boolean(followUp) && approvalPreviewSupport === 'reading';
  // The agent was created and its follow-up refused: what was not saved, and
  // agent-manager's words. The page then offers the agent, never a second
  // create of the same name.
  const [approvalFailure, setApprovalFailure] = useState<{
    message: string;
    notSaved: string;
    href?: string;
  }>();
  // Settings chosen on the Tools step while agent-manager's support cannot
  // be told: a create now would leave them out unseen, so there is none.
  const draftHasSettings =
    Object.keys(state.approval?.settings ?? {}).length > 0 ||
    Boolean(state.approval?.default);
  const approvalUnknown = draftHasSettings && approval.support === 'unread';
  const namespace = spec.namespace;
  // An organization's public namespace, which its page started the agent in.
  const { publicOwnerOf, directory, platformNamespaceOf } =
    useOrganizationDirectory();
  const publicOwner = state.installation
    ? publicOwnerOf(state.installation, namespace)
    : undefined;
  // The Owner and Visibility the Details step asked for, in its words.
  const platform = platformNamespaceOf(state.installation ?? '');
  const ownerName = publicOwner
    ? publicOwnerName(publicOwner)
    : ownerDisplayOf(namespace, directory, platform);
  // Visibility only where the Details step asked for it: some organization
  // offers the person its public namespace.
  const offersVisibility = usePublicOwners(state.installation).length > 0;
  let visibility: Visibility | undefined;
  if (publicOwner) {
    visibility = 'public';
  } else if (
    offersVisibility &&
    tenantKindOf(namespace, directory, platform) === 'organization'
  ) {
    visibility = 'organization';
  }

  // The platform Harness the runtime field shows, for its summary row.
  const { platformChoice } = useRuntimeChoices();
  // The Harness a refusal names, by the title the runtime field shows.
  const formRuntime = useFormHarnessRuntime();
  // Not before the sign-in tool is decided, nor before agent-manager says
  // whether it takes tags: the spec would differ from what Create sends.
  const proposal = previewsFollowUp ? { ...spec, approval: followUp } : spec;
  const validation = useValidateAgent(
    state.installation,
    isComplete &&
      isToolsetValid &&
      !signIn.isLoading &&
      !isInfoLoading &&
      !approvalPending &&
      !previewSupportPending
      ? proposal
      : undefined,
  );
  const creation = useCreateAgent(state.installation);
  const [commitResult, setCommitResult] = useState<
    CommitAgentResult | undefined
  >();

  const dryRun = validation.result;
  const approvalPreviewUnconfirmed = Boolean(
    previewsFollowUp && dryRun?.valid && !dryRun.approvalChecked,
  );
  const violations = dryRun?.errors ?? [];
  const notes = dryRun?.notes ?? [];
  const canWrite =
    !signIn.isLoading &&
    !approvalPending &&
    !previewSupportPending &&
    !approvalUnknown &&
    !approvalFailure &&
    Boolean(dryRun?.valid) &&
    !approvalPreviewUnconfirmed &&
    violations.length === 0 &&
    !validation.failure;
  const isBusy = creation.isDeploying || creation.isCommitting;
  // A refusal of the connectors shows next to them on the Tools step too.
  useConnectorsRefusal(
    [...violations, validation.failure?.message, creation.failure?.message],
    Boolean(dryRun),
  );
  // The button shows only when agent-manager reports the capability that lands
  // the manifests as a pull request (giantswarm/agent-manager#24).
  const canCommit = info?.capabilities?.commit === true;

  const onDeploy = useCallback(async () => {
    setCommitResult(undefined);
    setApprovalFailure(undefined);
    creation.reset();
    let result;
    try {
      result = await creation.deploy(spec, followUp);
    } catch {
      // Left to `creation.failure`, rendered inline below.
      return;
    }
    const target = agentDetailLink?.({
      installation: state.installation!,
      namespace,
      name: spec.name,
    });
    if (result.approvalFailure) {
      // The agent exists without the settings that were refused: said here,
      // with the way to it, rather than lost in a navigation.
      setApprovalFailure({
        message: result.approvalFailure,
        notSaved: followUpLine(followUp),
        href: target,
      });
      clearSavedDraft();
      return;
    }
    if (target) {
      // The detail page shows the template converging on the platform Harness
      // (get_agent_status until ready) for the agent it was handed.
      navigate(target, {
        state: {
          [AGENT_CREATED_STATE_KEY]: {
            installation: state.installation,
            namespace,
            name: spec.name,
            requestedBy: result.requestedBy,
          },
        },
      });
      // Created: the draft has done its job, and the next agent starts
      // empty.
      discardDraft();
    } else {
      // Nowhere to go: the page stays, with the form under the outcome, and
      // only the kept draft goes.
      clearSavedDraft();
    }
  }, [
    creation,
    spec,
    followUp,
    agentDetailLink,
    state.installation,
    namespace,
    navigate,
    discardDraft,
    clearSavedDraft,
  ]);

  const onCommit = useCallback(async () => {
    setCommitResult(undefined);
    creation.reset();
    let result;
    try {
      result = await creation.commit(spec);
    } catch {
      // Left to `creation.failure`.
      return;
    }
    setCommitResult(result);
    // The agent is in the pull request now (what `isProposed` says too); the
    // page still shows the form and the outcome, so only the kept draft goes.
    if (result.commit !== undefined) {
      clearSavedDraft();
    }
  }, [creation, spec, clearSavedDraft]);

  const createLabel = creation.isDeploying ? 'Creating…' : 'Create agent';
  const proposeLabel = creation.isCommitting
    ? 'Proposing…'
    : 'Propose as pull request instead';
  // At phone width the alternative leaves the footer for the page (C11):
  // beside Cancel, Back and Create it wrapped the footer to three rows, with
  // the primary button ending up bottom-left.
  const isPhone = usePhoneLayout();
  const proposeInFooter = canCommit && !isPhone;

  // "Back" (in the frame's footer) goes to the immediately preceding step,
  // which is always the Tools step.
  const backLink = toolsLink;
  const onBack = useCallback(() => {
    navigate(backLink ? backLink() : '..');
  }, [backLink, navigate]);

  // Memoized so the frame's footer slot only updates when the handlers/labels
  // actually change (see useProvidePageHeaderActions).
  const actions = useMemo(
    () => (
      <Flex gap="2" align="center" style={{ flexWrap: 'wrap' }}>
        {proposeInFooter && (
          <Button
            variant="tertiary"
            // A pull request carries no exceptions (set_agent_approval
            // grants them on a live agent only).
            isDisabled={isBusy || !canWrite || Boolean(followUp)}
            onPress={onCommit}
          >
            {proposeLabel}
          </Button>
        )}
        <Button
          variant="primary"
          isDisabled={isBusy || !canWrite}
          onPress={onDeploy}
        >
          {createLabel}
        </Button>
      </Flex>
    ),
    [
      isBusy,
      canWrite,
      followUp,
      proposeInFooter,
      onCommit,
      onDeploy,
      createLabel,
      proposeLabel,
    ],
  );

  // Surface the actions in the section's single header (Agent Platform) rather
  // than a second header of our own.
  useProvidePageHeaderActions(isComplete ? actions : null);

  // Reaching review with an incomplete form means a deep link or a reset —
  // send the user back to fill it in. (After all hooks, to keep their order
  // stable across renders.)
  if (!isComplete) {
    return <Navigate to={newAgentLink ? newAgentLink() : '..'} replace />;
  }
  // A toolset that cannot be applied (a malformed selector, over the inline
  // cap) is fixed on the Tools step; agent-manager would refuse it anyway.
  if (!isToolsetValid) {
    return <Navigate to={toolsLink ? toolsLink() : '..'} replace />;
  }

  const chart = info?.chart;
  // The Harness the person picked, else the platform Harness agent-manager
  // composes when the request names none.
  const harnessName = state.harness?.name ?? info?.harness?.name;
  const egressOrigins = parseEgressText(state.egressText);
  const valuesYaml = dryRun ? dump(dryRun.manifests.values, YAML_OPTS) : '';

  return (
    <AgentWizardFrame
      step="review"
      onBack={onBack}
      isProposed={commitResult?.commit !== undefined}
    >
      <Flex direction="column" gap="5">
        <WizardStepHeading title="Check and create">
          The agent is ready to chat with about a minute after you create it.
        </WizardStepHeading>

        {/* The plain summary first: what the person chose, in their words. */}
        <dl className={classes.plain} aria-label="Summary">
          <PlainRow label="Name">{state.name}</PlainRow>
          {state.description.trim() && (
            <PlainRow label="What it's for">{state.description}</PlainRow>
          )}
          {spec.tags && (
            <PlainRow label="Tags">{spec.tags.join(', ')}</PlainRow>
          )}
          {namespace && <PlainRow label={OWNER_LABEL}>{ownerName}</PlainRow>}
          {namespace && visibility && (
            <PlainRow label={VISIBILITY_LABEL}>
              {visibilityText('agent', visibility, state.installation ?? '')}
            </PlainRow>
          )}
          <PlainRow label="Model">
            {state.modelDisplayName ?? state.modelConfigName}
          </PlainRow>
          <PlainRow label={RUNTIME_LABEL}>
            {state.harness
              ? harnessTitle(state.harness)
              : platformRuntimeLine(platformChoice)}
          </PlainRow>
          {state.defaultWorkspace && (
            <PlainRow label="Default workspace">
              {state.defaultWorkspace}
            </PlainRow>
          )}
          {hasRepositories && (
            <PlainRow label="Skills">
              {state.selectedSkills.length === 0
                ? 'None'
                : state.selectedSkills.map(skill => skill.name).join(', ')}
            </PlainRow>
          )}
          {state.selectedPlugins.length > 0 && (
            <PlainRow label="Plugins">
              {state.selectedPlugins
                .map(pick => pluginSummary(pluginEntryOf(pick)))
                .join('; ')}
            </PlainRow>
          )}
          <PlainRow label="Tools">
            {toolsetSummaryLabel(
              shape,
              declared,
              connector => labels.get(connector) ?? connector,
            )}
            {signIn.status === 'added' && (
              <SignInToolChange change="added" signIn={signIn} />
            )}
          </PlainRow>
          {approval.supported && approval.report.status === 'ready' && (
            <PlainRow label="Approval">
              {reportSummary(approval.report)}
            </PlainRow>
          )}
          {/* Beside the muster servers above, which "Tools" sums up. */}
          {state.connectors.length > 0 && (
            <PlainRow label={ORGANIZATION_CONNECTORS_LABEL}>
              {state.connectors.join(', ')}
            </PlainRow>
          )}
        </dl>

        {shape === 'full' && (
          <Alert
            status="warning"
            title="Full gateway access"
            description="This agent can discover and call every tool the gateway exposes to whoever invokes it, platform tools included."
          />
        )}

        <PrivateSkillsNote
          installation={state.installation!}
          skills={spec.skills}
          plugins={spec.plugins}
          namespace={namespace}
        />

        {/* What decides whether Create is offered, in sight: the check is
            agent-manager's dry run of exactly what gets applied. */}
        {validation.isLoading && !dryRun && (
          <Text color="secondary">Checking the configuration…</Text>
        )}
        {validation.failure?.kind === 'not-connected' && (
          <ConnectAgentManager
            installation={state.installation!}
            message={validation.failure.message}
            signInRequired={validation.failure.signInRequired}
          />
        )}
        <ApprovalChartRefusal failure={validation.failure} />
        {approvalPreviewUnconfirmed && (
          <Alert
            status="warning"
            title="The connector exception could not be checked"
            description="Remove the exception on the Tools step to create this agent. This installation cannot preview the grant."
          />
        )}
        {validation.failure?.kind === 'refused' &&
          !noApprovalChartRefusal(validation.failure) && (
            <Alert
              status="danger"
              title="agent-manager refused the dry run"
              description={validation.failure.message}
            />
          )}
        {validation.failure?.kind === 'error' && (
          <Alert
            status="danger"
            title="Could not reach agent-manager"
            description={validation.failure.message}
          />
        )}
        {violations.length > 0 && (
          <ValidationRefusal
            errors={violations}
            title={VALIDATION_REFUSAL_COPY.createTitle}
            harness={formRuntime.harness}
          />
        )}
        {notes.length > 0 && <Notes notes={notes} />}

        {creation.failure?.kind === 'not-connected' && (
          <ConnectAgentManager
            installation={state.installation!}
            message={creation.failure.message}
            signInRequired={creation.failure.signInRequired}
            // The create's refusal is the mutation's, kept until the next
            // write: cleared once signed in, so the person creates again
            // (the dry run re-reads by itself, with every muster query).
            onSignedIn={creation.reset}
          />
        )}
        <ApprovalChartRefusal failure={creation.failure} />
        {creation.failure?.kind === 'refused' &&
          !noApprovalChartRefusal(creation.failure) && (
            <Alert
              status="danger"
              title={refusalTitle(creation.failure.code)}
              description={refusalDescription(creation.failure)}
            />
          )}
        {creation.failure?.kind === 'error' && (
          <Alert
            status="danger"
            title="Could not create the agent"
            description={creation.failure.message}
          />
        )}
        {commitResult && <CommitOutcome result={commitResult} />}
        {approvalFailure && (
          <Flex direction="column" align="start" gap="1">
            <Alert
              status="warning"
              title="The agent was created without some of its approval settings"
              description={`Not saved: ${approvalFailure.notSaved}. Until they are, the connectors' settings apply to those tools. Open the agent and edit its tools to set them again.`}
            />
            <Text variant="body-small" color="secondary">
              agent-manager said: {approvalFailure.message}
            </Text>
            {approvalFailure.href && (
              <Button
                variant="secondary"
                onPress={() => navigate(approvalFailure.href!)}
              >
                Open the agent
              </Button>
            )}
          </Flex>
        )}
        {approvalUnknown && (
          <Alert
            status="warning"
            title="The approval settings can't be checked right now"
            description="agent-manager's tools could not be read, so a create now would leave out the settings you chose. Nothing is created until they can be read; try again in a moment."
          />
        )}
        {canCommit && followUp && (
          <Text variant="body-small" color="secondary">
            A pull request carries no exceptions, so this agent can only be
            created live while it skips a connector's Ask.
          </Text>
        )}

        {canCommit && isPhone && (
          <Flex direction="column" align="start" gap="1">
            <Text variant="body-small" color="secondary">
              Rather have the change reviewed before it is applied?
            </Text>
            <Button
              variant="secondary"
              isDisabled={isBusy || !canWrite || Boolean(followUp)}
              onPress={onCommit}
            >
              {proposeLabel}
            </Button>
          </Flex>
        )}

        {/* Everything Kubernetes-shaped, collapsed: the release, where it
            lands, what the toolset resolves to and agent-manager's dry run. */}
        <details className={classes.technical}>
          <summary className={classes.technicalSummary}>
            Technical details
          </summary>
          <div className={classes.detailsBody}>
            <Text as="p" variant="body-small" color="secondary">
              agent-manager composes your configuration into a release of the{' '}
              <span className={classes.code}>agent</span> chart
              {chart ? (
                <>
                  {' '}
                  (<span className={classes.code}>{chart.semver}</span>)
                </>
              ) : null}
              : a Flux <span className={classes.code}>HelmRelease</span> and the
              shared <span className={classes.code}>OCIRepository</span> that
              sources the chart. Creating applies them to{' '}
              <strong>{state.installation}</strong> as you, and the agent runs
              on
              {state.harness ? ' the Harness' : ' the platform Harness'}
              {harnessName ? (
                <>
                  {' '}
                  <span className={classes.code}>{harnessName}</span>
                </>
              ) : null}
              . Below is agent-manager's dry run of it.
            </Text>

            <div className={classes.summary}>
              <SummaryItem label="Technical name">
                <span className={classes.code}>{spec.name}</span>
              </SummaryItem>
              <SummaryItem label="Environment">
                <span className={classes.code}>{state.installation}</span>
              </SummaryItem>
              <SummaryItem label="Namespace">
                <span className={classes.code}>{namespace}</span>
              </SummaryItem>
              <SummaryItem label="Model">
                <span className={classes.code}>{spec.modelConfig}</span>
              </SummaryItem>
              <UnderlyingModelItem
                installation={state.installation}
                modelConfigName={state.modelConfigName}
                namespace={state.modelConfigNamespace}
              />
              <SummaryItem label="Chart">
                {chart ? (
                  <Text variant="body-small">
                    <span className={classes.code}>
                      {chart.ociUrl}:{chart.semver}
                    </span>
                    {chart.latestVersion ? (
                      <Text variant="body-x-small" color="secondary">
                        latest {chart.latestVersion}
                      </Text>
                    ) : null}
                  </Text>
                ) : (
                  <Text variant="body-small" color="secondary">
                    Reported by agent-manager
                  </Text>
                )}
              </SummaryItem>
              <SummaryItem label="Harness">
                {harnessName ? (
                  <span className={classes.code}>{harnessName}</span>
                ) : (
                  <Text variant="body-small" color="secondary">
                    The platform Harness
                  </Text>
                )}
              </SummaryItem>
              <SummaryItem label="Toolset">
                <Text variant="body-small">
                  <span className={classes.code}>{declared.join(', ')}</span>
                </Text>
              </SummaryItem>
              {state.egressPolicyRefs.length > 0 && (
                <SummaryItem label="EgressPolicies">
                  <PickedEgressPolicies
                    installation={state.installation}
                    namespace={state.modelConfigNamespace}
                    names={state.egressPolicyRefs}
                  />
                </SummaryItem>
              )}
              {egressOrigins.length > 0 && (
                <SummaryItem label="Extra egress">
                  <Text variant="body-small">
                    <span className={classes.code}>
                      {egressOrigins.join(', ')}
                    </span>
                  </Text>
                </SummaryItem>
              )}
              {/* Each skill at the commit it is pinned to: the plain summary
                  names them, this is what is written. */}
              {hasRepositories && state.selectedSkills.length > 0 && (
                <SummaryItem label="Skill pins">
                  <Text variant="body-small">
                    {state.selectedSkills.map((skill, index) => (
                      <span key={`${skill.repoUrl}#${skill.path}`}>
                        {index > 0 ? ', ' : ''}
                        {skill.name}{' '}
                        <span className={classes.code}>
                          @<CommitSha value={skill.commit} />
                        </span>
                      </span>
                    ))}
                  </Text>
                </SummaryItem>
              )}
              {state.selectedPlugins.length > 0 && (
                <SummaryItem label="Plugin pins">
                  <Text variant="body-small">
                    {state.selectedPlugins.map(({ plugin }, index) => (
                      <span key={`${plugin.repoUrl}#${plugin.path}`}>
                        {index > 0 ? ', ' : ''}
                        {plugin.name}{' '}
                        <span className={classes.code}>
                          @<CommitSha value={plugin.commit} />
                        </span>
                      </span>
                    ))}
                  </Text>
                </SummaryItem>
              )}
            </div>

            <div className={classes.section}>
              <SectionTitle
                title="What the tools resolve to"
                description="This is the toolset the agent declares and what it resolves to for you right now. Resolution happens per person: someone with access to more connectors sees more through the same agent, never less than the toolset allows."
              />
              <Flex direction="column" gap="3">
                {shape === 'none' && (
                  <Alert
                    status="info"
                    title="No tools"
                    description="A chat-only agent: the release renders no gateway entry."
                  />
                )}
                {unsignedServers.length > 0 && (
                  <Alert
                    status="info"
                    title="Selected without a sign-in"
                    description={`${unsignedServers.join(
                      ', ',
                    )} — part of the toolset, resolving for the people who have access to them. The list below is incomplete for you until you sign in to them.`}
                  />
                )}
                <ToolsetResolutionList
                  resolution={resolution}
                  servers={servers}
                />
              </Flex>
            </div>

            {dryRun && (
              <div className={classes.section}>
                <SectionTitle
                  title="Resources to apply"
                  description={
                    <>
                      agent-manager's dry run (
                      <span className={classes.code}>validate_agent</span>): the
                      Flux <span className={classes.code}>OCIRepository</span>{' '}
                      that sources the chart and the{' '}
                      <span className={classes.code}>HelmRelease</span> that
                      installs the agent, with its values inlined and every
                      skill pinned to a commit. Applied to{' '}
                      <span className={classes.code}>{state.installation}</span>{' '}
                      exactly as shown.
                    </>
                  }
                />
                <div className={classes.files}>
                  <FileView
                    filename={`${spec.name}.yaml`}
                    content={dryRun.manifests.helmRelease}
                    language="yaml"
                  />
                  <FileView
                    filename="agent.yaml"
                    content={dryRun.manifests.ociRepository}
                    language="yaml"
                  />
                </div>
                <Text variant="body-x-small" color="secondary">
                  Values validated against the chart's schema at version{' '}
                  <span className={classes.code}>{dryRun.schemaVersion}</span> (
                  {dryRun.schemaSource}).
                </Text>
              </div>
            )}

            {dryRun && chart && (
              <details className={classes.details}>
                <summary className={classes.summaryLine}>
                  Install manually instead
                </summary>
                <div className={classes.detailsBody}>
                  <Text variant="body-small" color="secondary">
                    To keep it in your own GitOps repo or apply it yourself,
                    copy the resources above, or save the composed values and
                    run the command once against the cluster.
                  </Text>
                  <FileView
                    filename={`${spec.name}-values.yaml`}
                    content={valuesYaml}
                    language="yaml"
                  />
                  <CodeBlock text={helmInstallCommand(spec, chart)} />
                </div>
              </details>
            )}
          </div>
        </details>
      </Flex>
    </AgentWizardFrame>
  );
}
