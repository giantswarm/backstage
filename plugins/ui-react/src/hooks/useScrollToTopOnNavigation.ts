import { useEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/**
 * Marks the element of a page that places its own opening scroll position
 * (a conversation that opens at its newest turn): spread on that element,
 * and `useScrollToTopOnNavigation` leaves a page that holds it where the
 * page puts it. Set it on the element whose rendering triggers the page's
 * own scroll, so the two can't disagree.
 */
export const ownScrollPositionProps = {
  'data-own-scroll-position': '',
} as const;

/**
 * Scrolls the window to the top whenever a link or a redirect changes the
 * pathname. react-router keeps the scroll position across client-side
 * navigation, so a link from far down a list would otherwise open the next
 * page mid-way. A change of the query string alone (a filter, a drawer) keeps
 * the position, and so does Back or Forward: there the browser restores where
 * the person was. A page that places its own opening position says so with
 * {@link ownScrollPositionProps}; the check reads the committed page, so it
 * doesn't depend on which effect runs first.
 *
 * The Agent Platform shell calls it once for all its pages (`ShellMain`).
 * Elsewhere, call it once, in the router of a section whose pages link to
 * each other.
 */
export function useScrollToTopOnNavigation() {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  useEffect(() => {
    if (
      navigationType !== 'POP' &&
      !document.querySelector('[data-own-scroll-position]')
    ) {
      window.scrollTo(0, 0);
    }
    // The pathname alone decides; the type is read for the change it caused.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
}
