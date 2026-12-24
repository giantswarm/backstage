import Button from '@material-ui/core/Button';
import Typography from '@material-ui/core/Typography';
import { Alert, AlertTitle } from '@material-ui/lab';
import { useApi } from '@backstage/frontend-plugin-api';
import { useQueryClient } from '@tanstack/react-query';
import { useSignInRedirect } from '@giantswarm/backstage-plugin-muster-react';
import { MusterServerNotConnectedError, roadmapApiRef } from '../apis';

/**
 * Shows a failed roadmap request. A missing GitHub grant is a step, not an
 * error: the alert offers muster's GitHub connect, which opens after the
 * person agrees in the external URL consent dialog and comes back to this
 * page with the grant in place. A connect that came back without a grant
 * says so.
 */
export function RoadmapErrorAlert({ error }: { error: Error }) {
  if (
    error instanceof MusterServerNotConnectedError ||
    error.name === 'MusterServerNotConnectedError'
  ) {
    return (
      <ConnectGithubAlert error={error as MusterServerNotConnectedError} />
    );
  }
  return <Alert severity="error">{error.message}</Alert>;
}

function ConnectGithubAlert({
  error,
}: {
  error: MusterServerNotConnectedError;
}) {
  const roadmapApi = useApi(roadmapApiRef);
  const queryClient = useQueryClient();
  const { status, returnedWithoutGrant, signIn } = useSignInRedirect({
    signInUrl: error.authUrl,
    getConnection: () => roadmapApi.getConnection(),
    onConnected: () => queryClient.invalidateQueries({ queryKey: ['roadmap'] }),
    storageKey: 'roadmap.github.sign-in-attempt',
    requester: 'muster (GitHub connect)',
    message:
      'Connect your GitHub account in muster. The page comes back here once it is connected.',
  });

  return (
    <Alert
      severity="warning"
      action={
        status === 'idle' || status === 'asking' ? (
          <Button
            color="inherit"
            size="small"
            disabled={status === 'asking'}
            onClick={signIn}
          >
            Connect GitHub
          </Button>
        ) : undefined
      }
    >
      <AlertTitle>
        {status === 'leaving'
          ? 'Connecting your GitHub account…'
          : 'Connect your GitHub account'}
      </AlertTitle>
      The roadmap board is read and changed as you. muster keeps the connection
      for all your sessions once GitHub redirects back.
      {returnedWithoutGrant && status !== 'leaving' && (
        <Typography variant="body2" color="textSecondary">
          The connect did not complete. Try again; if GitHub asks for consent,
          grant it.
        </Typography>
      )}
      {status === 'unavailable' && (
        <Typography variant="body2" color="textSecondary">
          muster offered no sign-in link: {error.message}
        </Typography>
      )}
    </Alert>
  );
}
