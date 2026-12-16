/**
 * Whether this device signs in through a full-page redirect rather than a
 * popup: phones and tablets, whose browsers block popups by default or open
 * them as tabs the page cannot follow. A desktop keeps the popup, so a
 * re-login does not reload the page and lose what is on it.
 */
export function prefersRedirectLogin(): boolean {
  const nav = navigator as Navigator & {
    userAgentData?: { mobile?: boolean };
  };
  if (nav.userAgentData?.mobile) {
    return true;
  }
  // iPadOS reports a desktop user agent; its primary pointer is still coarse.
  if (window.matchMedia?.('(pointer: coarse)').matches) {
    return true;
  }
  return /Android|iPhone|iPad|iPod|Mobi/i.test(nav.userAgent);
}

/** The error `openLoginPopup` rejects with when the browser blocks the popup. */
export function isPopupBlocked(error: unknown): boolean {
  return (error as Error | undefined)?.name === 'PopupRejectedError';
}

/**
 * Whether a login with these scopes can come back from a redirect signed in.
 * The redirect hands the page no session: the backend sets a refresh cookie,
 * and the page picks the session up through `/refresh`. The backend sets that
 * cookie only when the issuer returns a refresh token, which takes
 * `offline_access`.
 */
export function canLoginByRedirect(scopes: Set<string>): boolean {
  return scopes.has('offline_access');
}

/**
 * The browser blocked the login popup of a re-login the login dialog asked
 * for. The page may hold unsaved work, so the login does not leave it on its
 * own: the dialog offers {@link PopupBlockedError.continueInThisTab}, which
 * logs in through a redirect instead.
 *
 * Its name is upstream's `PopupRejectedError`, so code that only knows that
 * error treats it the same way.
 */
export class PopupBlockedError extends Error {
  readonly continueInThisTab: () => Promise<never>;

  constructor(continueInThisTab: () => Promise<never>) {
    super('Your browser blocked the sign-in window.');
    this.name = 'PopupRejectedError';
    this.continueInThisTab = continueInThisTab;
  }
}

export function isPopupBlockedError(
  error: unknown,
): error is PopupBlockedError {
  return (
    isPopupBlocked(error) &&
    typeof (error as Partial<PopupBlockedError>).continueInThisTab ===
      'function'
  );
}

/**
 * Why a login stopped without leaving the page: a sign-in that started
 * without a click or tap (the sign-in page loading) never redirects, and a
 * redirect the person came back from with the browser's Back button ends.
 * Named like a closed popup, which it stands for.
 */
export function loginCancelledError(message: string): Error {
  const error = new Error(message);
  error.name = 'PopupClosedError';
  return error;
}
