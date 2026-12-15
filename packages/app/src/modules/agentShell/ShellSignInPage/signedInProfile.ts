import type {
  BackstageUserIdentity,
  ProfileInfo,
} from '@backstage/core-plugin-api';

/**
 * Where the last signed-in person's display profile is kept between page
 * loads, so the app can render before the session refresh answers.
 */
export const SIGNED_IN_PROFILE_STORAGE_KEY =
  '@giantswarm/agent-shell:signedInProfile';

/**
 * What is kept: the provider it came from, the identity's entity refs and the
 * display profile. No token or other credential is ever written here; API
 * calls always wait for the refreshed session.
 */
export interface SignedInProfile {
  providerId: string;
  identity: BackstageUserIdentity;
  profile: Pick<ProfileInfo, 'displayName' | 'email' | 'picture'>;
}

function isSignedInProfile(value: unknown): value is SignedInProfile {
  const candidate = value as Partial<SignedInProfile> | null;
  return (
    typeof candidate?.providerId === 'string' &&
    candidate.identity?.type === 'user' &&
    typeof candidate.identity.userEntityRef === 'string' &&
    Array.isArray(candidate.identity.ownershipEntityRefs) &&
    typeof candidate.profile === 'object' &&
    candidate.profile !== null
  );
}

export function readSignedInProfile(
  providerId: string,
): SignedInProfile | undefined {
  try {
    const raw = localStorage.getItem(SIGNED_IN_PROFILE_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : undefined;
    return isSignedInProfile(parsed) && parsed.providerId === providerId
      ? parsed
      : undefined;
  } catch {
    return undefined;
  }
}

export function writeSignedInProfile(
  providerId: string,
  identity: BackstageUserIdentity,
  profile: ProfileInfo,
) {
  const stored: SignedInProfile = {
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
    localStorage.setItem(SIGNED_IN_PROFILE_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Storage blocked: the next load waits for the refresh, as without it.
  }
}

export function clearSignedInProfile() {
  try {
    localStorage.removeItem(SIGNED_IN_PROFILE_STORAGE_KEY);
  } catch {
    // Storage blocked: nothing was kept.
  }
}
