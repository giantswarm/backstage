import { ReactNode } from 'react';
import { QueryClientProvider } from '../QueryClientProvider';
import { ShellSessionsProvider } from '../SessionsDataProvider';
import { OrganizationDirectoryProvider } from '../OrganizationDirectoryProvider';

/**
 * The shell's query client, organization directory and sessions. Agent
 * metadata comes from Agent lists and the directory's public summaries;
 * no Harnesses, RemoteMCPServers or ModelConfigs are read.
 */
export function AgentPlatformShellProviders({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <QueryClientProvider>
      <OrganizationDirectoryProvider>
        <ShellSessionsProvider>{children}</ShellSessionsProvider>
      </OrganizationDirectoryProvider>
    </QueryClientProvider>
  );
}
