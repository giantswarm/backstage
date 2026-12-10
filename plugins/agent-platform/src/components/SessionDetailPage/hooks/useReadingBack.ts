import { useEffect, useState } from 'react';
import { SHELL_READING_BACK_ATTRIBUTE } from '@giantswarm/backstage-plugin-ui-react';

/**
 * How far above the conversation's end the reader has to scroll before the
 * page counts them as reading back (px): more than a short flick, so
 * nudging the last message into view does not fold the chrome away.
 */
export const READING_BACK_ENTER_PX = 240;

/**
 * How close to the end they have to come back for it to end (px). Well
 * below the threshold above, so the bar's 56px coming and going, which moves
 * the end by that much, cannot flip it back and forth.
 */
export const READING_BACK_LEAVE_PX = 96;

/** How far the end of the page is below the visible part (px). */
function distanceToEnd(): number {
  const root = document.scrollingElement ?? document.documentElement;
  // The visible height: on a phone the visual viewport (what is on screen
  // past the browser's toolbars) can differ from innerHeight mid-swipe.
  const visible = Math.max(
    window.innerHeight,
    window.visualViewport?.height ?? 0,
  );
  return root.scrollHeight - root.scrollTop - visible;
}

/**
 * Whether a phone's reader has scrolled back into the conversation, away
 * from its end: the conversation is what they came to read, so the page's
 * chrome gets out of the way — the shell's bottom bar steps aside
 * ({@link SHELL_READING_BACK_ATTRIBUTE} on `<html>`, agent-shell.css) and the
 * docked composer folds to its field, chip and Send (`SessionComposer`'s
 * `compact`). Both come back at the end.
 *
 * Judged when it switches on, on every scroll and on a viewport resize, never when a reply grows
 * below the visible part: that is the agent's content arriving, not the
 * reader moving (the same rule as the reading position, `useJumpToBottom`).
 * A jump to the end is a scroll and ends it.
 */
export function useReadingBack(enabled: boolean): boolean {
  const [isReadingBack, setReadingBack] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setReadingBack(false);
      return undefined;
    }
    let frame = 0;
    const measure = () => {
      frame = 0;
      const below = distanceToEnd();
      setReadingBack(was =>
        was ? below > READING_BACK_LEAVE_PX : below > READING_BACK_ENTER_PX,
      );
    };
    const onScroll = () => {
      if (!frame) {
        frame = window.requestAnimationFrame(measure);
      }
    };
    // Not the scroll alone: a phone browser's toolbar folding in or out at
    // the end of a swipe resizes the viewport without a scroll event, and a
    // momentum scroll's last position comes with `scrollend`. Missing those
    // left the bar away at the end until the next tap.
    const viewport = window.visualViewport;
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('scrollend', onScroll);
    window.addEventListener('resize', onScroll);
    window.addEventListener('touchend', onScroll, { passive: true });
    viewport?.addEventListener('resize', onScroll);
    // Once on switching on too: the page may already be far from its end
    // (the dock mounted late, a rotation into the phone layout).
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('scrollend', onScroll);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('touchend', onScroll);
      viewport?.removeEventListener('resize', onScroll);
      if (frame) {
        window.cancelAnimationFrame(frame);
      }
    };
  }, [enabled]);

  useEffect(() => {
    if (!isReadingBack) {
      return undefined;
    }
    const root = document.documentElement;
    root.setAttribute(SHELL_READING_BACK_ATTRIBUTE, '');
    return () => root.removeAttribute(SHELL_READING_BACK_ATTRIBUTE);
  }, [isReadingBack]);

  return isReadingBack;
}
