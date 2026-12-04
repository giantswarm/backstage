import { Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import { SimpleAccordion } from '@giantswarm/backstage-plugin-ui-react';

const useStyles = makeStyles({
  code: {
    fontFamily: 'monospace',
    overflowWrap: 'anywhere',
  },
});

/**
 * agent-manager's own words for a state the page has just said in plain
 * words (its `gitOpsUnconfirmed`, say), open under "What agent-manager
 * reports", as the agent page shows an agent's
 * (`AgentOwnershipUncertainAlert`): it names the Kustomization and what
 * failed, which the person may pass on. Not "Technical details", which is
 * the name of another fold-out of those pages.
 */
export function AgentManagerReport({
  report,
  about,
}: {
  /** What agent-manager reports, as it words it. */
  report: string;
  /**
   * What the report is about, in the disclosure's name, where a page may
   * show more than one.
   */
  about?: string;
}) {
  const classes = useStyles();
  return (
    <SimpleAccordion
      title={
        about
          ? `What agent-manager reports about ${about}`
          : 'What agent-manager reports'
      }
      headingLevel={3}
      defaultExpanded
    >
      <Text as="p" variant="body-small">
        <span className={classes.code}>{report}</span>
      </Text>
    </SimpleAccordion>
  );
}
