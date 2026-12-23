import { Flex } from '@backstage/ui';
import { providerAppGrantsOf } from '@giantswarm/backstage-plugin-muster-react';

import type { AgentManagerNotConnectedError } from '../../lib/agentManager';
import {
  MODEL_MANAGER_SERVER,
  ModelManagerNotConnectedError,
} from '../../lib/modelManagerBackends';
import { providersOfApps } from '../../lib/workspaceManager';
import { ProviderConnectPrompt } from '../ProviderConnectPrompt';
import { ConnectManagerAlert } from '../ConnectManagerAlert';

/**
 * What the person signs in to before a manager can write a model: the
 * provider Apps muster names, or the manager itself.
 */
export function ManagerAccessAlert({
  error,
  installation,
  action,
  onSignedIn,
}: {
  error: AgentManagerNotConnectedError | ModelManagerNotConnectedError;
  installation: string;
  /** What waits for the sign-in, e.g. "Models are deleted". */
  action: string;
  /** Called once a sign-in lands. */
  onSignedIn: () => void;
}) {
  const providers = providersOfApps(
    (providerAppGrantsOf(error) ?? []).map(({ app }) => app),
  );
  if (providers.length > 0) {
    return (
      <Flex direction="column" gap="2">
        {providers.map(provider => (
          <ProviderConnectPrompt
            key={provider.name}
            installation={installation}
            provider={provider}
            title="Allow the platform to change models in GitHub as you"
            lead="The change is opened as your pull request, with your own GitHub access."
            waitingNote="Finish in the other tab, then come back here."
            onConnected={onSignedIn}
          />
        ))}
      </Flex>
    );
  }
  return (
    <ConnectManagerAlert
      installation={installation}
      server={
        error instanceof ModelManagerNotConnectedError
          ? MODEL_MANAGER_SERVER
          : undefined
      }
      message={error.message}
      action={action}
      signInRequired={error.signInRequired}
      onSignedIn={onSignedIn}
    />
  );
}
