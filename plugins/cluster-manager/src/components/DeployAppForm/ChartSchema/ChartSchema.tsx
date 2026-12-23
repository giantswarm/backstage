import { useMemo, useState } from 'react';
import { Flex } from '@backstage/ui';
import { SchemaViewer } from '@giantswarm/backstage-plugin-ui-react';

import type { useChartValuesFiles } from '../../../hooks/useChartValuesFiles';
import type { DeployAppForm } from '../../../hooks/useDeployAppForm';
import { shownDefaults } from '../../../lib/chartDefaults';
import { ChartFileTab } from '../ChartFileTab';
import { NoVersionNote } from '../NoVersionNote';

/**
 * The Schema tab of the Configuration step: which values the chosen version
 * takes, each with its default from the chart's `values.yaml`. Once opened,
 * the viewer stays while another tab shows; another chart or version starts
 * a new one.
 */
export function ChartSchema({
  form,
  files: { defaults, schema },
  isShown,
}: {
  form: DeployAppForm;
  files: ReturnType<typeof useChartValuesFiles>;
  isShown: boolean;
}) {
  const [wasShown, setWasShown] = useState(isShown);
  if (isShown && !wasShown) {
    setWasShown(true);
  }
  const values = defaults.data?.values;
  // Never `undefined`: a chart's schema only documents its defaults, so where
  // `values.yaml` has none, or cannot be read, they are the schema's alone.
  const defaultValues = useMemo(
    () => (wasShown ? shownDefaults(values) : {}),
    [values, wasShown],
  );
  const { chosenVersion } = form;
  // Hidden, only what there is to keep: the Values tab says how the read goes.
  if (!isShown && !(wasShown && schema.data)) {
    return null;
  }
  return (
    <Flex direction="column" gap="4" pt="3">
      {chosenVersion ? (
        <ChartFileTab
          read={schema}
          what="the chart's schema"
          isMissing={data => !data.hasSchema}
          missing="This chart ships no values.schema.json: nothing says which values it takes."
        >
          {data => (
            <SchemaViewer
              key={`${form.chart?.url} ${chosenVersion}`}
              schema={data.schema}
              refs={data.refs}
              filename="values.schema.json"
              path={chosenVersion}
              defaultValues={defaultValues}
            />
          )}
        </ChartFileTab>
      ) : (
        <NoVersionNote form={form} />
      )}
    </Flex>
  );
}
