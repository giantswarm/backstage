import { ReactNode } from 'react';
import { QueryClientProvider } from '../QueryClientProvider';
import { SessionsNamedAfterAgentLists } from '../SessionsDataProvider';
import { OrganizationDirectoryProvider } from '../OrganizationDirectoryProvider';

/**
 * The plugin's query client, the organization directory and the person's
 * sessions named after the `Agent` lists alone: what the Agent Platform shell
 * reads around every page. Unlike {@link AgentPlatformProviders} it reads no
 * Harnesses, RemoteMCPServers or ModelConfigs, and no agent beyond its name.
 */
export function AgentPlatformShellProviders({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <QueryClientProvider>
      <OrganizationDirectoryProvider>
        <SessionsNamedAfterAgentLists>{children}</SessionsNamedAfterAgentLists>
      </OrganizationDirectoryProvider>
    </QueryClientProvider>
  );
}
