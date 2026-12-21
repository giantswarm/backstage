import type { NamespaceModelState } from '../hooks/useNamespaceModelStates';
import type { OrganizationDirectory } from './organizations';
import type {
  OwnerChoice,
  Visibility,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  visibilitiesOf,
  withDistinctLabels,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  organizationOf,
  ownerDisplayOf,
  tenantKindOf,
  type TenantKind,
} from './tenants';

/**
 * An organization's public namespace the person may create agents in (its
 * admins), with what its models are known to be: an agent there runs on
 * one of them.
 */
export type PublicAgentPlace = {
  /** The organization's name, as agent-manager's tools take it. */
  organization: string;
  /** As a person reads it: the organization's display name. */
  label: string;
  /** Its organization namespace, where it has one. */
  namespace?: string;
  publicNamespace: string;
  models: NamespaceModelState;
};

/** One owner New agent offers. */
export type AgentOwnerChoice = OwnerChoice & {
  /** An organization's name, where it has a public namespace offered. */
  organization?: string;
  /**
   * Its organization namespace, where the person belongs to the
   * organization but may not create agents there: no `namespace` then.
   */
  blockedNamespace?: string;
  /**
   * Its public namespace while no agent can go there yet: its models are
   * not known to hold one. No `publicNamespace` then.
   */
  heldPublic?: {
    namespace: string;
    models: Exclude<NamespaceModelState, 'ready'>;
  };
};

const KIND_ORDER: readonly TenantKind[] = [
  'platform',
  'organization',
  'namespace',
];

/**
 * New agent's owners: the platform, each organization once (its public
 * namespace folded into it), and other namespaces, in that order. `choices`
 * are the places the person may create agents in, `blocked` the organization
 * namespaces they belong to and may not, `publicPlaces` the public
 * namespaces they may create agents in. A public namespace not known to
 * hold a model is held (`heldPublic`), unless it is `keepPublic`, the one
 * the form holds already.
 */
export function agentOwnerChoices({
  choices,
  blocked,
  publicPlaces,
  directory,
  platform,
  keepPublic,
}: {
  choices: readonly string[];
  blocked: readonly string[];
  publicPlaces: readonly PublicAgentPlace[];
  directory: OrganizationDirectory;
  platform: string | undefined;
  keepPublic?: string;
}): AgentOwnerChoice[] {
  const byKind: Record<TenantKind, AgentOwnerChoice[]> = {
    platform: [],
    organization: [],
    namespace: [],
  };
  const add = (namespace: string, isBlocked: boolean) => {
    const kind = tenantKindOf(namespace, directory, platform);
    const name =
      kind === 'organization'
        ? organizationOf(namespace, directory)?.organization
        : undefined;
    byKind[kind].push({
      id: namespace,
      label: ownerDisplayOf(namespace, directory, platform),
      ...(name ? { name } : {}),
      isOrganization: kind === 'organization',
      ...(isBlocked ? { blockedNamespace: namespace } : { namespace }),
    });
  };
  for (const namespace of choices) {
    add(namespace, false);
  }
  for (const namespace of blocked) {
    if (!choices.includes(namespace)) {
      add(namespace, true);
    }
  }
  for (const place of publicPlaces) {
    let owner = byKind.organization.find(
      choice =>
        place.namespace !== undefined &&
        (choice.namespace ?? choice.blockedNamespace) === place.namespace,
    );
    if (!owner) {
      owner = {
        id: place.publicNamespace,
        label: place.label,
        isOrganization: true,
      };
      byKind.organization.push(owner);
    }
    owner.isOrganization = true;
    owner.name = owner.name ?? place.organization;
    owner.organization = place.organization;
    if (place.models === 'ready' || place.publicNamespace === keepPublic) {
      owner.publicNamespace = place.publicNamespace;
    } else {
      owner.heldPublic = {
        namespace: place.publicNamespace,
        models: place.models,
      };
    }
  }
  return withDistinctLabels(KIND_ORDER.flatMap(kind => byKind[kind]));
}

/** Whether the person may pick `owner`: it offers somewhere to create in. */
export function isPickableOwner(owner: AgentOwnerChoice): boolean {
  return owner.isOrganization
    ? visibilitiesOf(owner).length > 0
    : owner.namespace !== undefined;
}

/**
 * The owner the form holds: the one whose public namespace is the public
 * place picked, else the one whose namespace is the tenant picked.
 */
export function heldOwnerOf(
  owners: readonly AgentOwnerChoice[],
  tenant: string | undefined,
  publicNamespace: string | undefined,
): { owner: AgentOwnerChoice; visibility: Visibility | undefined } | undefined {
  if (publicNamespace) {
    const owner = owners.find(
      choice =>
        choice.publicNamespace === publicNamespace ||
        choice.heldPublic?.namespace === publicNamespace,
    );
    return owner ? { owner, visibility: 'public' } : undefined;
  }
  if (!tenant) {
    return undefined;
  }
  const owner = owners.find(
    choice => (choice.namespace ?? choice.blockedNamespace) === tenant,
  );
  if (!owner) {
    return undefined;
  }
  return {
    owner,
    visibility: owner.isOrganization ? 'organization' : undefined,
  };
}
