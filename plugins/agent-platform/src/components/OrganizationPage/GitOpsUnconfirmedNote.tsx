import { Flex, Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import { SimpleAccordion } from '@giantswarm/backstage-plugin-ui-react';

import { GITOPS_UNCONFIRMED_SENTENCE } from '../../lib/organizations';

const useStyles = makeStyles({
  code: {
    fontFamily: 'monospace',
    overflowWrap: 'anywhere',
  },
});

/**
 * Where the page says that an organization comes from git and agent-manager
 * cannot confirm it (`gitOpsUnconfirmed`): why, in plain words, and what the
 * change does then (`consequence`), with agent-manager's own reason open
 * below, as the agent page shows an agent's
 * (`AgentOwnershipUncertainAlert`). The reason names the Kustomization and
 * what failed, which the person may pass on.
 */
export function GitOpsUnconfirmedNote({
  report,
  consequence,
  secondary = false,
}: {
  /** agent-manager's `gitOpsUnconfirmed`. */
  report: string;
  /** What the change does, as one or more sentences. */
  consequence: string;
  /** The note's text in the secondary colour, as a section's notes are. */
  secondary?: boolean;
}) {
  const classes = useStyles();
  return (
    <Flex direction="column" gap="2">
      <Text
        as="p"
        variant="body-medium"
        {...(secondary ? { color: 'secondary' as const } : {})}
      >
        {GITOPS_UNCONFIRMED_SENTENCE} {consequence}
      </Text>
      {/* Not "Technical details": the page has a fold-out of that name. */}
      <SimpleAccordion
        title="What agent-manager reports"
        headingLevel={3}
        defaultExpanded
      >
        <Text as="p" variant="body-small">
          <span className={classes.code}>{report}</span>
        </Text>
      </SimpleAccordion>
    </Flex>
  );
}
