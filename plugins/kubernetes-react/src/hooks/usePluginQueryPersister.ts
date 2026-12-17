import { useMemo } from 'react';
import { identityApiRef, useApiHolder } from '@backstage/core-plugin-api';
import {
  createPluginQueryPersister,
  type PluginQueryPersisterOptions,
} from './utils/queryPersister';

/**
 * Binds a plugin's persisted query cache to the signed-in user entity reference.
 */
export function usePluginQueryPersister({
  key,
  storage,
  throttleTime,
  maxChars,
  shouldRestoreQueryKey,
}: Omit<PluginQueryPersisterOptions, 'getUserEntityRef'>) {
  const identityApi = useApiHolder().get(identityApiRef);
  return useMemo(
    () =>
      createPluginQueryPersister({
        key,
        storage,
        throttleTime,
        maxChars,
        shouldRestoreQueryKey,
        getUserEntityRef: async () =>
          (await identityApi?.getBackstageIdentity())?.userEntityRef,
      }),
    [identityApi, key, storage, throttleTime, maxChars, shouldRestoreQueryKey],
  );
}
