import { useMemo } from 'react';
import { identityApiRef, useApi } from '@backstage/core-plugin-api';
import {
  createPluginQueryPersister,
  type PluginQueryPersisterOptions,
} from './utils/queryPersister';

/**
 * {@link createPluginQueryPersister} for the signed-in person: what a plugin
 * `QueryClientProvider` hands `PersistQueryClientProvider`.
 */
export function usePluginQueryPersister({
  key,
  storage,
  throttleTime,
  maxChars,
}: Omit<PluginQueryPersisterOptions, 'owner'>) {
  const identityApi = useApi(identityApiRef);
  return useMemo(
    () =>
      createPluginQueryPersister({
        key,
        storage,
        throttleTime,
        maxChars,
        owner: async () =>
          (await identityApi.getBackstageIdentity()).userEntityRef,
      }),
    [identityApi, key, storage, throttleTime, maxChars],
  );
}
