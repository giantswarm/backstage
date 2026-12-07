import { useApi } from '@backstage/core-plugin-api';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { useQueries } from '@tanstack/react-query';
import {
  createSelfSubjectAccessReview,
  ModelConfig,
} from '@giantswarm/backstage-plugin-kubernetes-react';

import { useAgentManagerInfo } from './useAgentManager';
import { useOrganizationDirectory } from '../components/OrganizationDirectoryProvider';

export type ModelNamespaces = {
  /** Where the person may add a model, the platform first. */
  namespaces: string[];
  /**
   * True until every candidate on the installation is known and checked:
   * agent-manager's namespaces, which of them are Organizations', and the
   * access reviews. Until then an Organization the person administers may
   * still be missing. Other installations' reads are not waited for.
   */
  isLoading: boolean;
};

/**
 * Where the person may add a model on `installation`: the platform namespace
 * `get_info` names (`namespaces.default`), and each Organization namespace
 * agent-manager manages for them in which the cluster says they may create
 * ModelConfigs (an Organization's admins), each followed by its public
 * namespace, as `list_organizations` names it, where the cluster says the
 * same (its admins too): a model there serves the organization's public
 * agents, with the organization's own key. The platform namespace stays
 * offered while its review is out or failed: the apiserver still decides on
 * the write. Without `get_info`, no platform namespace is offered.
 */
export function useModelNamespaces(
  installation: string | undefined,
): ModelNamespaces {
  const kubernetesApi = useApi(kubernetesApiRef);
  const { info, isLoading: isLoadingInfo } = useAgentManagerInfo(installation);
  // The organization namespaces among them, as agent-manager names them.
  const { directory, isLoadingOf, organizationsOf } =
    useOrganizationDirectory();
  const organizations = (info?.namespaces?.managed ?? []).filter(namespace =>
    directory.has(namespace),
  );
  const listing = installation ? organizationsOf(installation) : undefined;
  const publicNamespaceOf = (namespace: string) =>
    listing?.organizations.find(
      organization => organization.namespace === namespace,
    )?.publicNamespace;
  const platform = info?.namespaces?.default || undefined;
  const candidates = [
    ...(platform ? [platform] : []),
    ...organizations.flatMap(namespace => {
      const publicNamespace = publicNamespaceOf(namespace);
      return publicNamespace ? [namespace, publicNamespace] : [namespace];
    }),
  ];

  const reviews = useQueries({
    queries: candidates.map(namespace => ({
      queryKey: [
        'agent-platform',
        'model-namespace-access',
        installation ?? '',
        namespace,
      ],
      enabled: Boolean(installation),
      staleTime: 60_000,
      retry: false,
      queryFn: () =>
        createSelfSubjectAccessReview({
          kubernetesApi,
          cluster: installation!,
          resourceAttributes: {
            group: ModelConfig.group,
            resource: ModelConfig.plural,
            namespace,
            verb: 'create',
          },
        }),
    })),
  });

  const namespaces = candidates.filter((namespace, index) => {
    const review = reviews[index];
    if (namespace === platform) {
      return review.data !== false;
    }
    return review.data === true;
  });

  return {
    namespaces,
    isLoading:
      installation !== undefined &&
      (isLoadingInfo ||
        isLoadingOf(installation) ||
        reviews.some(review => review.isPending)),
  };
}
