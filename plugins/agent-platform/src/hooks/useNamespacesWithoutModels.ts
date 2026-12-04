import { useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';

import { musterAgentManagerModelConfigsQueryKey } from '../lib/queryKeys';
import { useAgentManagerClient } from './useAgentManager';

/**
 * Which of `namespaces` on `installation` hold no ModelConfig yet, as
 * agent-manager lists them (`list_model_configs`, the same reads as
 * `useAgentManagerModelConfigs`): an agent there has no model to run
 * on. A namespace whose read is out or failed is not among them: the form
 * reads its models again, and says so there.
 */
export function useNamespacesWithoutModels(
  installation: string | undefined,
  namespaces: readonly string[],
): ReadonlySet<string> {
  const client = useAgentManagerClient(installation);
  const reads = useQueries({
    queries: namespaces.map(namespace => ({
      queryKey: musterAgentManagerModelConfigsQueryKey(
        installation ?? '',
        namespace,
      ),
      enabled: Boolean(client),
      queryFn: () => client!.listModelConfigs(namespace),
      retry: false,
      staleTime: 60_000,
    })),
  });
  const key = namespaces
    .filter((_namespace, index) => reads[index]?.data?.length === 0)
    .join('\n');
  return useMemo(() => new Set(key ? key.split('\n') : []), [key]);
}
