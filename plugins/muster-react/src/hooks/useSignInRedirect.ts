import { useState } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { externalUrlConsentApiRef } from '@giantswarm/backstage-plugin-ui-react';
import {
  LastSignInAttempt,
  withPostLoginRedirect,
} from '../lib/signInRedirect';

export type SignInRedirectOptions = {
  /** muster's sign-in start, when the refused request carried it. */
  signInUrl: string | undefined;
  /** Reads the connection again when it did not. */
  getConnection: () => Promise<{ connected: boolean; authUrl?: string }>;
  /** Called when that read finds the person signed in already. */
  onConnected: () => Promise<void> | void;
  /** The `sessionStorage` key of this page's {@link LastSignInAttempt}. */
  storageKey: string;
  /** Who asks, as the consent dialog names it. */
  requester: string;
  /** Why, as the consent dialog quotes it. */
  message: string;
};

export type SignInRedirect = {
  /**
   * `asking`: the sign-in page is looked up or put to the person; `leaving`:
   * they agreed and the browser goes there; `unavailable`: muster offered no
   * sign-in page.
   */
  status: 'idle' | 'asking' | 'leaving' | 'unavailable';
  /** The page was opened just after a sign-in here: it brought no grant. */
  returnedWithoutGrant: boolean;
  signIn: () => Promise<void>;
};

/**
 * Sign-in to an MCP server on muster's page, in this tab: asks the person in
 * the external URL consent dialog, then replaces the current page, which
 * muster returns to. For a page that can show nothing before the sign-in;
 * `useServerSignIn` signs in beside a page that stays open.
 */
export function useSignInRedirect({
  signInUrl,
  getConnection,
  onConnected,
  storageKey,
  requester,
  message,
}: SignInRedirectOptions): SignInRedirect {
  const consentApi = useApi(externalUrlConsentApiRef);
  const [returnedWithoutGrant] = useState(() =>
    new LastSignInAttempt(storageKey).isRecent(),
  );
  const [status, setStatus] = useState<SignInRedirect['status']>('idle');

  const signIn = async () => {
    setStatus('asking');
    let url = signInUrl;
    if (!url) {
      const connection = await getConnection().catch(() => undefined);
      if (connection?.connected) {
        await onConnected();
        return;
      }
      url = connection?.authUrl;
    }
    if (!url) {
      setStatus('unavailable');
      return;
    }
    const answer = await consentApi.open({
      url: withPostLoginRedirect(url, window.location.href),
      requester,
      message,
      target: 'page',
    });
    if (answer === 'accept') {
      new LastSignInAttempt(storageKey).record();
    }
    setStatus(answer === 'accept' ? 'leaving' : 'idle');
  };

  return { status, returnedWithoutGrant, signIn };
}
