/**
 * Drops `viewport-fit=cover` from the viewport meta (public/index.html) on
 * Android, before the app renders. iOS keeps it: it is what lets the page
 * run under the notch and the home indicator, with the safe-area insets
 * keeping content clear of both.
 *
 * On Android, `cover` opts Chrome into edge-to-edge drawing under the
 * system bars. With the keyboard up, Chrome then leaves a blank strip about
 * as tall as the navigation bar between the page and the keyboard, under the
 * phone's bottom bar or the session composer alike. Without `cover` Chrome
 * keeps the page above its own bottom bar, every safe-area inset is 0, and
 * the shell's inset arithmetic falls back to plain heights.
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
