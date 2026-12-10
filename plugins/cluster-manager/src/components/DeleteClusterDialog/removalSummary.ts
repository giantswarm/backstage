import type {
  ClusterWriteResult,
  ManagedCluster,
  ObjectAction,
} from '../../lib/clusterManager';

/** One object a deletion removes, and how. */
export type RemovalItem = {
  kind: string;
  namespace: string;
  name: string;
  /**
   * `now`: `delete_cluster` deletes it itself; `uninstall`: a release that
   * goes with the cluster's uninstall (`withCluster`).
   */
  how: 'now' | 'uninstall';
};

/** The objects of one kind a deletion removes. */
export type RemovalGroup = {
  kind: string;
  items: RemovalItem[];
};

/** What a `delete_cluster` dry run removes, counted for the person. */
export type RemovalSummary = {
  /** The GPU node pools cluster-manager added (`list_clusters` `poolReleases`). */
  nodePools: string[];
  /** The GPU operator and model serving releases cluster-manager added. */
  serving: string[];
  /** Every other release that goes with the cluster: its default apps. */
  apps: string[];
  /** The models served on the cluster. */
  models: string[];
  /** Every object, by kind: the most first, then by kind. */
  groups: RemovalGroup[];
};

/** `org-acme/dev01-coredns` → `{ namespace: 'org-acme', name: 'dev01-coredns' }`. */
function splitName(qualified: string): { namespace: string; name: string } {
  const slash = qualified.indexOf('/');
  return slash < 0
    ? { namespace: '', name: qualified }
    : {
        namespace: qualified.slice(0, slash),
        name: qualified.slice(slash + 1),
      };
}

/** The release names cluster-manager added to the cluster, by what they are. */
function addedReleases(managed: ManagedCluster | undefined): {
  nodePools: Set<string>;
  serving: Set<string>;
} {
  const serving = managed?.serving.readiness;
  return {
    nodePools: new Set(managed?.poolReleases.map(p => p.name) ?? []),
    serving: new Set(
      [
        managed?.gpuOperator.readiness?.release?.name,
        serving?.release?.name,
        ...(serving?.children ?? []).map(child => child.name),
      ].filter((name): name is string => Boolean(name)),
    ),
  };
}

/**
 * What a `delete_cluster` dry run removes, counted and grouped: the releases
 * that go with the cluster (`withCluster`) told apart by what cluster-manager
 * added to it (`managed`, its `list_clusters` entry, where it was read), and
 * every object, the ones it deletes itself and the releases, by kind.
 */
export function summarizeRemoval(
  result: Pick<ClusterWriteResult, 'objects' | 'withCluster' | 'models'>,
  managed?: ManagedCluster,
): RemovalSummary {
  const added = addedReleases(managed);
  const nodePools: string[] = [];
  const serving: string[] = [];
  const apps: string[] = [];
  const withCluster = (result.withCluster ?? []).map(splitName);
  for (const { name } of withCluster) {
    if (added.nodePools.has(name)) {
      nodePools.push(name);
    } else if (added.serving.has(name)) {
      serving.push(name);
    } else {
      apps.push(name);
    }
  }

  const items: RemovalItem[] = [
    ...result.objects.map((object: ObjectAction): RemovalItem => ({
      kind: object.kind,
      namespace: object.namespace,
      name: object.name,
      how: 'now',
    })),
    ...withCluster.map(({ namespace, name }): RemovalItem => ({
      kind: 'HelmRelease',
      namespace,
      name,
      how: 'uninstall',
    })),
  ];
  const byKind = new Map<string, RemovalItem[]>();
  for (const item of items) {
    byKind.set(item.kind, [...(byKind.get(item.kind) ?? []), item]);
  }
  const groups = [...byKind.entries()]
    .map(([kind, ofKind]) => ({ kind, items: ofKind }))
    .sort(
      (a, b) => b.items.length - a.items.length || a.kind.localeCompare(b.kind),
    );

  return { nodePools, serving, apps, models: result.models ?? [], groups };
}
