import { useEffect, useState } from 'react';

/** Downward scroll, without turning back, that reads as heading for the end (px). */
export const HEADING_DOWN_PX = 600;

/** Upward scroll that ends it: more than a finger's wobble (px). */
export const TURN_BACK_PX = 24;

/** Within this of the end there is nothing left to jump to (px). */
export const NEAR_END_PX = 96;

function distanceToEnd(): number {
  const root = document.scrollingElement ?? document.documentElement;
  const visible = Math.max(
    window.innerHeight,
    window.visualViewport?.height ?? 0,
  );
  return root.scrollHeight - root.scrollTop - visible;
}

/**
 * Whether a phone's reader, back in a long conversation, is scrolling down
 * steadily towards its end: {@link HEADING_DOWN_PX} down without turning
 * back by more than {@link TURN_BACK_PX}, still more than
 * {@link NEAR_END_PX} from the end. The page then offers the quiet jump to
 * the end (`JumpToBottom`'s `quiet`), so a long way back up is not a long
 * way back down. Turning back up, or reaching the end, ends it.
 */
export function useHeadingDown(enabled: boolean): boolean {
  const [isHeadingDown, setHeadingDown] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setHeadingDown(false);
      return undefined;
    }
    const root = () => document.scrollingElement ?? document.documentElement;
    let last = root().scrollTop;
    // How far down since the reader last turned back.
    let down = 0;
    // How far up since the reader last went down.
    let up = 0;
    const onScroll = () => {
      const top = root().scrollTop;
      const delta = top - last;
      last = top;
      if (delta > 0) {
        down += delta;
        up = 0;
      } else if (delta < 0) {
        up -= delta;
        if (up > TURN_BACK_PX) {
          down = 0;
        }
      }
      setHeadingDown(down >= HEADING_DOWN_PX && distanceToEnd() > NEAR_END_PX);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [enabled]);

  return isHeadingDown;
}
