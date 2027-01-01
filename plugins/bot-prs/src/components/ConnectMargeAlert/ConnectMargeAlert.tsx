import { Alert, Button, Flex, Text } from '@backstage/ui';
import {
  ServerSignIn,
  useConnectorLabel,
} from '@giantswarm/backstage-plugin-muster-react';

import {
  useConnectMargeGitHub,
  useMargeServerName,
} from '../../hooks/useMarge';
import type { MargeNotConnectedError } from '../../lib/marge';

/**
 * The person's muster session cannot reach marge yet: names the connector by
 * its display name and offers the muster plugin's own per-server sign-in.
 * Where muster asked for the person's sign-in, the alert says so in the
 * portal's own words and leaves muster's out; any other not-connected answer
 * (a tool not found, marge refusing the grant) stays in sight, since a
 * sign-in may not be what fixes it. The popup closes itself once GitHub
 * answers, the muster plugin invalidates its reads, and the queue loads on
 * this page without a second step.
 *
 * Signed in to marge without having authorized its GitHub App, the person gets
 * a button that asks for that authorization instead. `onConnected` runs once
 * they gave it, for a dialog to repeat what the refusal stopped.
 */
export function ConnectMargeAlert({
  installation,
  error,
  onConnected,
}: {
  installation: string;
  /** What the call got: muster's or marge's answer, and whether it asks for the sign-in. */
  error: Pick<
    MargeNotConnectedError,
    'message' | 'signInRequired' | 'githubAuthorizationRequired'
  >;
  onConnected?: () => void;
}) {
  const serverName = useMargeServerName(installation);
  const label = useConnectorLabel(installation, serverName);
  const github = useConnectMargeGitHub(installation, onConnected);
  const { message, signInRequired, githubAuthorizationRequired } = error;
  if (githubAuthorizationRequired) {
    return (
      <Alert
        status="warning"
        title={`Connect GitHub for ${label}`}
        description={
          <Flex direction="column" gap="2" align="start">
            <Text variant="body-small">
              {label} reads the queue and runs every action as you, so a merge
              or a comment carries your name. Authorize its GitHub App once to
              allow that.
            </Text>
            {github.error && (
              <Text variant="body-small" color="secondary">
                {github.error.message}
              </Text>
            )}
            <Button
              size="small"
              variant="primary"
              isPending={github.isPending}
              onPress={github.connect}
            >
              Connect GitHub
            </Button>
          </Flex>
        }
      />
    );
  }
  return (
    <Alert
      status="warning"
      title={`Sign in to GitHub for ${label}`}
      description={
        <Flex direction="column" gap="2">
          <Text variant="body-small">
            The queue is read, and every action runs, through the {label}{' '}
            connector as you: it uses your own GitHub grant, so a merge or a
            comment carries your name.{' '}
            {signInRequired
              ? `You have not given it that grant on ${installation} yet.`
              : `Your session on ${installation} cannot use it yet.`}
          </Text>
          {!signInRequired && (
            <Text variant="body-small" color="secondary">
              {message}
            </Text>
          )}
          <ServerSignIn
            noun="connector"
            serverName={serverName}
            displayName={label}
            installation={installation}
          />
        </Flex>
      }
    />
  );
}
