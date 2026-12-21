import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Navigate,
  Route,
  Routes,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import { Alert, Button, ButtonLink, Flex, Text } from '@backstage/ui';
import {
  ToolCallApproval,
  type PendingToolCallApproval,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  EmptyStateCard,
  LoadingIndicator,
  useProvidePageHeaderActions,
  WizardFrame,
  WizardStepHeading,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  DEPLOY_APP_STEPS,
  useDeployAppForm,
  type DeployAppForm,
  type DeployAppStep,
} from '../../hooks/useDeployAppForm';
import { useDeployableEntity } from '../../hooks/useAppDeploymentOffer';
import {
  chartNotOfferedReason,
  type DeployableChart,
} from '../../lib/appDeployments';
import { CLUSTER_MANAGER_SERVER } from '../../lib/clusterManager';
import { writeLabel } from '../CreateClusterForm';
import { NotConnectedAlert } from '../NotConnectedAlert';
import {
  DeployAppClusterFields,
  DeployAppConfigurationFields,
  DeployAppOutcome,
  DeployAppReview,
  DeployAppVersionFields,
  UnreadableEnvironments,
} from '../DeployAppForm';

/** An app's page in the Software section, by the route ref's parameters. */
export type SoftwareAppPageParams = {
  installationName: string;
  kind: string;
  namespace: string;
  name: string;
};

/** Where the Deploy flow's steps and exits are, from the app's route refs. */
export type DeployAppLinks = {
  /** A step's path, without the query string: `/software/apps/deploy[/<step>]`. */
  step: (step: DeployAppStep) => string;
  /** The entity's page in the Software catalog, where Close and Cancel go. */
  entity: (entityRef: string) => string | undefined;
  /** The Software catalog, where Close goes without an entity. */
  catalog: string;
  /** A release's page in the Software section, where a Deploy lands. */
  app: (params: SoftwareAppPageParams) => string;
};

/** The query parameter that names the entity the flow deploys. */
export const DEPLOY_ENTITY_PARAM = 'entity';

const STEP_LABELS: Record<DeployAppStep, string> = {
  version: 'Version',
  cluster: 'Cluster',
  configuration: 'Configuration',
  review: 'Review',
};

/** The path segment of each step under the flow's own path. */
const STEP_PATHS: Record<DeployAppStep, string> = {
  version: '',
  cluster: 'cluster',
  configuration: 'configuration',
  review: 'review',
};

/** A step's path relative to the flow: `''` for the first. */
export function deployAppStepPath(step: DeployAppStep): string {
  return STEP_PATHS[step];
}

/**
 * Deploy an app, a page of the Software section opened from a catalog
 * entity's Deploy (`/software/apps/deploy?entity=<ref>`), built like New
 * agent and New cluster on `WizardFrame`: Version (the chart, its version
 * and how it follows new ones), Cluster (environment, workload cluster,
 * name, namespace, registry credentials), Configuration (the values) and
 * Review (both modes' dry runs through cluster-manager, Commit or Deploy).
 * The state lives above the steps, so moving between them keeps it; a step
 * whose earlier steps are incomplete sends the person to the first of them.
 * A Deploy lands on the release's page; a Commit stays with the pull
 * request.
 */
export function DeployAppPage({ links }: { links: DeployAppLinks }) {
  const [params] = useSearchParams();
  const entityRef = params.get(DEPLOY_ENTITY_PARAM) ?? undefined;
  const read = useDeployableEntity(entityRef);
  const closeHref = (entityRef && links.entity(entityRef)) || links.catalog;

  if (!entityRef || read.isLoading || read.error || read.notFound) {
    return (
      <BareFrame closeHref={closeHref}>
        {read.isLoading ? (
          <LoadingIndicator label="Reading the app from the catalog…" />
        ) : (
          <EmptyStateCard
            title="No app to deploy"
            description={
              read.error
                ? `The catalog could not be read: ${read.error.message}`
                : 'Open Deploy from an app in the Software catalog: this address names none the catalog has.'
            }
          />
        )}
      </BareFrame>
    );
  }
  if (read.charts.length === 0) {
    return (
      <BareFrame closeHref={closeHref}>
        <EmptyStateCard
          title="This app cannot be deployed here"
          description="Its catalog entry names no chart to deploy: it is not tagged helmchart-deployable, or its giantswarm.io/helmcharts annotation is empty."
        />
      </BareFrame>
    );
  }
  return (
    <DeployAppFlow
      links={links}
      entityRef={entityRef}
      entityName={read.entity?.metadata.title ?? read.entity?.metadata.name}
      charts={read.charts}
      closeHref={closeHref}
    />
  );
}

