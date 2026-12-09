import type { ComponentProps } from 'react';

import { AGENT_MANAGER_SERVER } from '../../lib/agentManager';
import { NotConnectedAlert } from '@giantswarm/backstage-plugin-cluster-manager';

/** `NotConnectedAlert` for a call through agent-manager unless said otherwise. */
export function ConnectAgentManagerAlert({
  action = 'Agents are changed',
  server = AGENT_MANAGER_SERVER,
  ...props
}: Omit<ComponentProps<typeof NotConnectedAlert>, 'action' | 'server'> & {
  /** What the person was about to do, as the sentence's subject. */
  action?: string;
  /** The muster server to connect to; agent-manager unless said otherwise. */
  server?: string;
}) {
  return <NotConnectedAlert action={action} server={server} {...props} />;
}
