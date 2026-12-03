import type { ReactNode } from 'react';
import { useSessionAgentIndex } from '../../hooks/useSessionAgentIndex';
import { SessionsDataProvider } from './SessionsDataProvider';

/**
 * {@link SessionsDataProvider} with sessions named after the `Agent` lists
 * alone ({@link useSessionAgentIndex}), for a surface outside the Agent
 * Platform's pages that shows sessions and not agents.
 */
export function SessionsNamedAfterAgentLists({
  children,
}: {
  children: ReactNode;
}) {
  const agentIndex = useSessionAgentIndex();
  return (
    <SessionsDataProvider agentIndex={agentIndex}>
      {children}
    </SessionsDataProvider>
  );
}