/** The frame while there is nothing to deploy yet: no steps. */
function BareFrame({
  closeHref,
  children,
}: {
  closeHref: string;
  children: ReactNode;
}) {
  return (
    <WizardFrame
      title="Deploy an app"
      documentTitle={['Deploy an app', 'Apps', 'Software']}
      context="Software / Apps"
      closeHref={closeHref}
      width="medium"
    >
      {children}
    </WizardFrame>
  );
}

type FlowProps = {
  links: DeployAppLinks;
  entityRef: string;
  entityName: string | undefined;
  charts: DeployableChart[];
  closeHref: string;
};

function DeployAppFlow(props: FlowProps) {
  const { links, entityRef, charts } = props;
  const form = useDeployAppForm({ charts });
  const search = `?${DEPLOY_ENTITY_PARAM}=${encodeURIComponent(entityRef)}`;
  const hrefOf = useCallback(
    (step: DeployAppStep) => `${links.step(step)}${search}`,
    [links, search],
  );
  const { offers } = form;

  // Steps once a chart is deployed somewhere, or may be (after a sign-in, or
  // where an environment could not be read); the reason only when none is.
  if (!offers.mayDeploy) {
    return (
      <Frame {...props} form={form} step="version" hrefOf={hrefOf}>
        {offers.isLoading ? (
          <LoadingIndicator label="Reading where the app can be deployed…" />
        ) : (
          <EmptyStateCard
            title="This app cannot be deployed here"
            description={noOfferReason(form)}
          />
        )}
      </Frame>
    );
  }

  const guard = (step: DeployAppStep, element: ReactNode) => {
    const at = DEPLOY_APP_STEPS.indexOf(step);
    const first = DEPLOY_APP_STEPS.indexOf(form.firstIncomplete);
    return first < at ? (
      <Navigate to={hrefOf(DEPLOY_APP_STEPS[first])} replace />
    ) : (
      element
    );
  };

  return (
    <Routes>
      <Route
        index
        element={<VersionStep {...props} form={form} hrefOf={hrefOf} />}
      />
      <Route
        path="cluster"
        element={guard(
          'cluster',
          <ClusterStep {...props} form={form} hrefOf={hrefOf} />,
        )}
      />
      <Route
        path="configuration"
        element={guard(
          'configuration',
          <ConfigurationStep {...props} form={form} hrefOf={hrefOf} />,
        )}
      />
      <Route
        path="review"
        element={
          form.isReviewing ? (
            <ReviewStep {...props} form={form} hrefOf={hrefOf} />
          ) : (
            <Navigate
              to={hrefOf(
                form.firstIncomplete === 'review'
                  ? 'configuration'
                  : form.firstIncomplete,
              )}
              replace
            />
          )
        }
      />
      <Route path="*" element={<Navigate to={hrefOf('version')} replace />} />
    </Routes>
  );
}

/** Why no environment deploys any of the charts: none deploys apps, or none takes their registries. */
function noOfferReason(form: DeployAppForm): string {
  const reasons = form.offers.charts.map(o => chartNotOfferedReason(o.chart));
  return reasons.length === 1
    ? reasons[0]
    : `None of your environments deploys this app's charts. ${reasons.join(' ')}`;
}

