import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { Alert, Button, ButtonLink, Flex } from '@backstage/ui';
import {
  EmptyStateCard,
  LoadingIndicator,
  useProvidePageHeaderActions,
  WizardFrame,
  WizardStepHeading,
} from '@giantswarm/backstage-plugin-ui-react';

import { useCreateClusterOffer } from '../../hooks/useCreateClusterOffer';
import {
  CreateClusterFields,
  CreateClusterOutcome,
  CreateClusterReview,
  useCreateClusterForm,
  type CreateClusterForm,
} from '../CreateClusterForm';
import { writeLabel } from '../CreateClusterDialog/CreateClusterDialog';

/** A cluster's page, by the parameters of the app's route ref for it. */
export type ClusterPageParams = {
  installationName: string;
  namespace: string;
  name: string;
};

/** Where the create-cluster page's steps and exits are, from the app's route refs. */
export type CreateClusterLinks = {
  /** The first step, the form: `/platform/clusters/new`. */
  details: string;
  /** The review: `/platform/clusters/new/review`. */
  review: string;
  /** The clusters list, where Close and Cancel go. */
  clusters: string;
  /** A cluster's page, where a Deploy lands. */
  cluster: (params: ClusterPageParams) => string;
};

type StepId = 'details' | 'review';

/**
 * Create cluster as a page of the Platform section, built like New agent: a
 * wizard of two steps, Details (the form, its installation picker labelled
 * Environment) and Review (both modes' dry runs, the mode notes, the
 * manifests folded under Technical details). The form is the classic
 * dialog's (`useCreateClusterForm`), kept while the person moves between the
 * steps. A Deploy lands on the new cluster's page, which follows it as it
 * comes up, as a created agent lands on its page; a Commit stays on the
 * review with the pull request. Reached with nothing to review, Review goes
 * back to Details; any other address under it, too.
 */
export function CreateClusterPage({ links }: { links: CreateClusterLinks }) {
  const offer = useCreateClusterOffer();
  const form = useCreateClusterForm({
    installations: offer.installations,
    isActive: true,
  });

  if (offer.installations.length === 0) {
    return (
      <Frame form={form} links={links} step="details">
        {offer.isLoading ? (
          <LoadingIndicator label="Reading where clusters can be created…" />
        ) : (
          <EmptyStateCard
            title="Clusters cannot be created here"
            description={
              offer.disabledReason ??
              'None of your environments has a cluster-manager that creates clusters.'
            }
          />
        )}
      </Frame>
    );
  }

  return (
    <Routes>
      <Route index element={<DetailsStep form={form} links={links} />} />
      <Route
        path="review"
        element={
          form.isReviewing ? (
            <ReviewStep form={form} links={links} />
          ) : (
            <Navigate to={links.details} replace />
          )
        }
      />
      <Route path="*" element={<Navigate to={links.details} replace />} />
    </Routes>
  );
}

function Frame({
  form,
  links,
  step,
  onBack,
  children,
}: {
  form: CreateClusterForm;
  links: CreateClusterLinks;
  step: StepId;
  onBack?: () => void;
  children: ReactNode;
}) {
  // Something typed would be lost; nothing is once the cluster is written.
  const isDirty =
    !form.isDone &&
    Boolean(
      form.name ||
      form.organization ||
      form.description ||
      form.valuesText ||
      form.identity,
    );
  return (
    <WizardFrame
      title="New cluster"
      documentTitle={['New cluster', 'Clusters', 'Platform']}
      context="Platform / Clusters"
      steps={[
        { id: 'details', label: 'Details', href: links.details },
        { id: 'review', label: 'Review' },
      ]}
      currentStep={step}
      closeHref={links.clusters}
      confirmDiscard={isDirty}
      onBack={onBack}
      width="medium"
    >
      {children}
    </WizardFrame>
  );
}

function DetailsStep({
  form,
  links,
}: {
  form: CreateClusterForm;
  links: CreateClusterLinks;
}) {
  const navigate = useNavigate();
  const { isReviewing, isDone, backToForm, review, judging } = form;
  // Back on the form (Back, the step strip, the browser): its review is
  // asked again on Review, for the form as it then stands. On arrival only:
  // Review sets the answers here before it moves on.
  useEffect(() => {
    if (isReviewing && !isDone) {
      backToForm();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // On to Review once its answers are in this state: the router's update
  // can land before them, and Review without answers goes back here.
  const [toReview, setToReview] = useState(false);
  useEffect(() => {
    if (toReview && isReviewing) {
      setToReview(false);
      navigate(links.review);
    }
  }, [toReview, isReviewing, navigate, links.review]);

  const onReview = useCallback(async () => {
    if (await review()) {
      setToReview(true);
    }
  }, [review]);

  const actions = useMemo(
    () => (
      <Button variant="primary" onPress={onReview} isDisabled={judging}>
        {judging ? 'Checking…' : 'Review'}
      </Button>
    ),
    [onReview, judging],
  );
  useProvidePageHeaderActions(actions);

  return (
    <Frame form={form} links={links} step="details">
      <WizardStepHeading title="Describe the cluster">
        A workload cluster in one of your environments, composed by
        cluster-manager and written as you. Nothing is created until you confirm
        on the review.
      </WizardStepHeading>
      <form
        onSubmit={event => {
          event.preventDefault();
          void onReview();
        }}
      >
        <CreateClusterFields form={form} installationLabel="Environment" />
      </form>
    </Frame>
  );
}

function ReviewStep({
  form,
  links,
}: {
  form: CreateClusterForm;
  links: CreateClusterLinks;
}) {
  const navigate = useNavigate();
  const { mode, isBusy, isDone, applied, committed, write, submit } = form;

  const onWrite = useCallback(async () => {
    const result = await submit();
    // Applied whole: the cluster's page follows it as it comes up.
    if (
      result &&
      !result.dryRun &&
      result.mode === 'apply' &&
      !result.partial
    ) {
      navigate(
        links.cluster({
          installationName: form.target!,
          namespace: result.namespace,
          name: result.cluster,
        }),
      );
    }
  }, [submit, navigate, links, form.target]);

  const onBack = useCallback(() => navigate(links.details), [navigate, links]);

  const actions = useMemo(() => {
    if (committed) {
      return (
        <ButtonLink variant="primary" href={links.clusters}>
          Back to clusters
        </ButtonLink>
      );
    }
    return (
      <Button
        variant="primary"
        onPress={onWrite}
        isDisabled={!mode || isBusy || Boolean(applied?.partial)}
      >
        {writeLabel(mode, write.isBusy)}
      </Button>
    );
  }, [committed, links.clusters, onWrite, mode, isBusy, applied, write.isBusy]);
  useProvidePageHeaderActions(actions);

  const noMode = !form.preview && !form.notConnected;
  return (
    <Frame
      form={form}
      links={links}
      step="review"
      onBack={isDone || isBusy ? undefined : onBack}
    >
      <WizardStepHeading title="Review and create">
        cluster-manager checked the cluster both ways it can be written: as a
        pull request in the repository that owns the organization, or applied on
        the environment. Choose one.
      </WizardStepHeading>
      <Flex direction="column" gap="4">
        {noMode && (
          <Alert
            status="danger"
            title="Could not create the cluster as described"
            description="cluster-manager refused both ways of writing it; the notes below say why. Go back to change the details."
          />
        )}
        <CreateClusterReview form={form} collapseManifests />
        <CreateClusterOutcome form={form} onContinue={onWrite} />
      </Flex>
    </Frame>
  );
}
