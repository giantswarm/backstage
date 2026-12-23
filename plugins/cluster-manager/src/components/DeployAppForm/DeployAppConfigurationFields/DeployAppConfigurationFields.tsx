import { useMemo } from 'react';
import {
  Button,
  Flex,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
} from '@backstage/ui';
import {
  FieldErrorText,
  FileView,
  SimpleAccordion,
  YamlEditorFormField,
} from '@giantswarm/backstage-plugin-ui-react';

import type {
  ConfigurationTab,
  DeployAppForm,
} from '../../../hooks/useDeployAppForm';
import { useChartValuesFiles } from '../../../hooks/useChartValuesFiles';
import { completionSchema } from '../../../lib/chartSchema';
import { ChartFileTab } from '../ChartFileTab';
import { NoVersionNote } from '../NoVersionNote';
import { ValuesSchemaStatus } from '../ValuesSchemaStatus';

/** The editor keeps the last schema it was given: none is an empty one. */
const NO_SCHEMA = {};

/**
 * The Configuration step's fields: the person's values as YAML, on top of
 * the chart's defaults, with the defaults and the schema of the version
 * chosen one tab away; and, folded, the secret values. The chart's files
 * only help: a person writes values and goes on whatever becomes of them.
 */
export function DeployAppConfigurationFields({
  form,
}: {
  form: DeployAppForm;
}) {
  const files = useChartValuesFiles(
    form.target,
    form.chart,
    form.chosenVersion,
  );
  const schema = files.schema.data;
  const completions = useMemo(() => {
    try {
      return schema?.compiles
        ? (completionSchema(schema.schema, schema.refs) as object)
        : NO_SCHEMA;
    } catch {
      return NO_SCHEMA;
    }
  }, [schema]);
  const { chosenVersion } = form;
  return (
    <Flex direction="column" gap="4" ref={form.scope}>
      <Tabs
        selectedKey={form.configurationTab}
        onSelectionChange={key =>
          form.setConfigurationTab(key as ConfigurationTab)
        }
      >
        <TabList aria-label="Configuration">
          <Tab id="values">Values</Tab>
          <Tab id="defaults">Defaults</Tab>
          <Tab id="schema">Schema</Tab>
        </TabList>
        {/* Stays mounted: the editor keeps its undo history, cursor and folds. */}
        <TabPanel
          id="values"
          shouldForceMount
          style={
            form.configurationTab === 'values' ? undefined : { display: 'none' }
          }
        >
          <Flex direction="column" gap="2" pt="3">
            <ValuesField form={form} completions={completions} />
            {chosenVersion ? (
              <ValuesSchemaStatus form={form} files={files} />
            ) : (
              <NoVersionNote form={form} />
            )}
          </Flex>
        </TabPanel>
        <TabPanel id="defaults">
          <Flex direction="column" gap="2" pt="3">
            {chosenVersion ? (
              <ChartFileTab
                read={files.defaults}
                what="the chart's default values"
                isMissing={data => !data.hasValues}
                missing="This chart ships no values.yaml: it has no default values."
              >
                {data => (
                  <FileView
                    filename="values.yaml"
                    path={chosenVersion}
                    content={data.values}
                    language="yaml"
                  />
                )}
              </ChartFileTab>
            ) : (
              <NoVersionNote form={form} />
            )}
          </Flex>
        </TabPanel>
        <TabPanel id="schema">
          <Flex direction="column" gap="4" pt="3">
            {chosenVersion ? (
              <ChartFileTab
                read={files.schema}
                what="the chart's schema"
                isMissing={data => !data.hasSchema}
                missing="This chart ships no values.schema.json: nothing says which values it takes."
              >
                {data => (
                  <>
                    <FileView
                      filename="values.schema.json"
                      path={chosenVersion}
                      content={JSON.stringify(data.schema, null, 2)}
                      language="json"
                    />
                    {Object.entries(data.refs ?? {}).map(([file, content]) => (
                      <FileView
                        key={file}
                        filename={file}
                        path={chosenVersion}
                        content={JSON.stringify(content, null, 2)}
                        language="json"
                      />
                    ))}
                  </>
                )}
              </ChartFileTab>
            ) : (
              <NoVersionNote form={form} />
            )}
          </Flex>
        </TabPanel>
      </Tabs>
      <SecretValues form={form} completions={completions} />
    </Flex>
  );
}

type FieldProps = { form: DeployAppForm; completions: object };

function ValuesField({ form, completions }: FieldProps) {
  const error = form.validation.errorFor('values', form.errors.values);
  return (
    <>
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
          describedBy={error ? 'deploy-values-error' : undefined}
          onChange={form.setValuesText}
          schema={completions}
          schemaMode="complete"
          error={Boolean(error)}
          height={320}
          maxHeight="60vh"
        />
      </div>
      {error ? (
        <FieldErrorText id="deploy-values-error">{error}</FieldErrorText>
      ) : (
        <Text variant="body-small" color="secondary">
          For example <code>replicaCount: 2</code>. Empty: the chart&apos;s
          defaults.
        </Text>
      )}
    </>
  );
}

/**
 * The secret values, folded until the person opens them. Once a review was
 * built with them the page shows them no more: they can only be cleared.
 */
function SecretValues({ form, completions }: FieldProps) {
  const error = form.validation.errorFor(
    'secretValues',
    form.errors.secretValues,
  );
  return (
    <SimpleAccordion
      // Open is read on mount: a new key opens it for a field that blocks Review.
      key={form.opened.secretValues}
      title="Secret values (optional)"
      headingLevel={3}
      outlined
      lazy
      defaultExpanded={Boolean(form.secretValuesText)}
    >
      <Flex direction="column" gap="2">
        <Text as="p" variant="body-medium" color="secondary">
          Values that must not be readable, such as passwords. cluster-manager
          keeps them in a Secret next to the deployment, encrypted in a pull
          request. A value set under Values as well is taken from there.
        </Text>
        {form.secretValuesSealed ? (
          <Flex align="center" gap="3">
            <Text variant="body-medium">
              Secret values are set. They are not shown again.
            </Text>
            <Button
              size="small"
              variant="secondary"
              onPress={() => form.setSecretValuesText('')}
            >
              Clear secret values
            </Button>
          </Flex>
        ) : (
          <div
            {...form.validation.blurProps(
              'secretValues',
              form.errors.secretValues,
              form.secretValuesText,
            )}
            data-invalid={error ? true : undefined}
          >
            <YamlEditorFormField
              label="Secret values"
              value={form.secretValuesText}
              describedBy={error ? 'deploy-secret-values-error' : undefined}
              onChange={form.setSecretValuesText}
              schema={completions}
              schemaMode="complete"
              error={Boolean(error)}
              height={160}
              maxHeight="40vh"
            />
          </div>
        )}
        {error && (
          <FieldErrorText id="deploy-secret-values-error">
            {error}
          </FieldErrorText>
        )}
      </Flex>
    </SimpleAccordion>
  );
}
