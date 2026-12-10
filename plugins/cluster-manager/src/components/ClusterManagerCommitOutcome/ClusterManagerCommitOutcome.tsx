import type { ReactNode } from 'react';
import { Alert, Flex, Text } from '@backstage/ui';
import {
  ExternalButtonLink,
  SimpleAccordion,
} from '@giantswarm/backstage-plugin-ui-react';

import type { ClusterManagerCommit, PlaceNoun } from '../../lib/clusterManager';

/**
 * What cluster-manager's `mode: commit` answered (`commit`): the pull request
 * it opened as the person in the repository owning the organization, and the
 * live steps the merge alone does not do — with `liveStep`, the action that
 * runs them once the pull request is merged. Shared by the node-pool and the
 * cluster dialogs. With `afterMerge`, a plain sentence of the dialog's says
 * what follows the merge instead, and cluster-manager's own words for the live
 * steps go under a closed **Technical details**.
 */
export function ClusterManagerCommitOutcome({
  commit,
  liveStep,
  afterMerge,
  placeNoun = 'installation',
}: {
  commit: ClusterManagerCommit;
  /** The button that runs `liveSteps` after the merge, where the dialog offers one. */
  liveStep?: ReactNode;
  /** What follows the merge, in the dialog's words, in place of the live steps' text. */
  afterMerge?: ReactNode;
  /**
   * What the place is called: main's "installation" for the classic Clusters
   * page's dialogs (the default), "environment" in the agent platform's own
   * sections.
   */
  placeNoun?: PlaceNoun;
}) {
  const liveSteps = commit.liveSteps ?? [];
  return (
    <Alert
      status={commit.pullRequest ? 'success' : 'info'}
      data-testid="commit-outcome"
      title={
        commit.pullRequest
          ? `Pull request${commit.number ? ` #${commit.number}` : ''} opened${
              commit.author ? ` as ${commit.author}` : ''
            }`
          : 'Nothing to commit: the repository already says so'
      }
      description={
        <Flex direction="column" gap="2">
          <Text variant="body-small" style={{ overflowWrap: 'anywhere' }}>
            {commit.repository}, {commit.directory} on {commit.base}.
            {commit.kustomization &&
              ` Flux Kustomization ${commit.kustomization} lands it after the merge${
                commit.prune ? '' : ', without pruning'
              }.`}
          </Text>
          {commit.pullRequest && (
            <div>
              <ExternalButtonLink
                href={commit.pullRequest}
                variant="secondary"
                size="small"
              >
                Review pull request
              </ExternalButtonLink>
            </div>
          )}
          {liveSteps.length > 0 && afterMerge && (
            <Flex direction="column" gap="2">
              <Text variant="body-small" data-testid="after-merge">
                {afterMerge}
              </Text>
              {liveStep && <div>{liveStep}</div>}
              <SimpleAccordion title="Technical details" headingLevel={4} lazy>
                <Flex direction="column" gap="1" data-testid="live-steps">
                  {liveSteps.map(step => (
                    <Text key={step} variant="body-small" color="secondary">
                      {step}
                    </Text>
                  ))}
                </Flex>
              </SimpleAccordion>
            </Flex>
          )}
          {liveSteps.length > 0 && !afterMerge && (
            <Flex direction="column" gap="1" data-testid="live-steps">
              <Text variant="body-small">
                After the merge, the {placeNoun} still needs:
              </Text>
              {liveSteps.map(step => (
                <Text key={step} variant="body-small" color="secondary">
                  {step}
                </Text>
              ))}
              {liveStep && <div>{liveStep}</div>}
            </Flex>
          )}
        </Flex>
      }
    />
  );
}
