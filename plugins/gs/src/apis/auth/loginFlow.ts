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
