import { Flex, Text } from '@backstage/ui';
import {
  FieldErrorText,
  YamlEditorFormField,
} from '@giantswarm/backstage-plugin-ui-react';

import type { DeployAppForm } from '../../../hooks/useDeployAppForm';

/**
 * The Configuration step's field: the chart's values as YAML, on top of its
 * defaults. Checked as YAML here; cluster-manager checks them against the
 * chart's schema, where it ships one, in the review's dry runs.
 */
export function DeployAppConfigurationFields({
  form,
}: {
  form: DeployAppForm;
}) {
  const error = form.validation.errorFor('values', form.errors.values);
  return (
    <Flex direction="column" gap="2" ref={form.scope}>
      <div
        {...form.validation.blurProps(
          'values',
          form.errors.values,
          form.valuesText,
        )}
        data-invalid={error ? true : undefined}
      >
        <YamlEditorFormField
          label="Values"
          value={form.valuesText}
          onChange={form.setValuesText}
          error={Boolean(error)}
          height={320}
          maxHeight="60vh"
        />
      </div>
      {error ? (
        <FieldErrorText id="deploy-values-error">
          {`The values are no valid YAML: ${error}`}
        </FieldErrorText>
      ) : (
        <Text variant="body-small" color="secondary">
          For example <code>replicaCount: 2</code>. Empty: the chart&apos;s
          defaults.
        </Text>
      )}
    </Flex>
  );
}
