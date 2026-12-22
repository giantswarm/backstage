import {
  Alert,
  Button,
  Flex,
  PasswordField,
  Select,
  Text,
  TextField,
} from '@backstage/ui';
import {
  LoadingIndicator,
  SimpleAccordion,
} from '@giantswarm/backstage-plugin-ui-react';

import type { DeployAppForm } from '../../../hooks/useDeployAppForm';
import { UnreadableEnvironments } from '../UnreadableEnvironments';

/**
 * The Cluster step's fields: the environments that could not be read, with
 * Try again; the environment (only those whose cluster-manager deploys the
 * chart; a picker unless it is the only one),
 * the workload cluster (`list_clusters`, the environment's own cluster left
 * out), the deployment's name (`<cluster>-<chart>` preselected), the
 * namespace in the cluster, and, collapsed, the pull credentials for a
 * private registry, which cluster-manager writes into a Secret.
 */
export function DeployAppClusterFields({ form }: { form: DeployAppForm }) {
  const { offer, target, managed, workloadClusters, errors, validation } = form;
  return (
    <Flex direction="column" gap="5" ref={form.scope}>
      <UnreadableEnvironments form={form} />
      {offer.installations.length > 1 || !target ? (
        <div>
          <Select
            label="Environment"
            isRequired
            placeholder={environmentPlaceholder(form)}
            isDisabled={offer.installations.length === 0}
            description="The environments whose cluster-manager deploys this chart."
            options={offer.installations.map(id => ({ id, label: id }))}
            selectedKey={target ?? null}
            onSelectionChange={key => key && form.setInstallation(String(key))}
            {...form.installationError.selectProps}
          />
          {form.installationError.message}
        </div>
      ) : (
        <Flex direction="column" gap="1">
          <Text variant="body-medium" weight="bold">
            Environment
          </Text>
          <Text variant="body-medium">{target}</Text>
        </Flex>
      )}
      <ClusterPicker form={form} />
      <TextField
        label="Name"
        isRequired
        description="The deployment's name in the cluster's organization: at most 53 lowercase letters, digits and dashes."
        value={form.releaseName}
        onChange={form.setName}
        {...validation.textFieldProps('name', errors.name)}
      />
      <TextField
        label="Namespace in the cluster"
        isRequired
        description="Where the app's resources go in the workload cluster. Flux creates it when it does not exist."
        value={form.namespace}
        onChange={form.setTargetNamespace}
        {...validation.textFieldProps('namespace', errors.namespace)}
      />
      {target && managed.clusterApiNote && workloadClusters.length === 0 && (
        <Text variant="body-medium" color="secondary">
          {managed.clusterApiNote}
        </Text>
      )}
      <SimpleAccordion
        // Open is read on mount: a new key opens it for a field that blocks Next.
        key={form.opened.registry}
        title="Registry credentials"
        headingLevel={3}
        outlined
        defaultExpanded={Boolean(
          form.registryUsername || form.registryPassword,
        )}
      >
        <Flex direction="column" gap="4">
          <Text variant="body-medium" color="secondary">
            Only for a chart from a private registry: Flux pulls it with these.
            cluster-manager keeps them in a Secret next to the deployment and
            never shows them again.
          </Text>
          <TextField
            label="Username"
            value={form.registryUsername}
            onChange={form.setRegistryUsername}
            autoComplete="off"
            {...validation.textFieldProps(
              'registryUsername',
              form.registryUsername ? undefined : errors.registry,
            )}
          />
          <PasswordField
            label="Password or token"
            value={form.registryPassword}
            onChange={form.setRegistryPassword}
            autoComplete="new-password"
            {...validation.textFieldProps(
              'registryPassword',
              form.registryUsername ? errors.registry : undefined,
            )}
          />
        </Flex>
      </SimpleAccordion>
    </Flex>
  );
}

function environmentPlaceholder({ offer, offers }: DeployAppForm): string {
  if (offer.installations.length > 0) {
    return 'Choose an environment';
  }
  return offers.isLoading
    ? 'Reading the environments…'
    : 'No environment could be read';
}

/**
 * The workload cluster: while `list_clusters` is read, a progress line in its
 * place; where it failed, the error with Try again; then the picker, disabled
 * with nothing to offer.
 */
function ClusterPicker({ form }: { form: DeployAppForm }) {
  const { target, managed, workloadClusters } = form;
  if (target && managed.isLoading) {
    return <LoadingIndicator label={`Reading the clusters of ${target}…`} />;
  }
  if (target && managed.error) {
    return (
      <Alert
        role="alert"
        status="danger"
        icon
        title={`Could not read the clusters of ${target}`}
        description={managed.error.message}
        customActions={
          <Button
            size="small"
            variant="secondary"
            onPress={() => void managed.refetch()}
          >
            Try again
          </Button>
        }
      />
    );
  }
  let placeholder = 'Choose a workload cluster';
  if (!target) {
    placeholder = 'Choose an environment first';
  } else if (workloadClusters.length === 0) {
    placeholder = 'No workload cluster you can see';
  }
  return <ClusterSelect form={form} placeholder={placeholder} />;
}

function ClusterSelect({
  form,
  placeholder,
}: {
  form: DeployAppForm;
  placeholder: string;
}) {
  const error = form.clusterError;
  return (
    <div>
      <Select
        label="Workload cluster"
        isRequired
        isDisabled={form.workloadClusters.length === 0}
        placeholder={placeholder}
        options={form.workloadClusters.map(cluster => ({
          id: cluster.name,
          label: cluster.organization
            ? `${cluster.name} · ${cluster.organization}`
            : cluster.name,
        }))}
        selectedKey={form.cluster?.name ?? null}
        onSelectionChange={key => key && form.setClusterName(String(key))}
        {...error.selectProps}
      />
      {error.message}
    </div>
  );
}
