import {
  Alert,
  Button,
  Flex,
  Select,
  TextAreaField,
  TextField,
} from '@backstage/ui';
import {
  ExternalLink,
  LoadingIndicator,
} from '@giantswarm/backstage-plugin-ui-react';

import type { ClusterRelease } from '../../../lib/clusterManager';
import { providerLabel, releaseNotesUrl } from '../../../lib/providerLabels';
import {
  CHART_DEFAULT,
  type CreateClusterForm,
} from '../../../hooks/useCreateClusterForm';

const CHART_DEFAULT_KEY = 'chart-default';

/**
 * The create-cluster form's fields: what the installation's cluster-manager
 * offers (`list_releases`), the organization, the name, the cloud identity,
 * a description and further values as YAML. The installation picker shows
 * only where there is more than one, under `installationLabel`, unless the
 * form asks the person to choose one (`chooseInstallation`): then always,
 * with nothing preselected. The release picker lists only the releases
 * `create_cluster` creates.
 */
export function CreateClusterFields({
  form,
  installationLabel = 'Installation',
}: {
  form: CreateClusterForm;
  /** The picker's label: the Platform section says Environment. */
  installationLabel?: string;
}) {
  const {
    installations,
    target,
    organizations,
    organizationNames,
    identityNames,
    awsIdentity,
    errors,
    validation,
    installationError,
    organizationError,
    chooseInstallation,
  } = form;
  return (
    <Flex direction="column" gap="5" ref={form.scope}>
      {(chooseInstallation || installations.length > 1) && (
        <div>
          <Select
            label={installationLabel}
            isRequired
            placeholder={`Choose an ${installationLabel.toLowerCase()}`}
            options={installations.map(id => ({ id, label: id }))}
            selectedKey={target ?? null}
            onSelectionChange={key => {
              if (key) {
                form.setInstallation(String(key));
              }
            }}
            {...installationError.selectProps}
          />
          {installationError.message}
        </div>
      )}
      <ReleaseFields form={form} />
      <div>
        <Select
          label="Organization"
          isRequired
          description="The cluster lives in the organization's namespace, org-<organization>."
          placeholder={organizationPlaceholder(
            target,
            organizations.isLoading,
            organizationNames.length,
          )}
          options={organizationNames.map(id => ({ id, label: id }))}
          selectedKey={form.organization ?? null}
          onSelectionChange={key =>
            form.setOrganization(key ? String(key) : undefined)
          }
          {...organizationError.selectProps}
        />
        {organizationError.message}
      </div>
      <TextField
        label="Name"
        isRequired
        description="Use lowercase letters, digits and dashes. It prefixes the cluster's cloud resources and cannot change."
        value={form.name}
        onChange={form.setName}
        {...validation.textFieldProps('name', errors.name)}
      />
      {awsIdentity ? (
        <Select
          label="Cloud identity"
          description="The AWSClusterRoleIdentity the cluster runs under."
          options={[
            { id: CHART_DEFAULT_KEY, label: "The chart's default" },
            ...identityNames.map(id => ({ id, label: id })),
          ]}
          selectedKey={form.identity || CHART_DEFAULT_KEY}
          onSelectionChange={key =>
            form.setIdentity(
              !key || key === CHART_DEFAULT_KEY ? CHART_DEFAULT : String(key),
            )
          }
        />
      ) : (
        <TextField
          label="Cloud identity"
          description="The name of the provider's identity object the cluster runs under; empty for the chart's default."
          value={form.identity}
          onChange={form.setIdentity}
        />
      )}
      <TextField
        label="Description"
        description="A sentence on the cluster's purpose."
        value={form.description}
        onChange={form.setDescription}
      />
      <TextAreaField
        label="Values"
        description="Further values as YAML (global.controlPlane, global.nodePools, …), checked against the release chart's schema in the review."
        value={form.valuesText}
        onChange={form.setValuesText}
        {...validation.textFieldProps('values', errors.values)}
      />
    </Flex>
  );
}

/**
 * Provider and Release, from `list_releases`: while it is read, a progress
 * line in their place; where it failed, the error with Try again; then the
 * two pickers, each disabled with nothing to offer, so a placeholder is
 * never an option. Before an environment is chosen, both are disabled.
 */
function ReleaseFields({ form }: { form: CreateClusterForm }) {
  const { target, releases, lineReleases, line, chosenRelease, providerError } =
    form;
  if (target && releases.isLoading) {
    return (
      <div>
        <LoadingIndicator label="Loading the providers and releases…" />
        {/* Review pressed meanwhile: why it waits. */}
        {providerError.message}
      </div>
    );
  }
  if (target && releases.error) {
    return (
      <Alert
        role="alert"
        status="danger"
        icon
        title="Could not read the providers and releases"
        description={releases.error.message}
        customActions={
          <Button size="small" variant="secondary" onPress={releases.retry}>
            Try again
          </Button>
        }
      />
    );
  }
  if (target && releases.providers.length === 0) {
    const reasons = releases.noProviderReasons;
    return (
      <div>
        <Alert
          role="alert"
          status="warning"
          icon
          title={`No cluster can be created on ${target}`}
          description={
            reasons.length > 0
              ? `None of its providers has a release to create a cluster with: ${reasons.map(reason => reason.replace(/\.$/, '')).join('; ')}.`
              : 'None of its providers has a release to create a cluster with.'
          }
        />
        {/* Review pressed meanwhile: why it waits. */}
        {providerError.message}
      </div>
    );
  }
  const noEnvironment = 'Choose an environment first';
  return (
    <>
      <div>
        <Select
          label="Provider"
          isRequired
          isDisabled={releases.providers.length === 0}
          placeholder={noEnvironment}
          options={releases.providers.map(id => ({
            id,
            label: providerLabel(id),
          }))}
          selectedKey={line ?? null}
          onSelectionChange={key => {
            if (key) {
              form.setProvider(String(key));
            }
          }}
          {...providerError.selectProps}
        />
        {providerError.message}
      </div>
      <Flex direction="column" gap="2" align="start">
        <div style={{ alignSelf: 'stretch' }}>
          <Select
            label="Release"
            isRequired
            isDisabled={lineReleases.length === 0}
            placeholder={target ? 'No release offered' : noEnvironment}
            options={lineReleases.map(candidate => ({
              id: candidate.version,
              label: releaseLabel(candidate),
            }))}
            selectedKey={chosenRelease ?? null}
            onSelectionChange={key => key && form.setRelease(String(key))}
          />
        </div>
        {line && chosenRelease && (
          <ExternalLink href={releaseNotesUrl(line, chosenRelease)}>
            Release notes for {chosenRelease}
          </ExternalLink>
        )}
      </Flex>
    </>
  );
}

/** The organization picker's placeholder: no installation yet, reading, nothing to pick, or pick one. */
function organizationPlaceholder(
  target: string | undefined,
  loading: boolean,
  count: number,
): string {
  if (!target) {
    return 'Choose an environment first';
  }
  if (loading) {
    return 'Reading organizations…';
  }
  return count === 0 ? 'No organization you can see' : 'Pick an organization';
}

function releaseLabel(release: ClusterRelease): string {
  return release.kubernetesVersion
    ? `${release.version} · Kubernetes ${release.kubernetesVersion}`
    : release.version;
}
