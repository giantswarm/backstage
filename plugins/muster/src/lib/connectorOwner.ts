import type { MCPServer } from './k8s';
import { isOrganizationServer } from './connectorKey';
import type { ServerPageRow } from './serverGrouping';

/**
 * Who a connector of the Connectors list belongs to, as its Owner filter
 * names it: the platform for muster itself, its families and the servers of
 * muster's own namespace; an organization (or another namespace) for a
 * server of any other namespace, muster's `<namespace>/<name>`.
 */

/** The label of the Owner filter, as on the Agents and Models tabs. */
export const OWNER_LABEL = 'Owner';

/** The platform as an owner, as on the Agents and Models tabs. */
export const PLATFORM_OWNER_LABEL = 'Platform';

/**
 * The platform's key among the owners: `-` is no Kubernetes name, so no
 * namespace has it (the form a connector page's address uses).
 */
export const PLATFORM_OWNER_KEY = '-';

/**
 * The query parameter that picks an owner in the Connectors list's Owner
 * filter: an organization connector's namespace, or {@link PLATFORM_OWNER_KEY}.
 */
export const CONNECTOR_OWNER_PARAM = 'owner';

/**
 * How the list names the owner of a namespace on an installation: the
 * organization's name as the person reads it, or `undefined` while that is
 * still read. Another plugin passes it (agent-platform knows the
 * organizations); without one a namespace reads as itself.
 */
export type ConnectorOwnerOf = (
  installation: string,
  namespace: string,
) => string | undefined;

/** The namespace of an organization's server, if it is one. */
function organizationNamespaceOf(server: MCPServer): string | undefined {
  return isOrganizationServer(server) ? server.getNamespace() : undefined;
}

/**
 * The owner key of a list row: the namespace of an organization's server,
 * else the platform's.
 */
export function connectorOwnerKey(row: ServerPageRow): string {
  return (
    (row.kind === 'server' ? organizationNamespaceOf(row.server) : undefined) ??
    PLATFORM_OWNER_KEY
  );
}

/**
 * What an owner key reads as under "Owner": `Platform`, or what `ownerOf`
 * names the namespace (undefined while it is read), the namespace itself
 * without `ownerOf`.
 */
export function connectorOwnerName(
  key: string,
  installation: string,
  ownerOf: ConnectorOwnerOf | undefined,
): string | undefined {
  if (key === PLATFORM_OWNER_KEY) {
    return PLATFORM_OWNER_LABEL;
  }
  return ownerOf ? ownerOf(installation, key) : key;
}

/**
 * Each owner key's option label: its name, with its key where another owner
 * reads alike (an organization's namespace and its public one), so two
 * owners never look like one. An owner not named yet reads as its key.
 */
export function connectorOwnerLabels(
  names: ReadonlyMap<string, string | undefined>,
): Map<string, string> {
  const keysByName = new Map<string, number>();
  for (const name of names.values()) {
    if (name) {
      const folded = name.toLowerCase();
      keysByName.set(folded, (keysByName.get(folded) ?? 0) + 1);
    }
  }
  const labels = new Map<string, string>();
  for (const [key, name] of names) {
    if (!name) {
      labels.set(key, key);
    } else if ((keysByName.get(name.toLowerCase()) ?? 0) > 1) {
      labels.set(key, `${name} (${key})`);
    } else {
      labels.set(key, name);
    }
  }
  return labels;
}

/** The owner a list's address picks (`?owner=`), if any. */
export function connectorOwnerOfSearch(search: string): string | undefined {
  return new URLSearchParams(search).get(CONNECTOR_OWNER_PARAM) || undefined;
}
