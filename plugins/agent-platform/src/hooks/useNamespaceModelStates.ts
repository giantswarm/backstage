import { useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';

import { useAgentManagerClient } from './useAgentManager';
import { modelConfigsQuery } from './useAgentManagerModelConfigs';

/**
 * A namespace's models as agent-manager lists them: some (`ready`), none
 * yet (`none`), the read still out (`reading`) or failed (`failed`).
 */
export type NamespaceModelState = 'ready' | 'none' | 'reading' | 'failed';

/**
 * Whether each of `namespaces` on `installation` holds a ModelConfig, as
 * agent-manager lists them (`list_model_configs`, the same reads as
 * `useAgentManagerModelConfigs`). Only `ready` is known to have a model to
 * run an agent on.
 */
export function useNamespaceModelStates(
  installation: string | undefined,
  namespaces: readonly string[],
): ReadonlyMap<string, NamespaceModelState> {
  const client = useAgentManagerClient(installation);
  const reads = useQueries({
    queries: namespaces.map(namespace =>
      modelConfigsQuery(client, installation ?? '', namespace, true),
    ),
  });
  const states = namespaces.map((namespace, index): string => {
    const read = reads[index];
    let state: NamespaceModelState = 'reading';
    if (read?.data) {
      state = read.data.modelConfigs.length > 0 ? 'ready' : 'none';
    } else if (read?.isError) {
      state = 'failed';
    }
    return `${namespace}\t${state}`;
  });
  const key = states.join('\n');
  return useMemo(
    () =>
      new Map(
        key
          ? key.split('\n').map(line => {
              const [namespace, state] = line.split('\t');
              return [namespace, state as NamespaceModelState];
            })
          : [],
      ),
    [key],
  );
}
