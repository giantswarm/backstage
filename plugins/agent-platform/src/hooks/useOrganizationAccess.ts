import {
  HelmRelease,
  ModelConfig,
  useSelfSubjectAccessReview,
} from '@giantswarm/backstage-plugin-kubernetes-react';

/** What the person may change inside one organization namespace. */
export type OrganizationAccess = {
  /** Add and remove members: write the namespace's RoleBindings. */
  members: boolean;
  /** Add models: create ModelConfigs. */
  models: boolean;
  /** Replace a key or a credential: replace the namespace's Secrets. */
  credentials: boolean;
  /** A review is still out: every right reads `false` until it answers. */
  isLoading: boolean;
};

/**
 * Asks the API server, with the person's token, what they may change in an
 * organization namespace, so the page offers only those actions. These are
 * the organization admin's rights (agent-platform:admin), which
 * `list_organizations`' `manage` does not report: that one is `update` on
 * the cluster-scoped `Organization` (organizations-admin). Fails closed while a review is out or
 * failed; agent-manager still decides every write.
 */
export function useOrganizationAccess(
  installation: string,
  namespace: string,
): OrganizationAccess {
  const members = useSelfSubjectAccessReview(installation, {
    group: 'rbac.authorization.k8s.io',
    resource: 'rolebindings',
    namespace,
    verb: 'create',
  });
  const models = useSelfSubjectAccessReview(installation, {
    group: ModelConfig.group,
    resource: ModelConfig.plural,
    namespace,
    verb: 'create',
  });
  const credentials = useSelfSubjectAccessReview(installation, {
    group: '',
    resource: 'secrets',
    namespace,
    verb: 'update',
  });
  return {
    members: members.allowed,
    models: models.allowed,
    credentials: credentials.allowed,
    isLoading: members.isLoading || models.isLoading || credentials.isLoading,
  };
}

/** What the person may do with an organization's public namespace. */
export type PublicNamespaceAccess = {
  /** Create an agent there: create HelmReleases in the public namespace. */
  createAgents: boolean;
  /**
   * Move an agent there: create HelmReleases in the public namespace and
   * delete them in the organization namespace.
   */
  moveToPublic: boolean;
  /**
   * Move an agent back: create HelmReleases in the organization namespace
   * and delete them in the public namespace.
   */
  moveToPrivate: boolean;
  /** Add models there: create ModelConfigs in the public namespace. */
  models: boolean;
  /** Replace a key there: replace the public namespace's Secrets. */
  credentials: boolean;
  /** A review is still out: every right reads `false` until it answers. */
  isLoading: boolean;
};

/**
 * Asks the API server, with the person's token, what they may do with an
 * organization's public namespace, so its page offers only that: today the
 * organization's admins, whom agent-platform-operator binds there, may write
 * it. A move writes both namespaces, so it needs both reviews. Fails closed
 * while a review is out or failed, and without a public namespace; the
 * write itself is agent-manager's to decide.
 */
export function usePublicNamespaceAccess(
  installation: string,
  namespace: string,
  publicNamespace: string | undefined,
): PublicNamespaceAccess {
  const enabled = Boolean(publicNamespace);
  const release = (verb: string, where: string) => ({
    group: HelmRelease.group,
    resource: HelmRelease.plural,
    namespace: where,
    verb,
  });
  const createPublic = useSelfSubjectAccessReview(
    installation,
    release('create', publicNamespace ?? ''),
    { enabled },
  );
  const deletePublic = useSelfSubjectAccessReview(
    installation,
    release('delete', publicNamespace ?? ''),
    { enabled },
  );
  const createPrivate = useSelfSubjectAccessReview(
    installation,
    release('create', namespace),
    { enabled },
  );
  const deletePrivate = useSelfSubjectAccessReview(
    installation,
    release('delete', namespace),
    { enabled },
  );
  const models = useSelfSubjectAccessReview(
    installation,
    {
      group: ModelConfig.group,
      resource: ModelConfig.plural,
      namespace: publicNamespace ?? '',
      verb: 'create',
    },
    { enabled },
  );
  const credentials = useSelfSubjectAccessReview(
    installation,
    {
      group: '',
      resource: 'secrets',
      namespace: publicNamespace ?? '',
      verb: 'update',
    },
    { enabled },
  );
  const reviews = [
    createPublic,
    deletePublic,
    createPrivate,
    deletePrivate,
    models,
    credentials,
  ];
  return {
    createAgents: enabled && createPublic.allowed,
    moveToPublic: enabled && createPublic.allowed && deletePrivate.allowed,
    moveToPrivate: enabled && createPrivate.allowed && deletePublic.allowed,
    models: enabled && models.allowed,
    credentials: enabled && credentials.allowed,
    isLoading: enabled && reviews.some(review => review.isLoading),
  };
}
