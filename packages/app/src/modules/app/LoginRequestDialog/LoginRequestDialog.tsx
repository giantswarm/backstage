import {
  createElement,
  isValidElement,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  configApiRef,
  oauthRequestApiRef,
  type PendingOAuthRequest,
  useApi,
} from '@backstage/core-plugin-api';
import {
  Alert,
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  Flex,
  Text,
} from '@backstage/ui';
import {
  isPopupBlockedError,
  type PopupBlockedError,
} from '@giantswarm/backstage-plugin-gs';

/**
 * The Login Required dialog: lists the sign-ins the portal's requests wait
 * for, each with its Log in button, and Reject All. Upstream's
 * `OAuthRequestDialog` with one addition: when the browser blocks a login
 * popup, the request offers to try again (after allowing pop-ups) or to
 * continue in this tab, which reloads the page.
 */
export function LoginRequestDialog() {
  const oauthRequestApi = useApi(oauthRequestApiRef);
  const [requests, setRequests] = useState<PendingOAuthRequest[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const subscription = oauthRequestApi
      .authRequest$()
      .subscribe(next => setRequests(next));
    return () => subscription.unsubscribe();
  }, [oauthRequestApi]);

  return (
    <Dialog
      isOpen={requests.length > 0}
      isDismissable={false}
      isKeyboardDismissDisabled
      width="min(90vw, 480px)"
    >
      <DialogHeader>Login Required</DialogHeader>
      <DialogBody>
        <Flex direction="column" gap="4">
          {requests.map(request => (
            <LoginRequestItem
              key={request.provider.title}
              request={request}
              busy={busy}
              setBusy={setBusy}
            />
          ))}
        </Flex>
      </DialogBody>
      <DialogFooter>
        <Button
          variant="secondary"
          isDisabled={busy}
          onPress={() => requests.forEach(request => request.reject())}
        >
          Reject All
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

function providerIcon(icon: PendingOAuthRequest['provider']['icon']) {
  if (icon === null || icon === undefined) {
    return null;
  }
  return isValidElement(icon)
    ? icon
    : createElement(icon as React.ComponentType<{ fontSize?: string }>, {
        fontSize: 'large',
      });
}

function LoginRequestItem({
  request,
  busy,
  setBusy,
}: {
  request: PendingOAuthRequest;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const configApi = useApi(configApiRef);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [blocked, setBlocked] = useState<PopupBlockedError>();

  const run = async (login: () => Promise<unknown>) => {
    setBusy(true);
    setPending(true);
    setError(undefined);
    setBlocked(undefined);
    try {
      await login();
    } catch (e) {
      if (isPopupBlockedError(e)) {
        setBlocked(e);
      } else {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setPending(false);
      setBusy(false);
    }
  };

  const { title } = request.provider;
  const message: ReactNode =
    (request.provider as { message?: ReactNode }).message ??
    `Sign-in to allow ${configApi.getString('app.title')} access to ${title} APIs and identities.`;

  return (
    <Flex direction="column" gap="3">
      <Flex align="center" gap="3">
        {providerIcon(request.provider.icon)}
        <Flex direction="column" gap="1" style={{ flex: 1, minWidth: 0 }}>
          <Text variant="body-medium" weight="bold">
            {title}
          </Text>
          <Text variant="body-small" color="secondary">
            {message}
          </Text>
          {error && (
            <Text variant="body-small" color="danger" role="alert">
              {error}
            </Text>
          )}
        </Flex>
        {!blocked && (
          <Button
            variant="primary"
            isDisabled={busy}
            isPending={pending}
            onPress={() => run(() => request.trigger())}
          >
            Log in
          </Button>
        )}
      </Flex>
      {blocked && (
        <Alert
          status="warning"
          role="alert"
          title="Your browser blocked the sign-in window."
          description="Allow pop-ups for this site in your browser, then try again. Or continue in this tab: the page reloads, and unsaved changes on it are lost."
          customActions={
            <Flex gap="2">
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() => run(() => blocked.continueInThisTab())}
              >
                Continue in this tab
              </Button>
              <Button
                variant="primary"
                isDisabled={busy}
                onPress={() => run(() => request.trigger())}
              >
                Try again
              </Button>
            </Flex>
          }
        />
      )}
    </Flex>
  );
}
