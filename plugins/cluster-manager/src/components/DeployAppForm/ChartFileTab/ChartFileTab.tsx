import type { ReactNode } from 'react';
import { Alert, Button, Text } from '@backstage/ui';
import { LoadingIndicator } from '@giantswarm/backstage-plugin-ui-react';

import type { ChartFileRead } from '../../../hooks/useChartValuesFiles';

/**
 * A read-only tab of the Configuration step: one of the chart's files, a
 * progress line while it is read, what it means where the chart has none,
 * and the failure with Try again.
 */
export function ChartFileTab<T>({
  read,
  what,
  isMissing,
  missing,
  children,
}: {
  read: ChartFileRead<T>;
  /** The file in a sentence: "the chart's default values". */
  what: string;
  isMissing: (data: T) => boolean;
  /** Said where the chart ships no such file. */
  missing: string;
  children: (data: T) => ReactNode;
}) {
  if (read.isLoading) {
    return <LoadingIndicator label={`Reading ${what}…`} />;
  }
  if (!read.data) {
    return <ChartFileFailure read={read} what={what} />;
  }
  if (isMissing(read.data)) {
    return (
      <Text as="p" variant="body-medium" color="secondary">
        {missing}
      </Text>
    );
  }
  return <>{children(read.data)}</>;
}

/** One of the chart's files could not be read: a warning, since the person can go on. */
export function ChartFileFailure({
  read,
  what,
}: {
  read: Pick<ChartFileRead<unknown>, 'error' | 'retry'>;
  what: string;
}) {
  return (
    <Alert
      role="alert"
      status="warning"
      icon
      title={`Could not read ${what}`}
      description={`${read.error?.message ?? 'cluster-manager did not answer.'} You can still enter values and go on: the review checks them.`}
      customActions={
        <Button size="small" variant="secondary" onPress={read.retry}>
          Try again
        </Button>
      }
    />
  );
}
