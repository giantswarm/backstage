import { Alert, Flex, Select, TextAreaField, TextField } from '@backstage/ui';

import type { ClusterRelease } from '../../../lib/clusterManager';
import {
  CHART_DEFAULT,
  type CreateClusterForm,
} from '../../../hooks/useCreateClusterForm';

const CHART_DEFAULT_KEY = 'chart-default';

/**
 * The create-cluster form's fields: what the installation's cluster-manager
 * offers (`list_releases`), the organization, the name, the cloud identity,
 * a description and further values as YAML. The installation picker shows
 * only where there is more than one, under `installationLabel`.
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
    releases,
    lineReleases,
    line,
    chosenRelease,
    organizations,
    organizationNames,
    identityNames,
    awsIdentity,
    errors,
    validation,
    providerError,
    organizationError,
  } = form;
  return (
    <Flex direction="column" gap="3" ref={form.scope}>
      {installations.length > 1 && (
        <Select
          label={installationLabel}
          isRequired
          options={installations.map(id => ({ id, label: id }))}
          selectedKey={target ?? null}
          onSelectionChange={key => {
            if (key) {
              form.setInstallation(String(key));
            }
          }}
        />
      )}
      {releases.error && (
        <Alert
          status="warning"
          title="Could not read the releases"
          description={releases.error.message}
        />
      )}
      <Flex gap="3" align="start" style={{ flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 200px', minWidth: 0 }}>
          <Select
            label="Provider"
            isRequired
            placeholder={
              releases.isLoading ? 'Reading releases…' : 'No provider'
            }
            options={releases.providers.map(id => ({ id, label: id }))}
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
        <div style={{ flex: '1 1 200px', minWidth: 0 }}>
          <Select
            label="Release"
            isRequired
            placeholder={
              releases.isLoading ? 'Reading releases…' : 'No release'
            }
            options={lineReleases.map(candidate => ({
              id: candidate.version,
              label: releaseLabel(candidate),
              disabled: !candidate.offered,
            }))}
            selectedKey={chosenRelease ?? null}
            onSelectionChange={key => key && form.setRelease(String(key))}
          />
        </div>
      </Flex>
      <Select
        label="Organization"
        isRequired
        description="The cluster lives in the organization's namespace, org-<organization>."
        placeholder={organizationPlaceholder(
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
          description="The AWSClusterRoleIdentity the cluster runs under; no credential passes through the portal."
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

/** The organization picker's placeholder: reading, nothing to pick, or pick one. */
function organizationPlaceholder(loading: boolean, count: number): string {
  if (loading) {
    return 'Reading organizations…';
  }
  return count === 0 ? 'No organization you can see' : 'Pick an organization';
}

function releaseLabel(release: ClusterRelease): string {
  const parts = [release.version];
  if (release.kubernetesVersion) {
    parts.push(`Kubernetes ${release.kubernetesVersion}`);
  }
  if (release.state !== 'active') {
    parts.push(release.state);
  }
  if (!release.offered && release.note) {
    parts.push(release.note);
  }
  return parts.join(' · ');
}
