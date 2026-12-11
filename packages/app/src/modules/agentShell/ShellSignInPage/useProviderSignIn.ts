import { useCallback, useLayoutEffect, useState } from 'react';
import { UserIdentity } from '@backstage/core-components';
import {
  type ApiRef,
  type BackstageIdentityApi,
  type IdentityApi,
  type ProfileInfo,
  type ProfileInfoApi,
  type SessionApi,
  useAnalytics,
  useApiHolder,
} from '@backstage/core-plugin-api';
import { useSearchParams } from 'react-router-dom';
import { reloadPage } from './reloadPage';

/**
 * Where upstream's `SignInPage` remembers the provider the person last signed
 * in with. Shared with it on purpose: a session started on either page is
 * picked up silently by the other, so a deployment switching the Agent
 * Platform on or off signs nobody out.
 */
export const PROVIDER_STORAGE_KEY = '@backstage/core:SignInPage:provider';

/**
 * One sign-in option: the `SignInPage` provider shape, its message optional.
 */
export interface ShellSignInProvider {
  id: string;
  title: string;
  message?: string;
  apiRef: ApiRef<ProfileInfoApi & BackstageIdentityApi & SessionApi>;
}

type AuthApi = ProfileInfoApi & BackstageIdentityApi & SessionApi;

