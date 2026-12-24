import { Alert, Flex, Text } from '@backstage/ui';
import { ExternalButtonLink } from '@giantswarm/backstage-plugin-ui-react';
import type { ConnectorWriteResult } from '../../../lib/connectorManager';

/**
 * The pull request a connector write in mode `commit` opened: its number, who
 * it is opened as, the repository it goes to, what happens once it merges and
 * the link to it. Without a pull request git already holds the change.
 */
export function ConnectorCommitOutcome({
  pullRequest,
  commit,
  next,
}: {
  pullRequest: string | undefined;
  commit: ConnectorWriteResult['commit'];
  /** connector-manager's word on what follows. */
  next: string | undefined;
}) {
  if (!pullRequest) {
    return (
      <Alert
        status="info"
        title="Nothing to commit"
        description="Git already holds this change, so no pull request was opened."
      />
    );
  }
  return (
    <Alert
      status="success"
      title={`Pull request${commit?.number ? ` #${commit.number}` : ''} opened${
        commit?.author ? ` as ${commit.author}` : ''
      }`}
      description={
        <Flex direction="column" gap="2">
          <Text variant="body-small" style={{ overflowWrap: 'anywhere' }}>
            {commit?.repository
              ? `${commit.repository}${commit.base ? ` on ${commit.base}` : ''}. `
              : ''}
            {next || 'The connector changes once the pull request merges.'}
          </Text>
          <div>
            <ExternalButtonLink
              href={pullRequest}
              variant="secondary"
              size="small"
            >
              Review pull request
            </ExternalButtonLink>
          </div>
        </Flex>
      }
    />
  );
}
