import { Text } from '@backstage/ui';
import { LoadingIndicator } from '@giantswarm/backstage-plugin-ui-react';

import type { DeployAppForm } from '../../../hooks/useDeployAppForm';

/**
 * In place of the chart's files while no version is chosen: a person may go
 * on with a version range alone where none is listed. Nothing was asked for,
 * so there is nothing to try again.
 */
export function NoVersionNote({ form }: { form: DeployAppForm }) {
  if (form.versions.isLoading) {
    return <LoadingIndicator label="Reading the chart's versions…" />;
  }
  return (
    <Text as="p" variant="body-small" color="secondary">
      No version of this chart is known yet, so its defaults and schema cannot
      be shown. The review checks the values.
    </Text>
  );
}
