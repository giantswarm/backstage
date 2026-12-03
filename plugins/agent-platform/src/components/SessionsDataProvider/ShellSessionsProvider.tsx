import type { ReactNode } from 'react';
import { useSessionAgentIndex } from '../../hooks/useSessionAgentIndex';
import { SessionsDataProvider } from './SessionsDataProvider';

/**
 * Sessions with agent names and avatar identities from the Agent lists and
 * the shell's public-agent directory.
 */
export function ShellSessionsProvider({ children }: { children: ReactNode }) {
  const agentIndex = useSessionAgentIndex();
  return (
    <SessionsDataProvider agentIndex={agentIndex}>
      {children}
    </SessionsDataProvider>
  );
}
