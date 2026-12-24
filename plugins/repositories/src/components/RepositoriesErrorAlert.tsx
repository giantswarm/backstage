import { Alert, Button, Flex, Text } from '@backstage/ui';
import { useApi } from '@backstage/frontend-plugin-api';
import { useQueryClient } from '@tanstack/react-query';
import { useSignInRedirect } from '@giantswarm/backstage-plugin-muster-react';
import { MusterServerNotConnectedError, repositoriesApiRef } from '../apis';

/**
 * Shows a failed request. A missing grant is a step, not an error: the alert
 * offers muster's connect, which opens after the person agrees in the
 * external URL consent dialog and comes back to this page with the grant in
 * place. A connect that came back without a grant says so.
 */
export function RepositoriesErrorAlert(props: { title: string; error: Error }) {
  const { title, error } = props;
  if (
    error instanceof MusterServerNotConnectedError ||
    error.name === 'MusterServerNotConnectedError'
  ) {
    return <ConnectAlert error={error as MusterServerNotConnectedError} />;
  }
  return <Alert status="danger" title={title} description={error.message} />;
}

function ConnectAlert({ error }: { error: MusterServerNotConnectedError }) {
  const api = useApi(repositoriesApiRef);
  const queryClient = useQueryClient();
  const { status, returnedWithoutGrant, signIn } = useSignInRedirect({
    signInUrl: error.authUrl,
    getConnection: () => api.getConnection(),
    onConnected: () =>
      queryClient.invalidateQueries({ queryKey: ['repositories'] }),
    storageKey: 'repositories.manager.sign-in-attempt',
    requester: 'Repository manager',
    message:
      'Sign in to the repository manager through muster. The page comes back here once you are signed in.',
  });

  return (
    <Alert
      status="warning"
      title={
        status === 'leaving'
          ? 'Connecting to the repository manager…'
          : 'Connect to the repository manager'
      }
      description={
        <Flex direction="column" gap="2">
          <Text>
            The Repositories page reads the inventory as you: muster forwards
            your sign-in to giantswarm-repo-manager, which reads GitHub with
            your grant.
          </Text>
          {returnedWithoutGrant && status !== 'leaving' && (
            <Text color="secondary">
              The connect did not complete. Try again; if Dex asks for consent,
              grant it.
            </Text>
          )}
          {status === 'unavailable' && (
            <Text color="secondary">
              muster offered no sign-in link: {error.message}
            </Text>
          )}
          {(status === 'idle' || status === 'asking') && (
            <div>
              <Button
                variant="primary"
                size="small"
                isPending={status === 'asking'}
                onPress={signIn}
              >
                Connect
              </Button>
            </div>
          )}
        </Flex>
      }
    />
  );
}