type StepProps = FlowProps & {
  form: DeployAppForm;
  hrefOf: (step: DeployAppStep) => string;
};

function Frame({
  form,
  entityName,
  closeHref,
  hrefOf,
  step,
  onBack,
  children,
}: StepProps & {
  step: DeployAppStep;
  onBack?: () => void;
  children: ReactNode;
}) {
  const reachable = (candidate: DeployAppStep) =>
    !form.isWriting &&
    DEPLOY_APP_STEPS.indexOf(candidate) <=
      DEPLOY_APP_STEPS.indexOf(form.firstIncomplete) &&
    candidate !== 'review';
  const isDirty =
    !form.isDone &&
    Boolean(
      form.valuesText ||
      form.registryUsername ||
      form.range ||
      form.semverFilter ||
      form.cluster,
    );
  const title = `Deploy ${entityName ?? 'an app'}`;
  return (
    <WizardFrame
      title={title}
      documentTitle={[title, 'Apps', 'Software']}
      context="Software / Apps"
      steps={DEPLOY_APP_STEPS.map(id => ({
        id,
        label: STEP_LABELS[id],
        href: reachable(id) ? hrefOf(id) : undefined,
      }))}
      currentStep={step}
      closeHref={closeHref}
      confirmDiscard={isDirty}
      onBack={onBack}
      width="medium"
    >
      {children}
    </WizardFrame>
  );
}

/**
 * The step's primary action: Next to `next` once the step's fields are
 * complete, else every field's problem shown.
 */
function useNextAction(
  form: DeployAppForm,
  step: DeployAppStep,
  next: () => void,
  label = 'Next',
) {
  const complete = form.stepComplete[step];
  const { reveal } = form;
  const onNext = useCallback(() => {
    if (complete) {
      next();
    } else {
      reveal();
    }
  }, [complete, next, reveal]);
  const actions = useMemo(
    () => (
      <Button variant="primary" onPress={onNext}>
        {label}
      </Button>
    ),
    [onNext, label],
  );
  useProvidePageHeaderActions(actions);
  return onNext;
}

function VersionStep(props: StepProps) {
  const { form, hrefOf } = props;
  const navigate = useNavigate();
  const onNext = useNextAction(form, 'version', () =>
    navigate(hrefOf('cluster')),
  );
  return (
    <Frame {...props} step="version">
      <WizardStepHeading title="Choose the version">
        The chart and the version to deploy, and whether the deployment follows
        newer versions on its own.
      </WizardStepHeading>
      {form.offers.needsSignIn.map(needed => (
        <NotConnectedAlert
          key={needed.installation}
          installation={needed.installation}
          message={needed.message}
          signInRequired={needed.signInRequired}
          action="Apps are deployed"
          server={CLUSTER_MANAGER_SERVER}
          onSignedIn={() => form.offers.refresh(needed.installation)}
        />
      ))}
      {/* No environment to read the versions from: the reason is needed here.
          Otherwise it shows on Cluster, where the environment is chosen. */}
      {!form.offers.isLoading && form.offer.installations.length === 0 && (
        <UnreadableEnvironments form={form} />
      )}
      <form
        onSubmit={event => {
          event.preventDefault();
          onNext();
        }}
      >
        <DeployAppVersionFields form={form} />
      </form>
    </Frame>
  );
}

function ClusterStep(props: StepProps) {
  const { form, hrefOf } = props;
  const navigate = useNavigate();
  const onNext = useNextAction(form, 'cluster', () =>
    navigate(hrefOf('configuration')),
  );
  return (
    <Frame {...props} step="cluster" onBack={() => navigate(hrefOf('version'))}>
      <WizardStepHeading title="Choose where it runs">
        A workload cluster in one of your environments, and the name and
        namespace the app gets there.
      </WizardStepHeading>
      <form
        onSubmit={event => {
          event.preventDefault();
          onNext();
        }}
      >
        <DeployAppClusterFields form={form} />
      </form>
    </Frame>
  );
}

