import type { QueryClient } from '@tanstack/react-query';
import type { KubernetesApi } from '@backstage/plugin-kubernetes-react';
import {
  fetchResourceList,
  ModelConfig,
} from '@giantswarm/backstage-plugin-kubernetes-react';

import { markedIn } from '../lib/defaultModel';
import { musterAgentManagerModelConfigsQueryKey } from '../lib/queryKeys';

/** The models of `namespace` marked as its default, read fresh. */
export async function readDefaultMarks(
  kubernetesApi: KubernetesApi,
  installation: string,
  namespace: string,
): Promise<string[]> {
  const items = await fetchResourceList<ModelConfig['jsonData']>({
    kubernetesApi,
    cluster: installation,
    gvk: ModelConfig.getGVK(),
    namespace,
  });
  return markedIn(
    items.map(item => new ModelConfig(item, installation)),
    namespace,
  );
}

export async function invalidateModelReads(
  queryClient: QueryClient,
  installation: string,
  namespace: string,
): Promise<void> {
  const gvk = ModelConfig.getGVK();
  await Promise.all([
    ...['list', 'get'].map(operation =>
      queryClient.invalidateQueries({
        queryKey: [
          'cluster',
          installation,
          operation,
          gvk.group,
          gvk.apiVersion,
          gvk.plural,
        ].filter(Boolean),
      }),
    ),
    queryClient.invalidateQueries({
      queryKey: musterAgentManagerModelConfigsQueryKey(installation, namespace),
    }),
  ]);
}
