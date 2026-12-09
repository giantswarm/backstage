# @giantswarm/backstage-plugin-cluster-manager

Frontend plugin (`pluginId: cluster-manager`) for creating and deleting workload clusters and their node pools through [cluster-manager](https://github.com/giantswarm/cluster-manager)'s MCP tools, called through the installation's muster as the signed-in person.

## What it holds

- `ClusterManagerClient` and the library around cluster-manager's tools (`get_info`, `list_clusters`, `list_releases`, `create_cluster`, `delete_cluster`, `list_node_pools`, `create_node_pool`, `delete_node_pool`, `remove_model_cache`): the answers' types, their parsing, the commit outcomes.
- The react-query hooks over them (`useClusterManagerInfo`, `useManagedClusters`, `useClusterWrite`, `useNodePoolWrite`, …) and their query keys.
- The Create cluster and Delete dialogs, and the `clusters-action` extensions that put them on the gs plugin's Clusters pages (`page:gs/clusters`, inputs `listActions` and `clusterActions`). Delete is offered only for clusters `create_cluster` made.

The agent-platform plugin builds its GPU node pools and model hosting on this package.
