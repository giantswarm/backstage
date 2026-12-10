import { Flex, Radio, RadioGroup, Text } from '@backstage/ui';
import { SimpleAccordion } from '@giantswarm/backstage-plugin-ui-react';

import type { WriteMode } from '../../../lib/clusterManager';
import { modeBlocker, type ModeVerdicts } from '../../../lib/clusterWrites';
import { ManifestDocument } from '../../ManifestDocument';
import { ManifestList } from '../../ManifestList';
import type { CreateClusterForm } from '../../../hooks/useCreateClusterForm';
import { ObjectActionList } from '../../ObjectActionList';

/**
 * The create-cluster review: the cluster the dry run composed and the
 * objects it would create, one per row, the two modes (each disabled with
 * cluster-manager's reason where its dry run refused) and their notes, the
 * pull request's files, and the rendered manifests: each in the open, or as
 * one YAML folded under "Technical details" (`collapseManifests`).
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
          <Text variant="body-medium" data-testid="cluster-summary">
            Create cluster <strong>{preview.cluster}</strong> in organization{' '}
            <strong>{form.reviewed?.organization ?? preview.namespace}</strong>{' '}
            with release{' '}
            <strong>{preview.release ?? form.chosenRelease ?? '?'}</strong>
            {preview.kubernetesVersion
              ? ` (Kubernetes ${preview.kubernetesVersion})`
              : ''}
            .
          </Text>
          <ObjectActionList objects={preview.objects} />
        </>
      )}
      <RadioGroup
        label="How to create the cluster?"
        value={form.mode ?? null}
        onChange={value => form.setMode(value as WriteMode)}
        isDisabled={form.isBusy || form.isDone}
      >
        <Radio value="commit" isDisabled={verdicts.commit.state !== 'ready'}>
          Commit — a pull request in the repository that owns the organization
        </Radio>
        <Radio value="apply" isDisabled={verdicts.apply.state !== 'ready'}>
          Deploy — apply the objects on the installation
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
          <SimpleAccordion
            title="Technical details"
            headingLevel={4}
            outlined
            lazy
          >
            <Flex direction="column" gap="2">
              <Text variant="body-medium">
                The manifest that will be applied.
              </Text>
              <ManifestDocument
                manifests={manifests}
                filename={`${preview?.cluster ?? 'cluster'}.yaml`}
              />
            </Flex>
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
