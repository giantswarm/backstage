import { Flex, Radio, RadioGroup, Text } from '@backstage/ui';
import { SimpleAccordion } from '@giantswarm/backstage-plugin-ui-react';

import type { WriteMode } from '../../../lib/clusterManager';
import { modeBlocker, type ModeVerdicts } from '../../../lib/clusterWrites';
import { ManifestList } from '../../ManifestList';
import type { CreateClusterForm } from '../../../hooks/useCreateClusterForm';

/**
 * The create-cluster review: the cluster the dry run composed, the two modes
 * (each disabled with cluster-manager's reason where its dry run refused) and
 * their notes, the pull request's files, and the rendered manifests — in the
 * open, or folded under "Technical details" (`collapseManifests`).
 */
export function CreateClusterReview({
  form,
  collapseManifests = false,
}: {
  form: CreateClusterForm;
  collapseManifests?: boolean;
}) {
  const { verdicts, preview, commitPreview } = form;
  if (!verdicts) {
    return null;
  }
  const manifests = preview?.manifests ?? [];
  return (
    <Flex direction="column" gap="3" data-testid="cluster-review">
      {preview && (
        <>
          <Text variant="body-medium">
            {preview.cluster} in {preview.namespace}: release{' '}
            {preview.release ?? form.chosenRelease ?? '?'}
            {preview.kubernetesVersion
              ? `, Kubernetes ${preview.kubernetesVersion}`
              : ''}
            .
          </Text>
          <Text variant="body-small" color="secondary">
            {preview.objects
              .map(
                object =>
                  `${object.kind} ${object.namespace}/${object.name}: ${object.action}`,
              )
              .join(' · ')}
          </Text>
        </>
      )}
      <RadioGroup
        label="How"
        value={form.mode ?? null}
        onChange={value => form.setMode(value as WriteMode)}
        isDisabled={form.isBusy || form.isDone}
      >
        <Radio value="commit" isDisabled={verdicts.commit.state !== 'ready'}>
          Commit — a pull request as you in the repository that owns the
          organization
        </Radio>
        <Radio value="apply" isDisabled={verdicts.apply.state !== 'ready'}>
          Deploy — apply the objects on the installation as you
        </Radio>
      </RadioGroup>
      <ModeNotes verdicts={verdicts} />
      {commitPreview && (
        <Text variant="body-small" color="secondary">
          The pull request adds{' '}
          {commitPreview.files.map(file => file.path).join(', ')} to{' '}
          {commitPreview.repository} on {commitPreview.base}.
        </Text>
      )}
      {manifests.length > 0 &&
        (collapseManifests ? (
          <SimpleAccordion title="Technical details" headingLevel={4} lazy>
            <ManifestList manifests={manifests} />
          </SimpleAccordion>
        ) : (
          <ManifestList manifests={manifests} />
        ))}
    </Flex>
  );
}

/** What each mode's dry run said where it is not the plain choice. */
function ModeNotes({ verdicts }: { verdicts: ModeVerdicts }) {
  const commitBlocked = modeBlocker(verdicts.commit);
  const applyBlocked = modeBlocker(verdicts.apply);
  return (
    <Flex direction="column" gap="1" data-testid="mode-notes">
      {commitBlocked && (
        <Text variant="body-small" color="secondary">
          Commit is not possible: {commitBlocked}
        </Text>
      )}
      {!commitBlocked && !applyBlocked && (
        <Text variant="body-small" color="secondary">
          Git owns this organization: Deploy creates a cluster the repository
          does not know about.
        </Text>
      )}
      {applyBlocked && (
        <Text variant="body-small" color="secondary">
          Deploy is not possible: {applyBlocked}
        </Text>
      )}
    </Flex>
  );
}
