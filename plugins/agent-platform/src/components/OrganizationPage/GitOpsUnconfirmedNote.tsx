import { Flex, Text } from '@backstage/ui';

import { GITOPS_UNCONFIRMED_SENTENCE } from '../../lib/organizations';
import { AgentManagerReport } from '../AgentManagerReport';

/**
 * Where the page says that an organization comes from git and agent-manager
 * cannot confirm it (`gitOpsUnconfirmed`): why, in plain words, and what the
 * change does then (`consequence`), with agent-manager's own reason open
 * below.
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
  return (
    <Flex direction="column" gap="2">
      <Text
        as="p"
        variant="body-medium"
        {...(secondary ? { color: 'secondary' as const } : {})}
      >
        {GITOPS_UNCONFIRMED_SENTENCE} {consequence}
      </Text>
      <AgentManagerReport report={report} />
    </Flex>
  );
}
