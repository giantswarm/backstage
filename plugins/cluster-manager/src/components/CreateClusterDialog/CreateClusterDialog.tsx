import type { FormEvent } from 'react';
import {
  Button,
  DialogBody,
  DialogFooter,
  DialogHeader,
  Flex,
  Text,
} from '@backstage/ui';
import {
  BusyDialog,
  DIALOG_FORM_STYLE,
} from '@giantswarm/backstage-plugin-ui-react';

import type { WriteMode } from '../../lib/clusterManager';
import {
  CreateClusterFields,
  CreateClusterOutcome,
  CreateClusterReview,
  useCreateClusterForm,
} from '../CreateClusterForm';

export {
  clusterNameProblem,
  defaultRelease,
  parseValues,
} from '../CreateClusterForm';

export type CreateClusterDialogProps = {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** The installations whose cluster-manager offers `create_cluster`. */
  installations: string[];
};

/**
 * Create cluster — cluster-manager's `create_cluster` through muster as the
 * signed-in person. The form offers what the installation's cluster-manager
 * names (`list_releases`: the provider lines, the releases a cluster may run,
 * the newest preselected) and checks each field when the person leaves it,
 * and every field on Review (the `forms` skill); the review shows
 * both modes' dry runs — the manifests, the values checked against the release
 * chart's schema, the pull request's files — and offers **Commit** (the pull
 * request as the person, preselected where git owns the organization) and
 * **Deploy** (the objects applied as the person), each disabled with
 * cluster-manager's reason where its dry run refused. The Platform section's
 * page (`CreateClusterPage`) is the same form and review.
 */
export function CreateClusterDialog({
  isOpen,
  onOpenChange,
  installations,
}: CreateClusterDialogProps) {
  const form = useCreateClusterForm({ installations, isActive: isOpen });

  const onReview = async (event: FormEvent) => {
    event.preventDefault();
    await form.review();
  };
  const onWrite = async () => {
    await form.submit();
  };

  const { isReviewing, isDone, isBusy, judging, write, mode, applied } = form;

  return (
    <BusyDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isBusy={write.isWriting}
      width="min(90vw, 860px)"
    >
      {close => (
        <>
          <form onSubmit={onReview} style={DIALOG_FORM_STYLE}>
            <DialogHeader>Create cluster</DialogHeader>
            <DialogBody>
              <Flex direction="column" gap="4">
                <Text variant="body-small" color="secondary">
                  A workload cluster on the installation, composed by
                  cluster-manager and written as you: applied on the
                  installation, or as a pull request in the repository that owns
                  the organization.
                </Text>
                {!isReviewing && <CreateClusterFields form={form} />}
                <CreateClusterReview form={form} />
                <CreateClusterOutcome form={form} onContinue={onWrite} />
              </Flex>
            </DialogBody>
            <DialogFooter>
              <Flex gap="2" justify="end">
                <Button
                  variant="secondary"
                  onPress={close}
                  isDisabled={write.isWriting}
                >
                  {isDone ? 'Close' : 'Cancel'}
                </Button>
                {!isReviewing && (
                  <Button type="submit" variant="primary" isDisabled={judging}>
                    {judging ? 'Checking…' : 'Review'}
                  </Button>
                )}
                {isReviewing && !isDone && (
                  <>
                    <Button
                      variant="secondary"
                      onPress={form.backToForm}
                      isDisabled={isBusy}
                    >
                      Back
                    </Button>
                    <Button
                      variant="primary"
                      onPress={onWrite}
                      isDisabled={!mode || isBusy || Boolean(applied?.partial)}
                    >
                      {writeLabel(mode, write.isBusy)}
                    </Button>
                  </>
                )}
              </Flex>
            </DialogFooter>
          </form>
        </>
      )}
    </BusyDialog>
  );
}

export function writeLabel(mode: WriteMode | undefined, busy: boolean): string {
  if (mode === 'commit') {
    return busy ? 'Committing…' : 'Commit';
  }
  return busy ? 'Deploying…' : 'Deploy';
}
