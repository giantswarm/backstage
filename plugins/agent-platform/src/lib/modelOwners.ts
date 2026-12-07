import { modelOrganizationOf } from './modelConfigs';
import type {
  OrganizationDirectory,
  OrganizationListing,
} from './organizations';
import { publicOwnerName } from './publicNamespaces';
import { ownerDisplayOf } from './tenants';

/**
 * Who can use a new organization model: the organization's own agents
 * (its organization namespace), or its public agents, which everyone on the
 * environment uses (its public namespace, with the organization's own key).
 */
export type ModelVisibility = 'organization' | 'public';

/** One owner New model offers: the platform, or one organization. */
export type ModelOwnerChoice = {
  /** The owner's key: its own namespace, or its public one where it has no other. */
  id: string;
  /** As a person reads it: an organization by its display name. */
  label: string;
  /** An organization's: the visibility choice applies. */
  isOrganization: boolean;
  /** Where its models for its own agents go, where the person may add one. */
  namespace?: string;
  /** Its public namespace, where the person may add a model there. */
  publicNamespace?: string;
};

/**
 * The owners of the places in `namespaces` (`useModelNamespaces`, the
 * platform first): each organization once, its public namespace folded into
 * it, in the order of the places.
 */
export function modelOwnerChoices(
  namespaces: readonly string[],
  directory: OrganizationDirectory,
  listing: OrganizationListing | undefined,
  platform: string | undefined,
): ModelOwnerChoice[] {
  const owners: ModelOwnerChoice[] = [];
  const byOrganization = new Map<string, ModelOwnerChoice>();
  for (const namespace of namespaces) {
    const organization = modelOrganizationOf(namespace, directory, listing);
    if (!organization) {
      owners.push({
        id: namespace,
        label: ownerDisplayOf(namespace, directory, platform),
        isOrganization: false,
        namespace,
      });
      continue;
    }
    let owner = byOrganization.get(organization.organization);
    if (!owner) {
      owner = {
        id: namespace,
        label: organization.publicOwner
          ? publicOwnerName(organization.publicOwner)
          : ownerDisplayOf(namespace, directory, platform),
        isOrganization: true,
      };
      byOrganization.set(organization.organization, owner);
      owners.push(owner);
    }
    if (organization.public) {
      owner.publicNamespace = namespace;
    } else {
      owner.namespace = namespace;
      owner.id = namespace;
    }
  }
  return owners;
}

/** The visibilities `owner` offers: none for an owner that is no organization. */
export function visibilitiesOf(owner: ModelOwnerChoice): ModelVisibility[] {
  if (!owner.isOrganization) {
    return [];
  }
  return [
    ...(owner.namespace ? (['organization'] as const) : []),
    ...(owner.publicNamespace ? (['public'] as const) : []),
  ];
}

/**
 * The visibility a new model of `owner` gets: the one chosen where the owner
 * offers it, else the first it offers; none for an owner that is no
 * organization.
 */
export function visibilityOf(
  owner: ModelOwnerChoice,
  chosen: ModelVisibility | undefined,
): ModelVisibility | undefined {
  const offered = visibilitiesOf(owner);
  return chosen && offered.includes(chosen) ? chosen : offered[0];
}

/** The namespace a new model of `owner` with `visibility` goes to. */
export function modelNamespaceOf(
  owner: ModelOwnerChoice,
  visibility: ModelVisibility | undefined,
): string {
  if (visibilityOf(owner, visibility) === 'public' && owner.publicNamespace) {
    return owner.publicNamespace;
  }
  return owner.namespace ?? owner.publicNamespace ?? owner.id;
}
