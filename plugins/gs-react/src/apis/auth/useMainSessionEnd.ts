import { useCallback, useSyncExternalStore } from 'react';
import { useApiHolder } from '@backstage/core-plugin-api';
import { gsAuthProvidersApiRef } from './authApi';
import type { MainSessionEndReason } from './authApi';

/**
 * Why the portal's main session ended while the page was open, until the
 * person signs in again; undefined while it holds, and where the app has no
 * {@link gsAuthProvidersApiRef}.
 */
export function useMainSessionEnd(): MainSessionEndReason | undefined {
  const sessionEnd = useApiHolder()
    .get(gsAuthProvidersApiRef)
    ?.getMainSessionEnd?.();
  const subscribe = useCallback(
    (listener: () => void) =>
      sessionEnd ? sessionEnd.subscribe(listener) : () => {},
    [sessionEnd],
  );
  const read = () => sessionEnd?.reason();
  return useSyncExternalStore(subscribe, read, read);
}