function ConfigurationStep(props: StepProps) {
  const { form, hrefOf } = props;
  const navigate = useNavigate();
  const { review, judging, isWriting, stepComplete, reveal } = form;

  // On to Review once its answers are in this state: Review without them
  // goes back here.
  const [toReview, setToReview] = useState(false);
  useEffect(() => {
    if (toReview && form.isReviewing) {
      setToReview(false);
      navigate(hrefOf('review'));
    }
  }, [toReview, form.isReviewing, navigate, hrefOf]);

  // Leaving the step while its dry runs run drops them and their approvals.
  const leave = useRef(form.cancelChecks);
  leave.current = form.judging ? form.cancelChecks : () => {};
  useEffect(() => () => leave.current(), []);

  const onReview = useCallback(async () => {
    if (!stepComplete.configuration) {
      reveal();
      return;
    }
    if (await review()) {
      setToReview(true);
    }
  }, [review, stepComplete.configuration, reveal]);

  const actions = useMemo(
    () => (
      <Button
        variant="primary"
        onPress={onReview}
        isDisabled={judging || isWriting}
      >
        {judging ? 'Checking…' : 'Review'}
      </Button>
    ),
    [onReview, judging, isWriting],
  );
  useProvidePageHeaderActions(actions);

  return (
    <Frame
      {...props}
      step="configuration"
      onBack={() => navigate(hrefOf('cluster'))}
    >
      <WizardStepHeading title="Configure the app">
        Values for the chart, as YAML, on top of its defaults. Leave it empty to
        deploy with the chart's defaults.
      </WizardStepHeading>
      <Flex direction="column" gap="4">
        <DeployAppConfigurationFields form={form} />
        {isWriting && (
          <Text variant="body-small" color="secondary">
            The write started on Review is still ending. Review opens once it
            has.
          </Text>
        )}
        {form.checkDeclined && (
          <Alert
            status="warning"
            title="Not checked: the check was not approved"
            description="cluster-manager checks a deployment here only through deploy_app, which asks for approval even for its dry run. Nothing was checked or written."
            customActions={
              <Button
                size="small"
                variant="secondary"
                onPress={() => void onReview()}
              >
                Check again
              </Button>
            }
          />
        )}
        {form.checkApproval.pending && (
          <ToolCallApproval
            pending={form.checkApproval.pending}
            onSettled={form.checkApproval.settle}
            summary={approvalSummary(form, form.checkApproval.pending)}
          />
        )}
      </Flex>
    </Frame>
  );
}

