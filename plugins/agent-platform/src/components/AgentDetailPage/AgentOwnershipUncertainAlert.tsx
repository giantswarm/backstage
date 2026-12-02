import { Alert, Flex, Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import { SimpleAccordion } from '@giantswarm/backstage-plugin-ui-react';

import { ownershipUncertainReason } from '../../lib/agentManager';

const useStyles = makeStyles({
  // bui `Text` sets its own colour; on the alert's tinted background it takes
  // the alert's instead, like its title.
  inherit: {
    color: 'inherit',
  },
  code: {
    fontFamily: 'monospace',
    overflowWrap: 'anywhere',
  },
});

/**
 * Why the page offers no change of an agent whose ownership the portal cannot
 * tell (`isOwnershipUncertain`): agent-manager's `managed: 'unconfirmed'` —
 * Flux may apply the release, but the Kustomization its labels name cannot
 * confirm that — or a value this portal does not know. In plain words, with
 * agent-manager's own reason (`helmRelease.gitOpsUnconfirmed`) folded below
 * it. Nothing for any other agent.
 */
export function AgentOwnershipUncertainAlert({
  managed,
  gitOpsUnconfirmed,
}: {
  /** agent-manager's `managed`; absent while it is not read. */
  managed: string | undefined;
  /** agent-manager's `helmRelease.gitOpsUnconfirmed`, where it gave one. */
  gitOpsUnconfirmed?: string;
}) {
  const classes = useStyles();
  const reason = ownershipUncertainReason(managed);
  if (!reason) {
    return null;
  }
  const isUnconfirmed = managed === 'unconfirmed';
  const technical = isUnconfirmed ? gitOpsUnconfirmed : `managed: ${managed}`;
  // agent-manager's reason names the Kustomization and why it cannot confirm
  // the labels, which the person passes on: shown open, not behind a click.
  let nextStep = '';
  if (isUnconfirmed) {
    nextStep = technical
      ? ' Ask your platform team to check the Kustomization that agent-manager names below.'
      : ' Ask your platform team to check that Kustomization.';
  }

  return (
    <Alert
      status="info"
      icon
      title="You can use this agent, not change it"
      description={
        <Flex direction="column" gap="2">
          <Text as="p" variant="body-medium" className={classes.inherit}>
            {reason}
            {nextStep}
          </Text>
          {/* Not "Technical details": the Overview's fold-out is named so,
              and two disclosures of one name on a page are ambiguous. */}
          {technical && (
            <SimpleAccordion
              title="What agent-manager reports"
              headingLevel={3}
              defaultExpanded={isUnconfirmed}
            >
              <Text as="p" variant="body-small" className={classes.inherit}>
                <span className={classes.code}>{technical}</span>
              </Text>
            </SimpleAccordion>
          )}
        </Flex>
      }
    />
  );
}
