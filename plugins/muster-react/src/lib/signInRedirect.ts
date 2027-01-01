/** A sign-in attempt younger than this is recent. */
const RECENT_MS = 2 * 60_000;

/**
 * muster's sign-in start (`/oauth/proxy/start?state=…`) with `redirect` set to
 * the page muster sends the browser to once the sign-in is done. muster
 * accepts it only when `postLoginRedirectAllowlist` does, and appends
 * `server=<name>` on the way back.
 */
export function withPostLoginRedirect(
  signInUrl: string,
  returnTo: string,
): string {
  const url = new URL(signInUrl);
  url.searchParams.set('redirect', returnTo);
  return url.toString();
}

function sessionStorageOrNone(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

/**
 * When this tab last tried to sign in through muster, so that a sign-in that
 * came back without a grant is not repeated in a loop. Kept in
 * `sessionStorage`; without it (blocked site data) no attempt is recent.
 */
export class LastSignInAttempt {
  constructor(
    private readonly storageKey: string,
    private readonly now: () => number = Date.now,
  ) {}

  /** Whether an attempt was recorded in the last two minutes. */
  isRecent(): boolean {
    const raw = sessionStorageOrNone()?.getItem(this.storageKey);
    const at = raw ? Number(raw) : NaN;
    return Number.isFinite(at) && this.now() - at <= RECENT_MS;
  }

  record(): void {
    sessionStorageOrNone()?.setItem(this.storageKey, String(this.now()));
  }

  clear(): void {
    sessionStorageOrNone()?.removeItem(this.storageKey);
  }
}
