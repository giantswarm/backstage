/**
 * Drops `viewport-fit=cover` from the viewport meta (public/index.html) on
 * Android, before the app renders. iOS keeps it: it is what lets the page
 * run under the notch and the home indicator, with the safe-area insets
 * keeping content clear of both.
 *
 * On Android, `cover` opts Chrome into drawing under the system bars, and
 * where Android does not report the navigation bar as an inset (Android 10
 * with three-button navigation, measured: every inset 0) the page runs
 * under the buttons with nothing to keep it clear. Without `cover` Chrome
 * keeps the page above them, and the shell's inset arithmetic falls back to
 * plain heights.
 *
 * The keyboard is index.html's `interactive-widget=resizes-content`, not
 * this: without it, Chrome on Android stops the page about one navigation
 * bar short of the keyboard, `cover` or not.
 */
export function dropEdgeToEdgeOnAndroid(
  doc: Document = document,
  userAgent: string = typeof navigator === 'undefined'
    ? ''
    : navigator.userAgent,
): void {
  if (!/Android/i.test(userAgent)) {
    return;
  }
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!meta) {
    return;
  }
  const content = meta.content
    .split(',')
    .map(part => part.trim())
    .filter(part => part && !/^viewport-fit\s*=/i.test(part))
    .join(', ');
  if (content !== meta.content) {
    meta.content = content;
  }
}
