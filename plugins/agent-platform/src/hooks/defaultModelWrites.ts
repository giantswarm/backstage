import type { QueryClient } from '@tanstack/react-query';
import type { KubernetesApi } from '@backstage/plugin-kubernetes-react';
import {
  fetchResourceList,
  ModelConfig,
} from '@giantswarm/backstage-plugin-kubernetes-react';

import { musterAgentManagerModelConfigsQueryKey } from '../lib/queryKeys';

/** The models of `namespace`, read fresh from the cluster as the person. */
export async function readModelConfigs(
  kubernetesApi: KubernetesApi,
  installation: string,
  namespace: string,
): Promise<ModelConfig[]> {
  const items = await fetchResourceList<ModelConfig['jsonData']>({
    kubernetesApi,
    cluster: installation,
    gvk: ModelConfig.getGVK(),
    namespace,
  });
  return items.map(item => new ModelConfig(item, installation));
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
