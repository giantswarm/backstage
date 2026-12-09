import { Flex, Skeleton, Text } from '@backstage/ui';
import {
  countNoun,
  SimpleAccordion,
} from '@giantswarm/backstage-plugin-ui-react';

import { useManagedClusters } from '../../../hooks/useClusterManager';
import type { ClusterWriteResult } from '../../../lib/clusterManager';
import { ObjectActionList } from '../../ObjectActionList';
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
  // cluster's default apps; without it they all count as apps. The sentence
  // waits for it, so its counts don't change under the reader.
  const { clusters, isLoading } = useManagedClusters(installation);
  const managed = clusters.find(
    c => c.name === name && c.namespace === result.namespace,
  );
  const summary = summarizeRemoval(result, managed);
  const going = result.objects.filter(
    object => (states.get(objectKey(object)) ?? 'live') !== 'live',
  );
  return (
    <Flex direction="column" gap="3" data-testid="what-goes">
      {isLoading ? (
        <Skeleton width="100%" height={20} />
      ) : (
        <Text variant="body-medium" data-testid="removal-summary">
          Deletes cluster <strong>{name}</strong> in organization{' '}
          <strong>{organization}</strong> from <strong>{installation}</strong>
          {withWhat(summary)}.
        </Text>
      )}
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
    <SimpleAccordion title={group.kind} headingLevel={4} lazy>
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

/** A list of plain strings, one per row. */
function NameList({ label, names }: { label: string; names: string[] }) {
  return (
    <ul
      aria-label={label}
      style={{
        margin: 0,
        paddingLeft: 'var(--bui-space-5)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--bui-space-1)',
      }}
    >
      {names.map(name => (
        <li key={name}>
          <Text variant="body-small">{name}</Text>
        </li>
      ))}
    </ul>
  );
}

/** Deletes that will happen, shown with the green check. */
const DELETES = ['would-delete', 'delete'];

/** The dry run's answer in full: every object with its action, the releases that go with the cluster, the served models and the next step. The warnings are left out: the ones a dry run gives repeat the models. */
function TechnicalDetails({ result }: { result: ClusterWriteResult }) {
  const withCluster = result.withCluster ?? [];
  const models = result.models ?? [];
  return (
    <Flex direction="column" gap="3" data-testid="removal-technical-details">
      <Flex direction="column" gap="1">
        <Text variant="body-small" weight="bold">
          Deleted by delete_cluster
        </Text>
        <ObjectActionList objects={result.objects} checked={DELETES} />
      </Flex>
      {withCluster.length > 0 && (
        <Flex direction="column" gap="1">
          <Text variant="body-small" weight="bold">
            Removed with the cluster&apos;s uninstall
          </Text>
          <NameList label="Removed with the uninstall" names={withCluster} />
        </Flex>
      )}
      {models.length > 0 && (
        <Flex direction="column" gap="1">
          <Text variant="body-small" weight="bold">
            Models served
          </Text>
          <NameList label="Models served" names={models} />
        </Flex>
      )}
      {result.nextStep && (
        <Text variant="body-small" color="secondary">
          Next: {result.nextStep}
        </Text>
      )}
    </Flex>
  );
}