function ReviewStep(props: StepProps) {
  const { form, hrefOf, links, closeHref } = props;
  const navigate = useNavigate();
  const { mode, isBusy, isDone, applied, committed, isWriting, submit } = form;

  const onWrite = useCallback(async () => {
    const sent = mode;
    const result = await submit();
    // Applied whole: the release's page follows it as it comes up.
    if (result && sent === 'apply' && !result.partial && form.target) {
      navigate(
        links.app({
          installationName: form.target,
          kind: 'helmrelease',
          namespace: result.app?.namespace ?? result.namespace,
          name: result.app?.release ?? form.releaseName,
        }),
      );
    }
  }, [mode, submit, navigate, links, form.target, form.releaseName]);

  const onBack = useCallback(
    () => navigate(hrefOf('configuration')),
    [navigate, hrefOf],
  );

  // The write's approval is this step's: leaving it (the browser's Back
  // too) cancels the request, and nothing is written.
  const { cancelAll: cancelWrite } = form.writeApproval;
  const leave = useRef(form.cancelChecks);
  leave.current = form.judging ? form.cancelChecks : () => {};
  useEffect(
    () => () => {
      cancelWrite();
      leave.current();
    },
    [cancelWrite],
  );

  const actions = useMemo(() => {
    if (committed) {
      return (
        <ButtonLink variant="primary" href={closeHref}>
          Back to the app
        </ButtonLink>
      );
    }
    return (
      <Button
        variant="primary"
        onPress={onWrite}
        isDisabled={!mode || isBusy || Boolean(applied?.partial)}
      >
        {writeLabel(mode, isWriting)}
      </Button>
    );
  }, [committed, closeHref, onWrite, mode, isBusy, applied, isWriting]);
  useProvidePageHeaderActions(actions);

  const refusal = refusalOf(form);
  return (
    <Frame
      {...props}
      step="review"
      onBack={isDone || isBusy ? undefined : onBack}
    >
      <WizardStepHeading title="Review and deploy">
        {form.verdicts?.commit.state === 'unavailable'
          ? 'cluster-manager checked the deployment. Deploy applies it on the environment as you.'
          : 'cluster-manager checked the deployment both ways it can be written: as a pull request in the repository that owns the cluster, or applied on the environment. Choose one.'}
      </WizardStepHeading>
      <Flex direction="column" gap="4">
        {refusal && (
          <Alert
            status="danger"
            title="Could not deploy the app as configured"
            description={`${refusal} Go back to change it.`}
          />
        )}
        <DeployAppReview form={form} />
        {form.checkApproval.pending && (
          <ToolCallApproval
            pending={form.checkApproval.pending}
            onSettled={form.checkApproval.settle}
            summary={approvalSummary(form, form.checkApproval.pending)}
          />
        )}
        {form.writeApproval.pending && (
          <ToolCallApproval
            pending={form.writeApproval.pending}
            onSettled={form.writeApproval.settle}
            summary={approvalSummary(form, form.writeApproval.pending)}
          />
        )}
        <DeployAppOutcome form={form} onContinue={onWrite} />
      </Flex>
    </Frame>
  );
}

/** An argument of the request as muster shows it, its JSON parsed. */
function requestArgument(
  pending: PendingToolCallApproval,
  key: string,
): unknown {
  const shown = pending.view.arguments.find(a => a.key === key)?.value;
  try {
    return shown === undefined ? undefined : JSON.parse(shown);
  } catch {
    return shown;
  }
}

/**
 * What the person approves, in the page's words, read from the request
 * itself: a dry run (`dryRun: true`) checks and writes nothing; anything
 * else is the write, in the mode the request names.
 */
function approvalSummary(
  form: DeployAppForm,
  pending: PendingToolCallApproval,
): string {
  const mode =
    requestArgument(pending, 'mode') === 'commit' ? 'commit' : 'apply';
  const name = requestArgument(pending, 'name');
  const cluster = requestArgument(pending, 'cluster');
  const what =
    `${typeof name === 'string' ? name : 'the app'} to cluster ${typeof cluster === 'string' ? cluster : ''}`.trim();
  if (requestArgument(pending, 'dryRun') === true) {
    return `Check, without writing anything, what ${mode === 'commit' ? 'the pull request' : 'Deploy'} would do for ${what}. This cluster-manager checks a deployment only through deploy_app, which asks for approval even for its dry run.`;
  }
  return mode === 'commit'
    ? `Open the pull request that deploys ${what}.`
    : `Deploy ${what} on ${form.target ?? 'the environment'} now.`;
}

/**
 * Why neither mode can deploy the app, worded for the modes cluster-manager
 * was asked: `undefined` where one can, or where signing in comes first.
 */
function refusalOf(form: DeployAppForm): string | undefined {
  const { verdicts } = form;
  if (!verdicts || form.notConnected) {
    return undefined;
  }
  if (verdicts.apply.state === 'ready' || verdicts.commit.state === 'ready') {
    return undefined;
  }
  const refused = (['commit', 'apply'] as const).filter(
    m => verdicts[m].state === 'refused',
  );
  if (refused.length === 2) {
    return 'cluster-manager refused both ways of writing it; the notes below say why.';
  }
  if (refused.length === 1) {
    return refused[0] === 'apply'
      ? 'cluster-manager refused to deploy it; the note below says why.'
      : 'cluster-manager refused to commit it; the note below says why.';
  }
  return 'Neither way of writing it is available here; the notes below say why.';
}
