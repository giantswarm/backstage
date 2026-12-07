/**
 * The Owner and Visibility a new model or a new agent is created with, as
 * New model and New agent ask for them: the owner first, the platform or one
 * organization by its display name, then, for an organization, who uses it:
 * its own people (its organization namespace) or everyone on the environment
 * (its public namespace).
 */

/**
 * Who uses what an organization creates: its own people (its organization
 * namespace), or everyone on the environment (its public namespace).
 */
export type Visibility = 'organization' | 'public';

/** One owner a form offers: the platform, or one organization. */
export type OwnerChoice = {
  /** The owner's key: its own namespace, or its public one where it has no other. */
  id: string;
  /**
   * As a person reads it: an organization by its display name, with its
   * name after it where that alone does not tell it apart
   * ({@link withDistinctLabels}).
   */
  label: string;
  /** An organization's name, as agent-manager's tools take it. */
  name?: string;
  /** An organization's: the visibility choice applies. */
  isOrganization: boolean;
  /** Its own namespace, where the person may create there. */
  namespace?: string;
  /** Its public namespace, where the person may create there. */
  publicNamespace?: string;
};

/** The platform as an owner, which an organization's label must not read as. */
const PLATFORM_LABEL = 'Platform';

/**
 * `owners` with an organization's name after its display name where the
 * display name alone does not tell it apart: another owner reads the same,
 * or it reads as the platform. Every other label stays as it is.
 */
export function withDistinctLabels<T extends OwnerChoice>(
  owners: readonly T[],
): T[] {
  const counts = new Map<string, number>();
  for (const owner of owners) {
    counts.set(owner.label, (counts.get(owner.label) ?? 0) + 1);
  }
  return owners.map(owner =>
    owner.isOrganization &&
    owner.name &&
    owner.name !== owner.label &&
    ((counts.get(owner.label) ?? 0) > 1 || owner.label === PLATFORM_LABEL)
      ? { ...owner, label: `${owner.label} (${owner.name})` }
      : owner,
  );
}

/** The visibilities `owner` offers: none for an owner that is no organization. */
export function visibilitiesOf(owner: OwnerChoice): Visibility[] {
  if (!owner.isOrganization) {
    return [];
  }
  return [
    ...(owner.namespace ? (['organization'] as const) : []),
    ...(owner.publicNamespace ? (['public'] as const) : []),
  ];
}

/**
 * The visibility something new of `owner` gets: the one chosen where the
 * owner offers it, else the first it offers (Organization before Public);
 * none for an owner that is no organization.
 */
export function visibilityOf(
  owner: OwnerChoice,
  chosen: Visibility | undefined,
): Visibility | undefined {
  const offered = visibilitiesOf(owner);
  return chosen && offered.includes(chosen) ? chosen : offered[0];
}

/** The namespace something new of `owner` with `visibility` goes to. */
export function namespaceOfOwner(
  owner: OwnerChoice,
  visibility: Visibility | undefined,
): string {
  if (visibilityOf(owner, visibility) === 'public' && owner.publicNamespace) {
    return owner.publicNamespace;
  }
  return owner.namespace ?? owner.publicNamespace ?? owner.id;
}
