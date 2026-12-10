import type { ReactNode } from 'react';
import { Alert, Flex, Skeleton, Text } from '@backstage/ui';
import {
  countNoun,
  SimpleAccordion,
} from '@giantswarm/backstage-plugin-ui-react';

import { useManagedClusters } from '../../../hooks/useClusterManager';
import type {
  ClusterWriteResult,
  ObjectAction,
  WriteMode,
} from '../../../lib/clusterManager';
import { ObjectActionList } from '../../ObjectActionList';
import {
  summarizeRemoval,
  type RemovalGroup,
  type RemovalItem,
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
  /** How the cluster is deleted: the sentence says so. */
  mode: WriteMode;
  /** The dry run's answer. */
  result: ClusterWriteResult;
  /** What was read of the objects: one being removed already shows as such. */
  states: RemovalStates;
};

/**
 * The dry run's answer, for a person to read: one sentence on what goes
 * (the cluster, its node pools, its apps, its served models), worded by the
 * mode and by what is left; cluster-manager's warnings; the objects grouped
 * by kind, each group closed; and the answer in full under a closed
 * **Technical details**. An object already being removed is named once,
 * under "Still being removed", and left out of the rest.
 */
export function RemovalPreview({
  installation,
  organization,
  name,
  mode,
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
  const isGoing = (object: ObjectAction) =>
    (states.get(objectKey(object)) ?? 'live') !== 'live';
  const going = result.objects.filter(isGoing);
  const live = { ...result, objects: result.objects.filter(o => !isGoing(o)) };
  const summary = summarizeRemoval(live, managed);
  const warnings = result.warnings ?? [];
  return (
    <Flex direction="column" gap="3" data-testid="what-goes">
      {isLoading ? (
        <Skeleton width="100%" height={20} />
      ) : (
        <Text variant="body-medium" data-testid="removal-summary">
          {summarySentence({
            installation,
            organization,
            name,
            mode,
            result: live,
            summary,
            going: going.length,
          })}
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
      {warnings.length > 0 && (
        <Alert
          status="warning"
          data-testid="removal-warnings"
          title="cluster-manager notes"
          description={
            <Flex direction="column" gap="1">
              {warnings.map(warning => (
                <Text key={warning} variant="body-small">
                  {warning}
                </Text>
              ))}
            </Flex>
          }
        />
      )}
      {summary.groups.length > 0 && (
        <Flex direction="column" gap="2" data-testid="removal-groups">
          <Text variant="body-small" color="secondary">
            {mode === 'commit'
              ? 'What the pull request removes, by kind'
              : 'What is deleted, by kind'}
          </Text>
          {summary.groups.map(group => (
            <KindGroup key={group.kind} group={group} />
          ))}
        </Flex>
      )}
      <SimpleAccordion title="Technical details" headingLevel={4} outlined lazy>
        <TechnicalDetails result={live} />
      </SimpleAccordion>
    </Flex>
  );
}

/**
 * The sentence on what goes: the pull request that removes the cluster, the
 * cluster deleted with what goes with it, what is left of it, or nothing.
 */
function summarySentence({
  installation,
  organization,
  name,
  mode,
  result,
  summary,
  going,
}: {
  installation: string;
  organization: string;
  name: string;
  mode: WriteMode;
  result: ClusterWriteResult;
  summary: RemovalSummary;
  going: number;
}): ReactNode {
  const cluster = (
    <>
      cluster <strong>{name}</strong> in organization{' '}
      <strong>{organization}</strong> from <strong>{installation}</strong>
    </>
  );
  if (mode === 'commit') {
    return (
      <>
        Opens a pull request that removes {cluster}
        {withWhat(summary)}.
      </>
    );
  }
  const ownRelease = result.objects.some(
    o =>
      o.kind === 'HelmRelease' &&
      o.name === name &&
      o.namespace === result.namespace,
  );
  if (ownRelease) {
    return (
      <>
        Deletes {cluster}
        {withWhat(summary)}.
      </>
    );
  }
  const left = result.objects.length + (result.withCluster ?? []).length;
  if (left > 0) {
    return (
      <>
        Removes what is left of {cluster}: {countNoun(left, 'object')}.
      </>
    );
  }
  return going > 0 ? (
    <>Nothing more of {cluster} to delete now: what is left is being removed.</>
  ) : (
    <>Nothing of {cluster} to delete now.</>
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

/**
 * The objects of one kind, closed until opened. A kind with both is split
 * under two headings: what is deleted directly, and the releases that go
 * when the cluster is uninstalled.
 */
function KindGroup({ group }: { group: RemovalGroup }) {
  const now = group.items.filter(item => item.how === 'now');
  const uninstall = group.items.filter(item => item.how === 'uninstall');
  const split = now.length > 0 && uninstall.length > 0;
  return (
    <SimpleAccordion title={group.kind} headingLevel={4} lazy>
      <Flex direction="column" gap="2" data-testid="removal-group">
        {split ? (
          <>
            <ItemList heading="Deleted directly" items={now} />
            <ItemList
              heading="Removed when the cluster is uninstalled"
              items={uninstall}
            />
          </>
        ) : (
          <ItemList items={group.items} />
        )}
      </Flex>
    </SimpleAccordion>
  );
}

/** The objects of a kind by namespace/name, under a small heading where given. */
function ItemList({
  heading,
  items,
}: {
  heading?: string;
  items: RemovalItem[];
}) {
  return (
    <Flex direction="column" gap="1">
      {heading && (
        <Text variant="body-small" color="secondary">
          {heading}
        </Text>
      )}
      {items.map(item => (
        <Text key={`${item.namespace}/${item.name}`} variant="body-small">
          {item.namespace ? `${item.namespace}/` : ''}
          {item.name}
        </Text>
      ))}
    </Flex>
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

/** The dry run's answer in full: every object with its action, the releases that go with the cluster, the served models and the next step. The warnings show above, in the preview itself. */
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
