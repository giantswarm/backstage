import { modelOrganizationOf } from './modelConfigs';
import type {
  OrganizationDirectory,
  OrganizationListing,
} from './organizations';
import { publicOwnerName } from './publicNamespaces';
import {
  withDistinctLabels,
  type OwnerChoice,
} from '@giantswarm/backstage-plugin-ui-react';
import { ownerDisplayOf } from './tenants';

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
): OwnerChoice[] {
  const owners: OwnerChoice[] = [];
  const byOrganization = new Map<string, OwnerChoice>();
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
        name: organization.organization,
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
  return withDistinctLabels(owners);
}
