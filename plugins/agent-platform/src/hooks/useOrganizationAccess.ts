import {
  HelmRelease,
  ModelConfig,
  useSelfSubjectAccessReview,
} from '@giantswarm/backstage-plugin-kubernetes-react';

/** What the person may change inside one organization namespace. */
export type OrganizationAccess = {
  /**
   * Add a member: create a RoleBinding of the namespace, or update the one
   * of the role, as `add_organization_member` writes it.
   */
  addMembers: boolean;
  /**
   * Remove a member: update a RoleBinding of the namespace, or delete it
   * when its last subject goes, as `remove_organization_member` writes it.
   */
  removeMembers: boolean;
  /** Add models: create ModelConfigs. */
  models: boolean;
  /** Replace a key or a credential: replace the namespace's Secrets. */
  credentials: boolean;
  /**
   * A review of the members' rights failed, so `addMembers` and
   * `removeMembers` read `false` without the API server having said no.
   */
  membersUnknown: boolean;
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
  const binding = (verb: string) => ({
    group: 'rbac.authorization.k8s.io',
    resource: 'rolebindings',
    namespace,
    verb,
  });
  const createBindings = useSelfSubjectAccessReview(
    installation,
    binding('create'),
  );
  const updateBindings = useSelfSubjectAccessReview(
    installation,
    binding('update'),
  );
  const deleteBindings = useSelfSubjectAccessReview(
    installation,
    binding('delete'),
  );
  const { models, credentials, isLoading } = useModelKeyAccess(
    installation,
    namespace,
  );
  const memberReviews = [createBindings, updateBindings, deleteBindings];
  return {
    addMembers: createBindings.allowed && updateBindings.allowed,
    removeMembers: updateBindings.allowed && deleteBindings.allowed,
    membersUnknown: memberReviews.some(review => review.isError),
    models,
    credentials,
    isLoading: isLoading || memberReviews.some(review => review.isLoading),
  };
}

/**
 * The model and key rights of {@link useOrganizationAccess} alone, for a
 * page that offers no member action.
 */
export function useModelKeyAccess(
  installation: string,
  namespace: string,
  /** Without `enabled`, no review is asked and every right reads `false`. */
  options: { enabled?: boolean } = {},
): Pick<OrganizationAccess, 'models' | 'credentials' | 'isLoading'> {
  const models = useSelfSubjectAccessReview(
    installation,
    {
      group: ModelConfig.group,
      resource: ModelConfig.plural,
      namespace,
      verb: 'create',
    },
    options,
  );
  const credentials = useSelfSubjectAccessReview(
    installation,
    {
      group: '',
      resource: 'secrets',
      namespace,
      verb: 'update',
    },
    options,
  );
  return {
    models: models.allowed,
    credentials: credentials.allowed,
    isLoading: models.isLoading || credentials.isLoading,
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
  /** A review is still out: every right reads `false` until it answers. */
  isLoading: boolean;
};

/**
 * Asks the API server, with the person's token, what they may do with the
 * agents of an organization's public namespace, so its page offers only
 * that: today the organization's admins, whom agent-platform-operator binds
 * there, may write it. A move writes both namespaces, so it needs both
 * reviews. Fails closed while a review is out or failed, and without a
 * public namespace; the write itself is agent-manager's to decide. Its
 * models and keys are {@link useOrganizationAccess}'s, in that namespace.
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
  const reviews = [createPublic, deletePublic, createPrivate, deletePrivate];
  return {
    createAgents: enabled && createPublic.allowed,
    moveToPublic: enabled && createPublic.allowed && deletePrivate.allowed,
    moveToPrivate: enabled && createPrivate.allowed && deletePublic.allowed,
    isLoading: enabled && reviews.some(review => review.isLoading),
  };
}
