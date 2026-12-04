/**
 * The Usage screen's organization scope: which organization's traffic the
 * gateway views report, and the URL parameter it travels in, so every view
 * reads the same scope and a link carries it, as the window does
 * (`usageWindow.ts`).
 *
 * The scope is a namespace, not an organization's name: the gateway labels a
 * call with the namespace its agent runs in (`agent_namespace`), and the
 * platform's namespace and any other namespace agents run in are scopes too,
 * though no organization. The UI names a namespace under the
 * label "Organization" through `tenantOf`.
 *
 * An organization's spend has two lines (giantswarm/giantswarm#39343): the
 * private one, its organization namespace, and the public one, the public
 * namespace where it shares agents with everyone on the installation. The
 * organization is the cost centre of both, so a scope that names its
 * organization namespace covers its public namespace too. Which public
 * namespace is whose comes only from `publicNamespace` of
 * `list_organizations`, beside the organization namespace it names: never
 * from the namespace's name, and never from another organization's public
 * listing, whose organization namespace the page cannot name. A namespace
 * whose organization is not known stays a namespace of its own.
 */

import type { OrganizationListing } from './organizations';

/**
 * Each organization namespace with its public namespace on one installation,
 * as `list_organizations` names both: organization namespace → public
 * namespace.
 */
export type PublicNamespaces = ReadonlyMap<string, string>;

/** No public namespace: no listing, or an agent-manager without them. */
export const NO_PUBLIC_NAMESPACES: PublicNamespaces = new Map();

/**
 * The public namespaces of the organizations `listing` names, each by its
 * organization namespace. An organization without either namespace has no
 * public line; the page then shows its namespace as before.
 */
export function publicNamespacesOf(
  listing: OrganizationListing | undefined,
): PublicNamespaces {
  const entries = (listing?.organizations ?? []).flatMap(organization =>
    organization.namespace &&
    organization.publicNamespace &&
    organization.publicNamespace !== organization.namespace
      ? [[organization.namespace, organization.publicNamespace] as const]
      : [],
  );
  return entries.length === 0 ? NO_PUBLIC_NAMESPACES : new Map(entries);
}

/**
 * The organization namespace each public namespace's spend is charged to:
 * public namespace → organization namespace.
 */
export function chargedNamespaces(
  publicNamespaces: PublicNamespaces,
): ReadonlyMap<string, string> {
  return new Map(
    [...publicNamespaces].map(([organization, publicNamespace]) => [
      publicNamespace,
      organization,
    ]),
  );
}

/** No namespace of a removed organization. */
export const NO_REMOVED_NAMESPACES: ReadonlySet<string> = new Set();

/**
 * The scope's options that are the namespace of a removed organization: a
 * namespace offered (`candidates`: the ones the gateway's usage names, and
 * the selection) that the cluster no longer has (`present`: the namespaces
 * kube-state-metrics reports now) and that nothing else names as current
 * (`isCurrent`: the platform's, an organization namespace or public
 * namespace `list_organizations` names, one an agent runs in). Its spend
 * stays reachable: it is still an option, marked.
 *
 * None while `present` is not known (still read, failed, or Mimir off), and
 * none when `present` names neither a candidate nor a namespace known as
 * current: an exporter that reports nothing, or another cluster's
 * namespaces, removes no organization.
 */
export function removedNamespacesOf(
  candidates: Iterable<string>,
  present: ReadonlySet<string> | undefined,
  isCurrent: (namespace: string) => boolean,
): ReadonlySet<string> {
  const namespaces = [...new Set(candidates)];
  if (
    !present ||
    !(
      namespaces.some(namespace => present.has(namespace)) ||
      [...present].some(isCurrent)
    )
  ) {
    return NO_REMOVED_NAMESPACES;
  }
  return new Set(
    namespaces.filter(
      namespace => !present.has(namespace) && !isCurrent(namespace),
    ),
  );
}

/** An organization's two lines of spend, by their namespaces. */
export type UsageLineNamespaces = {
  /** The organization namespace: its private line. */
  private: string;
  /** The public namespace: its public line. */
  public: string;
};

/**
 * The two lines of the scope `namespace`, when it is an organization
 * namespace with a public namespace; `undefined` for every other scope,
 * which covers its namespace alone.
 */
export function usageLinesOf(
  namespace: string | undefined,
  publicNamespaces: PublicNamespaces,
): UsageLineNamespaces | undefined {
  const publicNamespace = namespace
    ? publicNamespaces.get(namespace)
    : undefined;
  return namespace && publicNamespace
    ? { private: namespace, public: publicNamespace }
    : undefined;
}

/** The URL search parameter the scope travels in (`?organization=org-acme`). */
export const USAGE_ORGANIZATION_PARAM = 'organization';

/**
 * A Kubernetes namespace name: a DNS label. Anything else in the parameter is
 * not a scope the page can have, so it reads as "all organizations" rather
 * than as a query with a stray value in it (the value is escaped into PromQL
 * downstream anyway; this keeps the control and the page agreeing).
 */
const NAMESPACE_NAME = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/;

/**
 * The namespace a URL parameter names, or `undefined` for every organization.
 */
export function parseUsageOrganizationParam(
  value: string | null | undefined,
): string | undefined {
  if (!value) {
    return undefined;
  }
  const namespace = value.trim();
  return NAMESPACE_NAME.test(namespace) ? namespace : undefined;
}

/**
 * The parameter value for a scope, or `undefined` for every organization,
 * which stays out of the URL so plain links keep working unchanged.
 */
export function formatUsageOrganizationParam(
  namespace: string | undefined,
): string | undefined {
  return namespace ? namespace : undefined;
}

/**
 * The same URL with the organization scope set to `namespace`, or removed for
 * every organization: what a row of the by-organization table links to.
 */
export function withUsageOrganization(
  pathname: string,
  search: string,
  namespace: string | undefined,
): string {
  const params = new URLSearchParams(search);
  const value = formatUsageOrganizationParam(namespace);
  if (value === undefined) {
    params.delete(USAGE_ORGANIZATION_PARAM);
  } else {
    params.set(USAGE_ORGANIZATION_PARAM, value);
  }
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}
