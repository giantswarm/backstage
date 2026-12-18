import { useMemo } from 'react';
import { useApiHolder } from '@backstage/core-plugin-api';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import { useQueries, useQuery } from '@tanstack/react-query';
import {
  fetchResourceList,
  getK8sListPath,
  useResources,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  connectorAuthName,
  connectorToolNamePrefix,
  isOrganizationServerKey,
  MCPServer,
  type ToolSummary,
  useMusterKeyedServers,
} from '@giantswarm/backstage-plugin-muster-react';
import { isAwaitingData } from '@giantswarm/backstage-plugin-ui-react';

import { connectorLabels, type ServerInfo } from '../lib/toolset';
import { publicAgentsQuery } from './publicAgentsQuery';
import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';

/**
 * The grouping's view of one MCPServer CR, named as muster names it: by the
 * muster plugin's `connectorAuthName` (its name in muster's namespace,
 * `<namespace>/<name>` in an organization's -- its tools' `server`, what
 * `server:` selects) with its tools' prefix by `connectorToolNamePrefix`.
 */
export function serverInfoOf(server: MCPServer): ServerInfo {
  const displayName = server.getDisplayNameAnnotation();
  const icon = server.getStatusIcon();
  const tags = server.getTags();
  return {
    name: connectorAuthName(server),
    family: server.getFamily(),
    group: server.getToolGroupKey(),
    toolNamePrefix: connectorToolNamePrefix(server),
    state: server.getState(),
    ...(server.getSuspended() ? { suspended: true } : {}),
    oauth: server.getAuth()?.type === 'oauth',
    signInTool:
      server.getAuth()?.type === 'oauth' && !server.isServedPerSession(),
    ...(displayName ? { displayName } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ...(icon ? { icon } : {}),
  };
}

/**
 * The connectors an agent in `tenant` may be given, their tools, and the ones
 * muster says the session must sign in to: muster's own servers, for
 * everyone, the servers of the agent's own namespace, and the servers of
 * every public namespace (`isPublicServer`, by muster's key: the
 * organization directory names a public namespace from agent-manager's
 * answers, never from its name), which every organization shares with
 * everyone. Any other namespace's servers are its agents' only, whether a
 * CR, a tool's `server` or muster's sign-in list names them. Everything when
 * no tenant is known. An organization's own RemoteMCPServers
 * (`list_organization_connectors`) are not muster servers: an agent's
 * toolset selects muster's, so they are not offered here.
 */
export function connectorsForTenant(
  servers: readonly ServerInfo[],
  tools: readonly ToolSummary[],
  tenant: string | undefined,
  serversRequiringAuth: readonly string[] = [],
  isPublicServer: (key: string) => boolean = () => false,
  connecting?: readonly string[],
): {
  servers: ServerInfo[];
  tools: ToolSummary[];
  serversRequiringAuth: string[];
  connecting?: string[];
} {
  if (!tenant) {
    return {
      servers: [...servers],
      tools: [...tools],
      serversRequiringAuth: [...serversRequiringAuth],
      ...(connecting && { connecting: [...connecting] }),
    };
  }
  const isOthersKey = (key: string) =>
    isOrganizationServerKey(key) &&
    !isPublicServer(key) &&
    !key.startsWith(`${tenant}/`);
  const othersPrefixes = servers
    .filter(server => isOthersKey(server.name))
    .map(server => `${server.toolNamePrefix}_`);
  return {
    servers: servers.filter(server => !isOthersKey(server.name)),
    tools: tools.filter(
      tool =>
        !(tool.server && isOthersKey(tool.server)) &&
        !othersPrefixes.some(prefix => tool.name.startsWith(prefix)),
    ),
    serversRequiringAuth: serversRequiringAuth.filter(
      name => !isOthersKey(name),
    ),
    ...(connecting && {
      connecting: connecting.filter(name => !isOthersKey(name)),
    }),
  };
}

export type MusterServers = {
  /** Every MCPServer CR on the installation — signed in to or not. */
  servers: ServerInfo[];
  /** The same CRs, for muster's own helpers (`serverPageResolver`). */
  resources: MCPServer[];
  /**
   * What people call each connector, by surface name ({@link connectorLabels}):
   * built once per list, for the many lookups a page makes.
   */
  labels: ReadonlyMap<string, string>;
  isLoading: boolean;
  /** True when the CRs could not be read (no muster, no access). */
  isUnavailable: boolean;
  /**
   * True when the cluster-wide list was not answered and only some
   * namespaces' servers were read: muster's own servers may be missing.
   */
  isPartial?: boolean;
};

/**
 * The MCPServer CRs of every public namespace on `installation` that
 * `list_agents` with `public: true` names, read namespace by namespace as
 * the person, while `enabled`: where the cluster-wide list was not answered,
 * as for a person whom `agent-platform:platform-user` lets list them in a
 * public namespace only. A namespace whose list is refused or fails adds
 * nothing, and says nothing: its servers are left out. The lists are one
 * person's view, so they are never persisted.
 *
 * The public namespaces are the organization directory's answer, read from
 * its query's cache and never asked here: the directory asks it where
 * agent-manager serves organizations. (Not through the directory's context:
 * the directory's notice reads this hook.)
 */
function usePublicNamespaceServers(
  installation: string | undefined,
  enabled: boolean,
): { resources: MCPServer[]; isLoading: boolean } {
  const kubernetesApi = useApiHolder().get(kubernetesApiRef);
  const musterApi = useMusterPluginApi();
  const { data: listing } = useQuery({
    ...publicAgentsQuery(musterApi, installation ?? ''),
    enabled: false,
  });
  const namespaces =
    installation && enabled && kubernetesApi
      ? (listing?.publicNamespaces ?? []).map(({ namespace }) => namespace)
      : [];
  const gvk = MCPServer.getGVK();
  const lists = useQueries({
    queries: namespaces.map(namespace => ({
      // `useListResources`' key for the same list, as the namespaced read of
      // kagent resources keys it.
      queryKey: [
        'cluster',
        installation,
        'list',
        gvk.group,
        gvk.apiVersion,
        gvk.plural,
        getK8sListPath(gvk, { namespace }),
      ],
      queryFn: () =>
        fetchResourceList({
          kubernetesApi: kubernetesApi!,
          cluster: installation!,
          gvk,
          namespace,
        }),
      retry: false,
      meta: { persist: false },
    })),
  });
  const signature = lists
    .map(list => `${list.status}:${list.fetchStatus}:${list.dataUpdatedAt}`)
    .join(',');
  return useMemo(
    () => ({
      resources: lists.flatMap(list =>
        list.isSuccess
          ? list.data.map(item => new MCPServer(item as never, installation!))
          : [],
      ),
      isLoading: lists.some(list => isAwaitingData(list)),
    }),
    // `lists` is fresh every render; key on its contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [signature, installation],
  );
}

/**
 * The MCPServer CRs of one installation, read through the Backstage
 * kubernetes proxy like the muster plugin's own servers page does — no muster
 * session needed. This is what lets the Tools step list *every* registered
 * server, not just the ones the author's session has authenticated with, and
 * what the tool-group label is read from. Where the cluster-wide list is not
 * answered (a person who may list MCPServers in some namespaces only), the
 * servers of the public namespaces are read namespace by namespace instead.
 *
 * Disabled (and empty) without an installation.
 */
export function useMusterServers(
  installation: string | undefined,
): MusterServers {
  const {
    resources: clusterWide,
    isLoading,
    errors,
  } = useResources(
    installation ? [installation] : [],
    MCPServer,
    {},
    { enabled: Boolean(installation) },
  );
  const shared = usePublicNamespaceServers(installation, errors.length > 0);
  // Each with muster's key for it, read from muster.
  const keyed = useMusterKeyedServers(clusterWide);
  // A public namespace is never muster's, so muster keys its servers
  // `<namespace>/<name>`. Keyed here, apart from the rule that finds
  // muster's namespace from the servers it names: with only public servers
  // read, a public server named like one of muster's own would pass for it.
  const resources = useMemo(
    () =>
      shared.resources.length === 0
        ? keyed
        : [
            ...keyed,
            ...shared.resources
              .filter(
                server =>
                  !clusterWide.some(
                    read =>
                      read.getNamespace() === server.getNamespace() &&
                      read.getName() === server.getName(),
                  ),
              )
              .map(server =>
                server.withMusterKey(
                  `${server.getNamespace()}/${server.getName()}`,
                ),
              ),
          ],
    [keyed, clusterWide, shared.resources],
  );

  const servers = useMemo(() => resources.map(serverInfoOf), [resources]);
  const labels = useMemo(() => connectorLabels(servers), [servers]);

  return {
    servers,
    resources,
    labels,
    isLoading: Boolean(installation) && (isLoading || shared.isLoading),
    isUnavailable: errors.length > 0 && resources.length === 0,
    isPartial: errors.length > 0 && resources.length > 0,
  };
}

/**
 * {@link useMusterServers} for several installations in one hook: each
 * installation's MCPServer CRs, read from the same cached per-installation
 * queries, for a list whose rows span installations. Keyed by installation;
 * an installation not asked for has no entry.
 */
export function useMusterServersByInstallation(
  installations: readonly string[],
): ReadonlyMap<string, MusterServers> {
  const {
    resources: crs,
    clustersData,
    errors,
    isLoading,
  } = useResources(
    [...installations],
    MCPServer,
    {},
    { enabled: installations.length > 0 },
  );
  // Each with muster's key for it, read from muster.
  const resources = useMusterKeyedServers(crs);

  return useMemo(() => {
    const byInstallation = new Map<string, MusterServers>();
    for (const installation of installations) {
      const own = resources.filter(
        resource => resource.cluster === installation,
      );
      const failed = errors.some(error => error.cluster === installation);
      const answered =
        failed || clustersData.some(data => data.cluster === installation);
      const servers = own.map(serverInfoOf);
      byInstallation.set(installation, {
        servers,
        resources: own,
        labels: connectorLabels(servers),
        isLoading: isLoading && !answered,
        isUnavailable: failed && own.length === 0,
      });
    }
    return byInstallation;
  }, [installations, resources, clustersData, errors, isLoading]);
}