function readStoredProviderId(): string | null {
  try {
    return localStorage.getItem(PROVIDER_STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * The profile of the person signed in with the remembered provider, kept so a
 * portal drawn before their session is confirmed greets them by name. Goes
 * whenever the provider is forgotten, on sign-out included.
 */
export const PROFILE_STORAGE_KEY = 'agent-shell:profile';

function readStoredProfile(): ProfileInfo | undefined {
  try {
    const stored = localStorage.getItem(PROFILE_STORAGE_KEY);
    return stored ? (JSON.parse(stored) as ProfileInfo) : undefined;
  } catch {
    return undefined;
  }
}

function writeStoredProfile(profile: ProfileInfo) {
  try {
    localStorage.setItem(
      PROFILE_STORAGE_KEY,
      JSON.stringify({
        displayName: profile.displayName,
        email: profile.email,
        picture: profile.picture,
      }),
    );
  } catch {
    // Storage blocked: the next early greeting waits for the session.
  }
}

function writeStoredProviderId(id: string | undefined) {
  try {
    if (id) {
      localStorage.setItem(PROVIDER_STORAGE_KEY, id);
    } else {
      localStorage.removeItem(PROVIDER_STORAGE_KEY);
      localStorage.removeItem(PROFILE_STORAGE_KEY);
    }
  } catch {
    // Storage blocked: sign-in still works, it just is not remembered.
  }
}

/**
 * Set before the page reloads because a session restored optimistically
 * turned out to be gone; the next load waits for the restore instead, once.
 */
const RESTORE_FAILED_KEY = 'agent-shell:session-restore-failed';

/** Whether the mark could be set. */
function setRestoreFailedMark(): boolean {
  try {
    sessionStorage.setItem(RESTORE_FAILED_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/** Whether the last optimistic restore failed; reading it clears it. */
function takeRestoreFailedMark(): boolean {
  try {
    const failed = sessionStorage.getItem(RESTORE_FAILED_KEY) !== null;
    sessionStorage.removeItem(RESTORE_FAILED_KEY);
    return failed;
  } catch {
    return false;
  }
}

/**
 * An identity whose every call waits for `ready`, except the profile, which
 * `profile` answers at once when given. Should `ready` fail, `onFailure` runs
 * once and the calls never settle: the page is being replaced, and nothing
 * should act on a missing identity meanwhile.
 */
export function deferredIdentity(
  ready: Promise<IdentityApi>,
  onFailure: () => void,
  profile?: ProfileInfo,
): IdentityApi {
  const settled = ready.catch(() => {
    onFailure();
    return new Promise<IdentityApi>(() => {});
  });
  return {
    getProfileInfo: () =>
      profile
        ? Promise.resolve(profile)
        : settled.then(i => i.getProfileInfo()),
    getBackstageIdentity: () => settled.then(i => i.getBackstageIdentity()),
    getCredentials: () => settled.then(i => i.getCredentials()),
    signOut: () => settled.then(i => i.signOut()),
  };
}

async function toIdentity(
  authApi: AuthApi,
  identity: Awaited<ReturnType<AuthApi['getBackstageIdentity']>>,
) {
  if (!identity) {
    return undefined;
  }
  const profile = await authApi.getProfile();
  if (profile) {
    writeStoredProfile(profile);
  }
  return UserIdentity.create({
    identity: identity.identity,
    profile,
    authApi,
  });
}

export interface ProviderSignIn {
  /** True while a remembered session is being looked up silently. */
  loading: boolean;
  /** The provider whose sign-in popup is open, if any. */
  pendingId?: string;
  /** Why the last sign-in did not complete. */
  error?: Error;
  signIn(provider: ShellSignInProvider): void;
}

/**
 * The sign-in behaviour of upstream's multi-provider `SignInPage`
 * (`@backstage/core-components`), for a page drawn in the shell's style:
 *
 * - on mount, the provider remembered from the last sign-in is asked for an
 *   existing session without a popup; found, the person is signed in
 *   silently, otherwise the options are shown;
 * - choosing an option remembers it and opens that provider's popup;
 * - signing out forgets the remembered provider;
 * - the `signIn`/`signOut` analytics events are the upstream ones.
 *
 * Unlike upstream, a failed sign-in (or an `?error=` the auth backend
 * redirected back with) is shown on the page instead of in a toast.
 */
export function useProviderSignIn(
  providers: ShellSignInProvider[],
  onSignInSuccess: (identityApi: IdentityApi) => void,
): ProviderSignIn {
  const apis = useApiHolder();
  const analytics = useAnalytics();
  const [searchParams] = useSearchParams();
  const errorParam = searchParams.get('error');
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState<string>();
  const [error, setError] = useState<Error | undefined>(() =>
    errorParam ? new Error(errorParam) : undefined,
  );

  const succeed = useCallback(
    (identityApi: IdentityApi) => {
      onSignInSuccess({
        getProfileInfo: () => identityApi.getProfileInfo(),
        getBackstageIdentity: () => identityApi.getBackstageIdentity(),
        getCredentials: () => identityApi.getCredentials(),
        signOut: async () => {
          writeStoredProviderId(undefined);
          await identityApi.signOut();
          analytics.captureEvent('signOut', 'success');
        },
      });
      analytics.captureEvent('signIn', 'success');
    },
    [onSignInSuccess, analytics],
  );

  useLayoutEffect(() => {
    if (!loading) {
      return undefined;
    }
    const provider = providers.find(p => p.id === readStoredProviderId());
    const authApi = provider && apis.get(provider.apiRef);
    if (!authApi) {
      setLoading(false);
      return undefined;
    }
    const restoring = authApi
      .getBackstageIdentity({ optional: true })
      .then(identity => toIdentity(authApi, identity));

    // A remembered session is nearly always still there, and asking for it
    // takes the auth backend a second or more. The portal is drawn at once
    // and every call it makes waits for the session; a session that turns
    // out to be gone reloads the page once, into the wait below, so the
    // sign-in page shows with its reason (giantswarm/giantswarm#39763).
    const restoreFailedBefore = takeRestoreFailedMark();
    if (!errorParam && !restoreFailedBefore) {
      succeed(
        deferredIdentity(
          restoring.then(identityApi => {
            if (!identityApi) {
              throw new Error('The remembered session is gone');
            }
            return identityApi;
          }),
          () => {
            // Without the mark the next load would restore optimistically
            // again, and reload again: forget the provider instead, so it
            // shows the sign-in page.
            if (!setRestoreFailedMark()) {
              writeStoredProviderId(undefined);
            }
            reloadPage();
          },
          readStoredProfile(),
        ),
      );
      return undefined;
    }

    let cancelled = false;
    restoring
      .then(identityApi => {
        if (cancelled) {
          writeStoredProviderId(undefined);
          return;
        }
        if (identityApi) {
          succeed(identityApi);
        } else {
          setLoading(false);
        }
      })
      .catch((e: Error) => {
        writeStoredProviderId(undefined);
        if (!cancelled) {
          setError(e);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [loading, providers, apis, succeed, errorParam]);

  const signIn = useCallback(
    async (provider: ShellSignInProvider) => {
      const authApi = apis.get(provider.apiRef);
      setError(undefined);
      setPendingId(provider.id);
      writeStoredProviderId(provider.id);
      try {
        if (!authApi) {
          throw new Error(`The ${provider.title} sign-in is not available`);
        }
        const identityApi = await toIdentity(
          authApi,
          await authApi.getBackstageIdentity({ instantPopup: true }),
        );
        if (!identityApi) {
          throw new Error(
            `The ${provider.title} provider is not configured to support sign-in`,
          );
        }
        succeed(identityApi);
      } catch (e) {
        writeStoredProviderId(undefined);
        setError(e as Error);
        setPendingId(undefined);
      }
    },
    [apis, succeed],
  );

  return { loading, pendingId, error, signIn };
}
