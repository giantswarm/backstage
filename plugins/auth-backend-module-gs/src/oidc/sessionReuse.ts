import { createHash } from 'node:crypto';
import type {
  OAuthAuthenticator,
  OAuthAuthenticatorResult,
} from '@backstage/plugin-auth-node';

/**
 * A refresh answered again while its tokens have at least this long left.
 * Dex issues ID tokens for 30 minutes, so a reload up to 20 minutes after the
 * last refresh gets the same tokens back.
 */
export const DEFAULT_MIN_REMAINING_SECONDS = 10 * 60;

const DEFAULT_MAX_ENTRIES = 10_000;

type Entry<TProfile> = {
  result: OAuthAuthenticatorResult<TProfile>;
  expiresAtMs: number;
};

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** The `exp` claim of a JWT, in milliseconds; undefined when unreadable. */
function jwtExpiryMs(token: string | undefined): number | undefined {
  const payload = token?.split('.')[1];
  if (!payload) {
    return undefined;
  }
  try {
    const { exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return typeof exp === 'number' ? exp * 1000 : undefined;
  } catch {
    return undefined;
  }
}

/**
 * When the session's tokens stop being usable: the earlier of the ID token's
 * `exp` and the access token's `expires_in`.
 */
function sessionExpiryMs(
  session: OAuthAuthenticatorResult<unknown>['session'],
  issuedAtMs: number,
): number | undefined {
  const candidates = [
    jwtExpiryMs(session.idToken),
    session.expiresInSeconds === undefined
      ? undefined
      : issuedAtMs + session.expiresInSeconds * 1000,
  ].filter((value): value is number => value !== undefined);
  return candidates.length > 0 ? Math.min(...candidates) : undefined;
}

/**
 * `authenticator` answering a refresh with the session the previous one
 * returned while its tokens still have `minRemainingSeconds` left, instead of
 * asking the issuer again: the client-side token reuse of golang.org/x/oauth2's
 * `ReuseTokenSource`. Behind Dex, every refresh re-reads the person from the
 * upstream connector (GitHub: about 1.3 s of API calls), and the portal
 * refreshes on every page load.
 *
 * - The issuer's view of the person (organization, teams) is therefore as old
 *   as the kept session, never older than its ID token's own `exp`.
 * - A refresh asking for scopes the session was not granted
 *   (`scopeAlreadyGranted === false`) always goes to `authenticator`, which
 *   decides whether it may widen the grant.
 *
 * - An answer is kept under the hash of the refresh token it returned, the
 *   one the browser presents next, and the scope it was asked with. Tokens
 *   stay in this process's memory and are never handed to anyone but the
 *   holder of that refresh token.
 * - A reused answer reports the time its tokens have left, so the frontend
 *   refreshes again before they expire. No token is used past its own expiry.
 * - Concurrent refreshes with the same token share one issuer call.
 * - Logging out forgets the answers kept for the session's refresh token.
 */
export function reuseUnexpiredSession<TContext, TProfile>(
  authenticator: OAuthAuthenticator<TContext, TProfile>,
  options: {
    minRemainingSeconds?: number;
    maxEntries?: number;
    now?: () => number;
  } = {},
): OAuthAuthenticator<TContext, TProfile> {
  const minRemainingMs =
    (options.minRemainingSeconds ?? DEFAULT_MIN_REMAINING_SECONDS) * 1000;
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const now = options.now ?? Date.now;

  const entries = new Map<string, Map<string, Entry<TProfile>>>();
  const inFlight = new Map<
    string,
    Promise<OAuthAuthenticatorResult<TProfile>>
  >();

  const prune = (at: number) => {
    for (const [tokenHash, byScope] of entries) {
      for (const [scope, entry] of byScope) {
        if (entry.expiresAtMs - at < minRemainingMs) {
          byScope.delete(scope);
        }
      }
      if (byScope.size === 0) {
        entries.delete(tokenHash);
      }
    }
    while (entries.size > maxEntries) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      entries.delete(oldest);
    }
  };

  const remember = (
    tokenHash: string,
    scope: string,
    result: OAuthAuthenticatorResult<TProfile>,
    issuedAtMs: number,
  ) => {
    const expiresAtMs = sessionExpiryMs(result.session, issuedAtMs);
    if (expiresAtMs === undefined) {
      return;
    }
    const byScope = entries.get(tokenHash) ?? new Map();
    byScope.set(scope, { result, expiresAtMs });
    entries.delete(tokenHash);
    entries.set(tokenHash, byScope);
    prune(issuedAtMs);
  };

  return {
    ...authenticator,
    async refresh(input, ctx) {
      const tokenHash = hashToken(input.refreshToken);
      const at = now();
      const kept =
        input.scopeAlreadyGranted === false
          ? undefined
          : entries.get(tokenHash)?.get(input.scope);
      if (kept && kept.expiresAtMs - at >= minRemainingMs) {
        return {
          fullProfile: kept.result.fullProfile,
          session: {
            ...kept.result.session,
            expiresInSeconds: Math.floor((kept.expiresAtMs - at) / 1000),
            // Its lifetime counted from the kept answer no longer holds.
            refreshTokenExpiresInSeconds: undefined,
          },
        };
      }

      const flightKey = `${tokenHash}\n${input.scope}`;
      const pending = inFlight.get(flightKey);
      if (pending) {
        return pending;
      }
      const call = authenticator
        .refresh(input, ctx)
        .then(result => {
          entries.delete(tokenHash);
          remember(
            hashToken(result.session.refreshToken ?? input.refreshToken),
            input.scope,
            result,
            at,
          );
          return result;
        })
        .finally(() => inFlight.delete(flightKey));
      inFlight.set(flightKey, call);
      return call;
    },
    async logout(input, ctx) {
      if (input.refreshToken) {
        entries.delete(hashToken(input.refreshToken));
      }
      return authenticator.logout?.(input, ctx);
    },
  };
}
