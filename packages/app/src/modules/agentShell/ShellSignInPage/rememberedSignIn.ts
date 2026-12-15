import type {
  BackstageUserIdentity,
  ProfileInfo,
} from '@backstage/core-plugin-api';

/**
 * Where the last sign-in is remembered between page loads (next to upstream's
 * remembered provider), so the app can render before the session refresh
 * answers.
 */
export const REMEMBERED_SIGN_IN_STORAGE_KEY =
  '@giantswarm/agent-shell:rememberedSignIn';

/**
 * What is kept: the provider it came from, the identity's entity refs and the
 * display profile. No token or other credential is ever written here; API
 * calls always wait for the refreshed session.
 */
export interface RememberedSignIn {
  providerId: string;
  identity: BackstageUserIdentity;
  profile: Pick<ProfileInfo, 'displayName' | 'email' | 'picture'>;
}

function isRememberedSignIn(value: unknown): value is RememberedSignIn {
  const candidate = value as Partial<RememberedSignIn> | null;
  return (
    typeof candidate?.providerId === 'string' &&
    candidate.identity?.type === 'user' &&
    typeof candidate.identity.userEntityRef === 'string' &&
    Array.isArray(candidate.identity.ownershipEntityRefs) &&
    typeof candidate.profile === 'object' &&
    candidate.profile !== null
  );
}

export function readRememberedSignIn(
  providerId: string,
): RememberedSignIn | undefined {
  try {
    const raw = localStorage.getItem(REMEMBERED_SIGN_IN_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : undefined;
    return isRememberedSignIn(parsed) && parsed.providerId === providerId
      ? parsed
      : undefined;
  } catch {
    return undefined;
  }
}

export function rememberSignIn(
  providerId: string,
  identity: BackstageUserIdentity,
  profile: ProfileInfo,
) {
  const stored: RememberedSignIn = {
    providerId,
    identity: {
      type: 'user',
      userEntityRef: identity.userEntityRef,
      ownershipEntityRefs: identity.ownershipEntityRefs,
    },
    profile: {
      displayName: profile.displayName,
      email: profile.email,
      picture: profile.picture,
    },
  };
  try {
    localStorage.setItem(
      REMEMBERED_SIGN_IN_STORAGE_KEY,
      JSON.stringify(stored),
    );
  } catch {
    // Storage blocked: the next load waits for the refresh, as without it.
  }
}

export function forgetRememberedSignIn() {
  try {
    localStorage.removeItem(REMEMBERED_SIGN_IN_STORAGE_KEY);
  } catch {
    // Storage blocked: nothing was kept.
  }
}
