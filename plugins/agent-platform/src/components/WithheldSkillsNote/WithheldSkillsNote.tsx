import { Alert, Button } from '@backstage/ui';

import { useConnectSkillSources } from '../../hooks/useConnectSkillSources';
import type { WithheldSkills } from '../../lib/skillManager';

const TITLE = 'Some private skills are hidden';

type WithheldSkillsNoteProps = {
  withheld: WithheldSkills | undefined;
  /** Whose catalog it is; the portal's home installation by default. */
  installation?: string;
};

/**
 * Says that the catalog leaves out private skill repositories, and offers to
 * connect their Git host where that would show them. Which and what they are
 * is not known here: skill-manager only counts them.
 */
export function WithheldSkillsNote({
  withheld,
  installation,
}: WithheldSkillsNoteProps) {
  if (!withheld) {
    return null;
  }
  return withheld.canConnect ? (
    <ConnectNote note={withheld.note} installation={installation} />
  ) : (
    <Alert status="info" icon title={TITLE} description={withheld.note} />
  );
}

function ConnectNote({
  note,
  installation,
}: {
  note: string;
  installation?: string;
}) {
  const { connect, isConnecting, error } = useConnectSkillSources(installation);
  return (
    <Alert
      status={error ? 'warning' : 'info'}
      icon
      title={error ? 'Could not connect the Git host' : TITLE}
      description={error ? error.message : note}
      customActions={
        <Button
          variant="secondary"
          size="small"
          isPending={isConnecting}
          onPress={connect}
        >
          {error ? 'Try again' : 'Connect'}
        </Button>
      }
    />
  );
}
