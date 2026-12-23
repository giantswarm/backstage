import { Flex, Radio, RadioGroup, Text } from '@backstage/ui';
import { SimpleAccordion } from '@giantswarm/backstage-plugin-ui-react';

import type { WriteMode } from '../../../lib/clusterManager';
import { modeBlocker, type ModeVerdicts } from '../../../lib/clusterWrites';
import { describeVersion } from '../../../lib/appDeployments';
import type { DeployAppForm } from '../../../hooks/useDeployAppForm';
import { ManifestDocument } from '../../ManifestDocument';
import { ObjectActionList } from '../../ObjectActionList';

/**
 * The Deploy flow's review: what the dry run composed (the app, the version
 * Flux installs, the cluster, the namespace) and the objects it would write,
 * one per row, the two modes (each disabled with cluster-manager's reason
 * where its dry run refused) and their notes, the pull request's files, and
 * the rendered manifests folded under Technical details. The notes and the
 * manifests are those of the mode chosen. After a Deploy that stopped partway
 * the mode is fixed: Continue finishes that Deploy.
 */
export function DeployAppReview({ form }: { form: DeployAppForm }) {
  const { verdicts, preview, commitPreview, reviewed } = form;
  if (!verdicts) {
    return null;
  }
  const app = preview?.app;
  const manifests = preview?.manifests ?? [];
  return (
    <Flex direction="column" gap="3" data-testid="app-review">
      {preview && (
        <>
          <Text variant="body-medium" data-testid="app-summary">
            Deploy <strong>{app?.release ?? reviewed?.name}</strong>
            {app ? (
              <>
                {' '}
                at <strong>{describeVersion(app)}</strong>
              </>
            ) : null}{' '}
            to cluster <strong>{reviewed?.cluster ?? preview.cluster}</strong>{' '}
            on <strong>{form.target}</strong>, namespace{' '}
            <strong>{app?.targetNamespace ?? reviewed?.targetNamespace}</strong>
            .
          </Text>
          {app && <AppNotes app={app} />}
          <ObjectActionList objects={form.objects} />
        </>
      )}
      <RadioGroup
        label="How to deploy the app?"
        value={form.mode ?? null}
        onChange={value => form.setMode(value as WriteMode)}
        isDisabled={form.isBusy || form.isDone || form.isPartial}
      >
        <Radio value="commit" isDisabled={verdicts.commit.state !== 'ready'}>
          Commit — a pull request in the repository that owns the cluster
        </Radio>
        <Radio value="apply" isDisabled={verdicts.apply.state !== 'ready'}>
          Deploy — apply the objects on the environment
        </Radio>
      </RadioGroup>
      <ModeNotes verdicts={verdicts} />
      {commitPreview && (
        <Text variant="body-small" color="secondary">
          The pull request adds{' '}
          {commitPreview.files
            .map(file => fileName(file.path, commitPreview.directory))
            .join(', ')}{' '}
          in {commitPreview.directory} of {commitPreview.repository} on{' '}
          {commitPreview.base}.
        </Text>
      )}
      {manifests.length > 0 && (
        <SimpleAccordion
          title="Technical details"
          headingLevel={4}
          outlined
          lazy
        >
          <Flex direction="column" gap="2">
            <Text variant="body-medium">
              {form.mode === 'commit'
                ? 'The manifests the pull request adds.'
                : 'The manifests that will be applied.'}{' '}
              Secrets show no values.
            </Text>
            <ManifestDocument
              manifests={manifests}
              filename={`${app?.release ?? reviewed?.name ?? 'app'}.yaml`}
            />
          </Flex>
        </SimpleAccordion>
      )}
    </Flex>
  );
}

/** What cluster-manager says about the deployment that the person should know. */
function AppNotes({
  app,
}: {
  app: NonNullable<NonNullable<DeployAppForm['preview']>['app']>;
}) {
  const notes = [
    !app.schemaChecked &&
      'The chart ships no values schema: cluster-manager checked the values as YAML only.',
    app.valuesSecret === 'written' &&
      'The secret values go into a Secret next to the deployment.',
    app.valuesSecret === 'pull-request' &&
      'The pull request carries the secret values as a Secret, encrypted for the repository: they cannot be read there, and Flux writes the Secret on the environment once it is merged.',
    app.pullSecret === 'written' &&
      'The registry credentials go into a Secret next to the deployment.',
    app.pullSecret === 'pull-request' &&
      'The pull request carries the registry credentials as a Secret, encrypted for the repository: they cannot be read there, and Flux writes the Secret on the environment once it is merged.',
  ].filter((note): note is string => Boolean(note));
  if (notes.length === 0) {
    return null;
  }
  return (
    <Flex direction="column" gap="1" data-testid="app-notes">
      {notes.map(note => (
        <Text key={note} variant="body-small" color="secondary">
          {note}
        </Text>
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
          Git owns this cluster: Deploy applies an app the repository does not
          know about.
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

/** A file's path below the pull request's directory, or as it is elsewhere. */
function fileName(path: string, directory: string | undefined): string {
  return directory && path.startsWith(`${directory}/`)
    ? path.slice(directory.length + 1)
    : path;
}
