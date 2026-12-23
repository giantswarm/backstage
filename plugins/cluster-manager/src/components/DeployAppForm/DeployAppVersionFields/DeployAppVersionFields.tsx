import {
  Alert,
  Button,
  Flex,
  Radio,
  RadioGroup,
  Select,
  Switch,
  Text,
  TextField,
} from '@backstage/ui';
import {
  LoadingIndicator,
  SimpleAccordion,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  OFFERED_POLICIES,
  type DeployAppForm,
} from '../../../hooks/useDeployAppForm';
import {
  isPrerelease,
  UPGRADE_POLICY_LABELS,
  type VersionSettings,
} from '../../../lib/appDeployments';

/**
 * The Version step's fields: the chart (a picker only where the entity names
 * several), the version (stable ones unless pre-releases are included, the
 * newest stable one preselected), how the deployment follows newer versions,
 * and under Advanced a version range of the person's own and a tag filter.
 */
export function DeployAppVersionFields({ form }: { form: DeployAppForm }) {
  const { charts, chart, errors, validation } = form;
  const hasRange = Boolean(form.range.trim());
  return (
    <Flex direction="column" gap="5" ref={form.scope}>
      {charts.length > 1 ? (
        <Select
          label="Chart"
          isRequired
          options={chartOptions(form)}
          selectedKey={chart?.url ?? null}
          onSelectionChange={key => key && form.setChartUrl(String(key))}
        />
      ) : (
        <Flex direction="column" gap="1">
          <Text variant="body-medium" weight="bold">
            Chart
          </Text>
          <Text variant="body-medium" data-testid="deploy-chart">
            {chart?.ref}
          </Text>
        </Flex>
      )}
      <Flex direction="column" gap="3">
        <VersionPicker form={form} />
        <Switch
          label="Include pre-releases (release candidates, dev builds)"
          isSelected={form.includePrereleases}
          onChange={form.setIncludePrereleases}
        />
      </Flex>
      <RadioGroup
        label="Automatic upgrades"
        value={form.upgradePolicy}
        isDisabled={hasRange}
        onChange={value =>
          form.setUpgradePolicy(value as VersionSettings['upgradePolicy'])
        }
        description={upgradesDescription(form, hasRange)}
      >
        {OFFERED_POLICIES.map(policy => (
          <Radio key={policy} value={policy}>
            {UPGRADE_POLICY_LABELS[policy]}
          </Radio>
        ))}
      </RadioGroup>
      <SimpleAccordion
        // Open is read on mount: a new key opens it for a field that blocks Next.
        key={form.opened.advanced}
        title="Advanced: version range, tag filter"
        headingLevel={3}
        outlined
        defaultExpanded={hasRange || Boolean(form.semverFilter)}
      >
        <Flex direction="column" gap="4">
          <TextField
            label="Version range"
            description="A semver range Flux picks the newest version from, such as >=1.2.0 <2.0.0. It replaces the version and the automatic upgrades above."
            value={form.range}
            onChange={form.setRange}
          />
          <TextField
            label="Tag filter"
            description="A regular expression (Go's RE2) the tags must match for an automatic upgrade, such as ^1\.4\. Only with automatic upgrades or a version range."
            value={form.semverFilter}
            onChange={form.setSemverFilter}
            {...validation.textFieldProps('semverFilter', errors.semverFilter)}
          />
        </Flex>
      </SimpleAccordion>
    </Flex>
  );
}

/**
 * The charts to pick from: one no environment deploys is off, with the
 * reason. Whether one is deployed is unknown while the environments are
 * asked, while the person is not signed in to one of them, and where one
 * could not be read: it stays on.
 */
function chartOptions(form: DeployAppForm) {
  const { offers } = form;
  const settled = !offers.isLoading && offers.needsSignIn.length === 0;
  return offers.charts.map(offer => {
    const option = { id: offer.chart.url, label: offer.chart.ref };
    if (!settled || offer.installations.length > 0) {
      return option;
    }
    // One line under the option: the full reason is the step's or the empty
    // state's.
    return offer.failures.length > 0
      ? { ...option, description: 'Not every environment could be read' }
      : {
          ...option,
          disabled: true,
          description: `No environment allows ${offer.chart.registry}`,
        };
  });
}

/**
 * The version picker: while the versions are read, or the environment to
 * read them from is still looked for, a progress line in its place; where
 * the read failed, the error with Try again. With no environment to read
 * them from, what is missing.
 */
function VersionPicker({ form }: { form: DeployAppForm }) {
  const { versions, versionList } = form;
  const hasRange = Boolean(form.range.trim());
  const isOffered = form.offer.installations.length > 0;
  if (versions.isLoading || (!isOffered && form.offers.isLoading)) {
    return <LoadingIndicator label="Reading the chart's versions…" />;
  }
  if (!isOffered) {
    return (
      <div>
        <Text as="p" variant="body-medium" color="secondary">
          {form.offers.needsSignIn.length > 0
            ? 'The versions are listed once you are signed in to cluster-manager above.'
            : 'The versions are listed once an environment that deploys this chart can be read.'}
        </Text>
        {form.versionError.message}
      </div>
    );
  }
  if (versions.error) {
    return (
      <Alert
        role="alert"
        status="danger"
        icon
        title="Could not read the chart's versions"
        description={versions.error.message}
        customActions={
          <Button size="small" variant="secondary" onPress={versions.retry}>
            Try again
          </Button>
        }
      />
    );
  }
  return (
    <div>
      <Select
        label="Version"
        isRequired
        isDisabled={hasRange || versionList.length === 0}
        description={
          hasRange
            ? 'The version range under Advanced chooses the version.'
            : undefined
        }
        placeholder={
          versionList.length === 0 ? 'The chart has no version' : undefined
        }
        options={versionList.map(v => ({
          id: v,
          label: versionLabel(v, versions.versions?.latestStable),
        }))}
        selectedKey={form.chosenVersion || null}
        onSelectionChange={key => key && form.setVersion(String(key))}
        {...form.versionError.selectProps}
      />
      {form.versionError.message}
    </div>
  );
}

/** A version as the picker lists it: the newest stable one and pre-releases marked. */
function versionLabel(version: string, latestStable: string | undefined) {
  if (version === latestStable) {
    return `${version} (latest stable)`;
  }
  return isPrerelease(version) ? `${version} (pre-release)` : version;
}

/** What the upgrade policy chosen means, in the radio group's description. */
function upgradesDescription(form: DeployAppForm, hasRange: boolean): string {
  if (hasRange) {
    return 'The version range under Advanced decides the upgrades.';
  }
  if (form.upgradePolicy === 'none') {
    return 'The deployment stays on the version chosen.';
  }
  const from = form.chosenVersion || 'the version chosen';
  const prereleases = form.includePrereleases ? ', pre-releases included' : '';
  return `Flux installs newer versions within the range as they are published, starting from ${from}${prereleases}.`;
}
