/**
 * cluster-manager, read through the person's muster session like agent-manager
 * above: what it offers (`get_info`), the installation's clusters with their
 * marks (`list_clusters`), one cluster's pools (`list_node_pools`) and the
 * create tool's schema (the curated accelerators, the arguments it takes).
 */
export function musterClusterManagerInfoQueryKey(installation: string) {
  return [
    'muster',
    'agent-platform',
    'cluster-manager-info',
    installation,
  ] as const;
}

export function musterClusterReleasesQueryKey(installation: string) {
  return [
    'muster',
    'agent-platform',
    'cluster-releases',
    installation,
  ] as const;
}

export function musterClustersQueryKey(installation: string) {
  return ['muster', 'agent-platform', 'clusters', installation] as const;
}

export function musterNodePoolsQueryKey(
  installation: string,
  cluster: string,
  namespace: string | undefined,
) {
  return [
    'muster',
    'agent-platform',
    'node-pools',
    installation,
    cluster,
    namespace ?? '',
  ] as const;
}

export function musterCreateNodePoolSchemaQueryKey(installation: string) {
  return [
    'muster',
    'agent-platform',
    'create-node-pool-schema',
    installation,
  ] as const;
}

/** `list_chart_versions` of one chart on one installation, with or without pre-releases. */
export function musterChartVersionsQueryKey(
  installation: string,
  chart: string,
  prereleases: boolean,
) {
  return [
    'muster',
    'agent-platform',
    'chart-versions',
    installation,
    chart,
    prereleases,
  ] as const;
}
