import { useCallback, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { liveRouterState } from '../utils/liveRouterState';

/**
 * Writes the URL's query string in a replacing navigation, so the history does
 * not fill with filter changes, that keeps the router state (see
 * `liveRouterState`).
 *
 * The rendered state is only the fallback for a router without a history
 * entry, so it is held in a ref: a navigation that carries or clears state
 * does not change the writer's identity.
 */
export function useReplaceSearchParams(): (
  update: (previous: URLSearchParams) => URLSearchParams,
) => void {
  const [, setSearchParams] = useSearchParams();
  const { state } = useLocation();
  const renderedState = useRef(state);
  renderedState.current = state;

  return useCallback(
    update =>
      setSearchParams(update, {
        replace: true,
        state: liveRouterState(renderedState.current),
      }),
    [setSearchParams],
  );
}
