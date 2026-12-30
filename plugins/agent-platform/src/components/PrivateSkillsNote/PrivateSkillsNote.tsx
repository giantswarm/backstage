import { Alert } from '@backstage/ui';

import type {
  AgentManagerAgent,
  AgentPluginEntry,
  AgentSkillEntry,
} from '../../lib/agentManager';
import {
  privateSkillsNotesOf,
  privateSourcesOf,
} from '../../lib/privateSkills';
import { useAgentManagerInfo } from '../../hooks/useAgentManager';
import { useSkillCatalog } from '../../hooks/useSkillCatalog';

/**
 * Says how the agent will fetch the skills it takes from private
 * repositories, once per Git host: from GitHub with the installation's
 * credential, which agent-manager composes for every agent with a git skill
 * there, or, when the installation has none or its minted token fails to
 * refresh, a warning that the agent will not start, which lets the person go
 * on; from any other host with the agent's own credential or the
 * installation's for that host, or a warning that it needs one or that the
 * installation's does not work. Nothing while no picked source is private, or while
 * agent-manager's `get_info` is not read (the page reports a connection
 * problem on its own).
 */
export function PrivateSkillsNote({
  installation,
  skills,
  plugins,
  agent,
  namespace,
}: {
  installation: string;
  skills?: AgentSkillEntry[];
  plugins?: AgentPluginEntry[];
  /** The agent being edited, for the credentials it has. */
  agent?: Pick<AgentManagerAgent, 'values'>;
  /** The namespace the agent is or will be in. */
  namespace?: string;
}) {
  const { privateRepositories } = useSkillCatalog(installation);
  const { info } = useAgentManagerInfo(installation);
  if (!info) {
    return null;
  }
  const notes = privateSkillsNotesOf({
    privateSources: privateSourcesOf({ skills, plugins }, privateRepositories),
    info,
    agent,
    namespace,
    installation,
  });
  return (
    <>
      {notes.map(note => (
        <Alert
          key={`${note.title} ${note.description}`}
          status={note.status}
          icon
          title={note.title}
          description={note.description}
        />
      ))}
    </>
  );
}
