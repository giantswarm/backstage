import { Alert, Button, Flex, Text } from '@backstage/ui';
import { useApi } from '@backstage/frontend-plugin-api';
import { useQueryClient } from '@tanstack/react-query';
import { useSignInRedirect } from '@giantswarm/backstage-plugin-muster-react';
import { MusterServerNotConnectedError, plansApiRef } from '../apis';

/**
 * Shows a failed plans request. A missing GitHub grant is a step, not an
 * error: the alert offers muster's GitHub connect, which opens after the
 * person agrees in the external URL consent dialog and comes back to this
 * page with the grant in place. A connect that came back without a grant
 * says so.
 */
export function PlansErrorAlert(props: {
  title: string;
  error: Error;
  /** Offers "Try again" when given; `retrying` while the retry runs. */
  onRetry?: () => void;
  retrying?: boolean;
}) {
  const { title, error, onRetry, retrying } = props;
  if (
    error instanceof MusterServerNotConnectedError ||
    error.name === 'MusterServerNotConnectedError'
  ) {
    return (
      <ConnectGithubAlert error={error as MusterServerNotConnectedError} />
    );
  }
  return (
    <Alert
      status="danger"
      title={title}
      description={
        onRetry ? (
          <Flex direction="column" gap="2">
            <Text>{error.message}</Text>
            <div>
              <Button
                variant="secondary"
                size="small"
                onPress={onRetry}
                isDisabled={retrying}
              >
                {retrying ? 'Trying again…' : 'Try again'}
              </Button>
            </div>
          </Flex>
        ) : (
          error.message
        )
      }
    />
  );
}

function ConnectGithubAlert({
  error,
}: {
  error: MusterServerNotConnectedError;
}) {
  const plansApi = useApi(plansApiRef);
  const queryClient = useQueryClient();
  const { status, returnedWithoutGrant, signIn } = useSignInRedirect({
    signInUrl: error.authUrl,
    getConnection: () => plansApi.getConnection(),
    onConnected: () => queryClient.invalidateQueries({ queryKey: ['plans'] }),
    storageKey: 'plans.github.sign-in-attempt',
    requester: 'muster (GitHub connect)',
    message:
      'Connect your GitHub account in muster. The page comes back here once it is connected.',
  });

  return (
    <Alert
      status="warning"
      title={
        status === 'leaving'
          ? 'Connecting your GitHub account…'
          : 'Connect your GitHub account'
      }
      description={
        <Flex direction="column" gap="2">
          <Text>
            The plans page reads and comments on GitHub as you. muster keeps the
            connection for all your sessions once GitHub redirects back.
          </Text>
          {returnedWithoutGrant && status !== 'leaving' && (
            <Text color="secondary">
              The connect did not complete. Try again; if GitHub asks for
              consent, grant it.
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
                Connect GitHub
              </Button>
            </div>
          )}
        </Flex>
      }
    />
  );
}
