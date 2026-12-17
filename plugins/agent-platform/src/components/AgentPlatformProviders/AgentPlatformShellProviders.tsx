import { ReactNode } from 'react';
import { HomeInventoryRouting } from '@giantswarm/backstage-plugin-gs-react';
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
  home,
}: {
  children: ReactNode;
  home?: boolean;
}) {
  const providers = (
    <OrganizationDirectoryProvider>
      <ShellSessionsProvider>{children}</ShellSessionsProvider>
    </OrganizationDirectoryProvider>
  );
  return (
    <QueryClientProvider>
      {home === undefined ? (
        providers
      ) : (
        <HomeInventoryRouting enabled={home}>{providers}</HomeInventoryRouting>
      )}
    </QueryClientProvider>
  );
}
