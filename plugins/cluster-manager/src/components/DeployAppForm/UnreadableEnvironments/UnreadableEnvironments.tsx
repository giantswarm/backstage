import { Alert, Button, Flex, Text } from '@backstage/ui';

import type { DeployAppForm } from '../../../hooks/useDeployAppForm';

/**
 * The environments that could not be read, each with its reason, and Try
 * again: whether they deploy the chart is unknown, so they are missing from
 * the environments to choose from. Nothing where every one answered.
 */
export function UnreadableEnvironments({ form }: { form: DeployAppForm }) {
  const { failures } = form.offer;
  if (failures.length === 0) {
    return null;
  }
  const isOne = failures.length === 1;
  return (
    <Alert
      status="warning"
      icon
      data-testid="unreadable-environments"
      title={
        isOne
          ? `${failures[0].installation} could not be read`
          : `${failures.length} environments could not be read`
      }
      description={
        <Flex direction="column" gap="1">
          <Text variant="body-small">
            {isOne
              ? 'Whether it deploys this chart is unknown, so it is not offered.'
              : 'Whether they deploy this chart is unknown, so they are not offered.'}
          </Text>
          {failures.map(({ installation, message }) => (
            <Text key={installation} variant="body-small">
              {isOne ? message : `${installation}: ${message}`}
            </Text>
          ))}
        </Flex>
      }
      customActions={
        <Button size="small" variant="secondary" onPress={form.offers.retry}>
          Try again
        </Button>
      }
    />
  );
}
