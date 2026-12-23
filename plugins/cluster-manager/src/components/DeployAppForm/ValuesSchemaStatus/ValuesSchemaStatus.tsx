import { useEffect, useMemo, useState } from 'react';
import { Alert, Flex, Text } from '@backstage/ui';
import { LoadingIndicator } from '@giantswarm/backstage-plugin-ui-react';

import type { DeployAppForm } from '../../../hooks/useDeployAppForm';
import type { useChartValuesFiles } from '../../../hooks/useChartValuesFiles';
import { loadHelmYaml } from '../../../lib/helmYaml';
import { useCompiledValuesCheck } from '../../../hooks/useCompiledValuesCheck';
import type { SchemaProblem } from '../../../lib/valuesSchema';
import { ChartFileFailure } from '../ChartFileTab';

/** How long the person pauses before the values are checked. */
const CHECK_DEBOUNCE_MS = 400;

/** The problems listed at once; the rest are counted. */
const PROBLEMS_SHOWN = 10;

/**
 * What the chart's schema says of the values as the person types: the values
 * and the secret values, merged over the chart's defaults as Helm merges
 * them. It informs and never blocks the step: the review's dry run checks
 * them again and decides. Also says why nothing is checked here.
 */
export function ValuesSchemaStatus({
  form,
  files: { defaults, schema },
}: {
  form: DeployAppForm;
  files: ReturnType<typeof useChartValuesFiles>;
}) {
  const answer = schema.data;
  const { check, isLoading: isCompiling } = useCompiledValuesCheck(answer);
  const defaultValues = useMemo(
    () => parsedDefaults(defaults.data?.values),
    [defaults.data],
  );
  const { valuesText, secretValuesText, checkedValues, checkedSecretValues } =
    form;
  // Parsed anew on each render: the texts say when they changed.
  const layers = useMemo(
    () =>
      checkedValues.problem || checkedSecretValues.problem
        ? undefined
        : {
            values: checkedValues.parsed,
            secretValues: checkedSecretValues.parsed,
          },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [valuesText, secretValuesText],
  );
  const settled = useDebounced(layers, CHECK_DEBOUNCE_MS);
  const problems = useMemo(
    () =>
      check && defaultValues && settled
        ? check.problemsOf({ defaults: defaultValues, ...settled })
        : undefined,
    [check, defaultValues, settled],
  );

  if (
    schema.isLoading ||
    isCompiling ||
    (answer?.compiles && defaults.isLoading)
  ) {
    return <LoadingIndicator label="Reading the chart's schema…" />;
  }
  if (!answer) {
    return <ChartFileFailure read={schema} what="the chart's schema" />;
  }
  if (!answer.hasSchema) {
    return (
      <Note>
        This chart ships no values schema: the values are checked as YAML only.
      </Note>
    );
  }
  if (!answer.compiles) {
    return (
      <Alert
        status="warning"
        icon
        title={`The schema of ${answer.version} cannot be used`}
        description={`The values are not checked here. ${answer.note ?? 'cluster-manager could not compile it.'}`}
      />
    );
  }
  if (!defaults.data) {
    return (
      <ChartFileFailure read={defaults} what="the chart's default values" />
    );
  }
  // The values are no YAML: their field says so.
  if (check && defaultValues && (!layers || !settled)) {
    return null;
  }
  if (!check || !problems) {
    return (
      <Note>
        The portal cannot check the values against this chart&apos;s schema: the
        review does.
      </Note>
    );
  }
  return (
    <Flex direction="column" gap="1" role="status">
      {problems.length === 0 ? (
        <Note>
          {check.isPartial
            ? `No mismatch with the schema of ${answer.version} found. Some of its rules are only checked by the review.`
            : `Valid against the schema of ${answer.version}.`}
        </Note>
      ) : (
        <Problems problems={problems} version={answer.version} />
      )}
      {followsVersions(form) && (
        <Note>
          The deployment follows newer versions: the review checks the values
          against the schema of the one installed first.
        </Note>
      )}
    </Flex>
  );
}

function Problems({
  problems,
  version,
}: {
  problems: SchemaProblem[];
  version: string;
}) {
  const more = problems.length - PROBLEMS_SHOWN;
  return (
    <Alert
      status="warning"
      icon
      title={`The values do not match the schema of ${version}`}
      description={
        <>
          <ul
            style={{
              margin: 0,
              paddingInlineStart: 'var(--bui-space-4)',
              overflowWrap: 'anywhere',
            }}
          >
            {problems.slice(0, PROBLEMS_SHOWN).map(({ path, message }) => (
              <li key={`${path} ${message}`}>
                <code>{path}</code>: {message}
              </li>
            ))}
          </ul>
          {more > 0 && `And ${more} more.`}
        </>
      }
    />
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <Text as="p" variant="body-small" color="secondary">
      {children}
    </Text>
  );
}

/** Whether Flux may install another version than the one chosen. */
function followsVersions(form: DeployAppForm): boolean {
  return form.upgradePolicy !== 'none' || Boolean(form.range.trim());
}

/** The chart's defaults as Helm reads them; `undefined` where they are no mapping. */
function parsedDefaults(
  text: string | undefined,
): Record<string, unknown> | undefined {
  if (text === undefined) {
    return undefined;
  }
  // js-yaml refuses a document without content: comments alone are none.
  if (!text.split('\n').some(line => /^\s*[^\s#]/.test(line))) {
    return {};
  }
  try {
    const parsed = loadHelmYaml(text) ?? {};
    return typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/** `value` once it stopped changing for `delay`; at once on the first render. */
function useDebounced<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
