import { Flex, Text } from '@backstage/ui';
import {
  countNoun,
  SimpleAccordion,
} from '@giantswarm/backstage-plugin-ui-react';

import { useManagedClusters } from '../../../hooks/useClusterManager';
import type {
  ClusterWriteResult,
  ObjectAction,
} from '../../../lib/clusterManager';
import {
  summarizeRemoval,
  type RemovalGroup,
  type RemovalSummary,
} from '../removalSummary';
import {
  describeObjects,
  objectKey,
  type RemovalStates,
} from '../removalPasses';

export type RemovalPreviewProps = {
  installation: string;
  organization: string;
  name: string;
  /** The dry run's answer. */
  result: ClusterWriteResult;
  /** What was read of the objects: one being removed already shows as such. */
  states: RemovalStates;
};

/**
 * The dry run's answer, for a person to read: one sentence on what goes
 * (the cluster, its node pools, its apps, its served models), the objects
 * grouped by kind with their counts, each group closed, and the answer in
 * full under a closed **Technical details**.
 */
export function RemovalPreview({
  installation,
  organization,
  name,
  result,
  states,
}: RemovalPreviewProps) {
  // Tells the GPU pools and serving releases cluster-manager added from the
  // cluster's default apps; without it they all count as apps.
  const { clusters } = useManagedClusters(installation);
  const managed = clusters.find(
    c => c.name === name && c.namespace === result.namespace,
  );
  const summary = summarizeRemoval(result, managed);
  const going = result.objects.filter(
    object => (states.get(objectKey(object)) ?? 'live') !== 'live',
  );
  return (
    <Flex direction="column" gap="3" data-testid="what-goes">
      <Text variant="body-medium" data-testid="removal-summary">
        Deletes cluster <strong>{name}</strong> in organization{' '}
        <strong>{organization}</strong> from <strong>{installation}</strong>
        {withWhat(summary)}.
      </Text>
      {result.modelsNote && (
        <Text variant="body-small" color="secondary">
          Served models: {result.modelsNote}
        </Text>
      )}
      {going.length > 0 && (
        <Text variant="body-small">
          Still being removed: {describeObjects(going)}.
        </Text>
      )}
      <Flex direction="column" gap="1" data-testid="removal-groups">
        <Text variant="body-small" color="secondary">
          What is deleted, by kind
        </Text>
        {summary.groups.map(group => (
          <KindGroup key={group.kind} group={group} />
        ))}
      </Flex>
      <SimpleAccordion title="Technical details" headingLevel={4} outlined lazy>
        <TechnicalDetails result={result} />
      </SimpleAccordion>
    </Flex>
  );
}

/** `, with its 2 GPU node pools, 29 apps and 3 served models`; empty with nothing beside the cluster. */
function withWhat(summary: RemovalSummary): string {
  const parts = [
    summary.nodePools.length > 0 &&
      countNoun(summary.nodePools.length, 'GPU node pool'),
    summary.serving.length > 0 && 'GPU operator and model serving',
    summary.apps.length > 0 && countNoun(summary.apps.length, 'app'),
    summary.models.length > 0 &&
      countNoun(summary.models.length, 'served model'),
  ].filter((part): part is string => Boolean(part));
  if (parts.length === 0) {
    return '';
  }
  const last = parts.pop()!;
  return `, with its ${parts.length > 0 ? `${parts.join(', ')} and ${last}` : last}`;
}

/** The objects of one kind, closed until opened. */
function KindGroup({ group }: { group: RemovalGroup }) {
  return (
    <SimpleAccordion
      title={
        <>
          {group.kind}{' '}
          <Text as="span" variant="body-small" color="secondary">
            {group.items.length}
          </Text>
        </>
      }
      headingLevel={4}
      lazy
    >
      <Flex direction="column" gap="1" data-testid="removal-group">
        {group.items.map(item => (
          <Text key={`${item.namespace}/${item.name}`} variant="body-small">
            {item.namespace ? `${item.namespace}/` : ''}
            {item.name}
            {item.how === 'uninstall' && (
              <Text as="span" variant="body-small" color="secondary">
                {' '}
                · with the uninstall
              </Text>
            )}
          </Text>
        ))}
      </Flex>
    </SimpleAccordion>
  );
}

/** The dry run's answer in full: every object with its action, the releases that go with the cluster, the warnings and the next step. */
function TechnicalDetails({ result }: { result: ClusterWriteResult }) {
  const line = (object: ObjectAction) =>
    `${object.kind} ${object.namespace ? `${object.namespace}/` : ''}${object.name}: ${object.action}`;
  return (
    <Flex direction="column" gap="2" data-testid="removal-technical-details">
      <Text variant="body-small">
        delete_cluster's dry run: what it deletes itself, and the releases that
        go with the cluster's uninstall.
      </Text>
      <Text variant="body-small" color="secondary">
        {result.objects.map(line).join(' · ')}
      </Text>
      {(result.withCluster ?? []).length > 0 && (
        <Text variant="body-small" color="secondary">
          With the cluster: {(result.withCluster ?? []).join(', ')}
        </Text>
      )}
      {(result.models ?? []).length > 0 && (
        <Text variant="body-small" color="secondary">
          Served on it: {(result.models ?? []).join(', ')}
        </Text>
      )}
      {(result.warnings ?? []).map(warning => (
        <Text key={warning} variant="body-small" color="secondary">
          {warning}
        </Text>
      ))}
      {result.nextStep && (
        <Text variant="body-small" color="secondary">
          Next: {result.nextStep}
        </Text>
      )}
    </Flex>
  );
}
