import { onFixtureScenarioReset } from './scenarios';

/**
 * How long a deleted cluster's uninstall takes in fixture mode: helm-controller
 * removes a small cluster in about five minutes, shortened so its end shows
 * while the page is open.
 */
export const FIXTURE_CLUSTER_UNINSTALL_MS = 30_000;

/** Where a cluster deleted in this session is: being removed, or gone. */
export type FixtureClusterDeletion =
  { state: 'deleting'; requestedAt: string } | { state: 'gone' };

/** When each cluster's deletion was requested, by `<installation>/<name>`. */
const requested = new Map<string, number>();
onFixtureScenarioReset(() => requested.clear());

const keyOf = (installation: string, name: string) => `${installation}/${name}`;

/**
 * Records that a cluster of the data set is being deleted, as cluster-manager's
 * `delete_cluster` does by deleting its HelmRelease: the fixture Kubernetes API
 * serves it as being deleted, then, after {@link FIXTURE_CLUSTER_UNINSTALL_MS},
 * no more. A second request keeps the first one's time.
 */
export function requestFixtureClusterDeletion(
  installation: string,
  name: string,
  now: number = Date.now(),
): void {
  const key = keyOf(installation, name);
  if (!requested.has(key)) {
    requested.set(key, now);
  }
}

/** The deletion of a cluster requested in this session; undefined for one not deleted. */
export function fixtureClusterDeletionOf(
  installation: string,
  name: string,
  now: number = Date.now(),
): FixtureClusterDeletion | undefined {
  const at = requested.get(keyOf(installation, name));
  if (at === undefined) {
    return undefined;
  }
  return now - at >= FIXTURE_CLUSTER_UNINSTALL_MS
    ? { state: 'gone' }
    : { state: 'deleting', requestedAt: new Date(at).toISOString() };
}

/**
 * The deletions of an installation's clusters as one string, which changes
 * whenever one starts or ends: what a cache of its objects is keyed by.
 */
export function fixtureClusterDeletionsKey(
  installation: string,
  now: number = Date.now(),
): string {
  return [...requested.keys()]
    .filter(key => key.startsWith(`${installation}/`))
    .sort()
    .map(key => {
      const name = key.slice(installation.length + 1);
      return `${name}:${fixtureClusterDeletionOf(installation, name, now)?.state}`;
    })
    .join(',');
}
