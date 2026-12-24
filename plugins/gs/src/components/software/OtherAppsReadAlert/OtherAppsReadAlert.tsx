import { CopyableErrorAlert } from '@giantswarm/backstage-plugin-ui-react';

/**
 * The installation's Apps or HelmReleases could not be listed (a 403 for
 * one who may read a release but not list them), so what is told apart by
 * them may be incomplete: `consequence` says what, on the page it shows on.
 */
export function OtherAppsReadAlert({
  installationName,
  errors,
  consequence,
}: {
  installationName: string;
  errors: readonly Error[];
  consequence: string;
}) {
  if (errors.length === 0) return null;
  return (
    <CopyableErrorAlert
      title={`Could not read the other apps of ${installationName}`}
      message={[consequence, ...errors.map(error => error.message)].join('\n')}
    />
  );
}
