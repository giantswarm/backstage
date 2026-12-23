import { modelOwnerChoices } from './modelOwners';
import {
  namespaceOfOwner,
  visibilitiesOf,
  visibilityOf,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  organizationDirectory,
  type OrganizationListing,
} from './organizations';

const PLATFORM = 'kagent';

const directory = organizationDirectory([
  { namespace: 'org-acme', organization: 'acme', displayName: 'Acme Corp' },
  { namespace: 'org-globex', organization: 'globex' },
]);

/** acme's and globex's public namespaces, as `list_organizations` names them. */
const ACME_PUBLIC = 'acme-shared-x7k2q';
const GLOBEX_PUBLIC = 'globex-shared-p3m9d';

const LISTING: OrganizationListing = {
  organizations: [
    {
      name: 'acme',
      displayName: 'Acme Corp',
      namespace: 'org-acme',
      publicNamespace: ACME_PUBLIC,
      permissions: { updateOrganization: false, listAgents: true },
    },
    {
      name: 'globex',
      namespace: 'org-globex',
      publicNamespace: GLOBEX_PUBLIC,
      permissions: { updateOrganization: false, listAgents: true },
    },
  ],
};

describe('modelOwnerChoices', () => {
  it('lists each owner once, by display name, its public namespace folded in', () => {
    const owners = modelOwnerChoices(
      [PLATFORM, 'org-acme', ACME_PUBLIC, 'org-globex'],
      directory,
      LISTING,
      PLATFORM,
    );

    expect(owners).toEqual([
      {
        id: PLATFORM,
        label: 'Platform',
        isOrganization: false,
        namespace: PLATFORM,
      },
      {
        id: 'org-acme',
        label: 'Acme Corp',
        name: 'acme',
        isOrganization: true,
        namespace: 'org-acme',
        publicNamespace: ACME_PUBLIC,
      },
      {
        id: 'org-globex',
        label: 'globex',
        name: 'globex',
        isOrganization: true,
        namespace: 'org-globex',
      },
    ]);
  });

  it('offers an organization whose public namespace alone the person may add models to', () => {
    const [owner] = modelOwnerChoices(
      [GLOBEX_PUBLIC],
      directory,
      LISTING,
      PLATFORM,
    );

    expect(owner).toEqual({
      id: GLOBEX_PUBLIC,
      label: 'globex',
      name: 'globex',
      isOrganization: true,
      publicNamespace: GLOBEX_PUBLIC,
    });
    expect(visibilitiesOf(owner)).toEqual(['public']);
    expect(namespaceOfOwner(owner, 'organization')).toBe(GLOBEX_PUBLIC);
  });
});

describe('the namespace a visibility resolves to', () => {
  const [platform, acme, globex] = modelOwnerChoices(
    [PLATFORM, 'org-acme', ACME_PUBLIC, 'org-globex'],
    directory,
    LISTING,
    PLATFORM,
  );

  it('sends the platform’s model to its namespace, with no visibility', () => {
    expect(visibilitiesOf(platform)).toEqual([]);
    expect(visibilityOf(platform, 'public')).toBeUndefined();
    expect(namespaceOfOwner(platform, 'public')).toBe(PLATFORM);
  });

  it.each([
    [undefined, 'organization', 'org-acme'],
    ['organization', 'organization', 'org-acme'],
    ['public', 'public', ACME_PUBLIC],
  ] as const)(
    "sends an organization's model chosen %s to its %s namespace",
    (chosen, visibility, namespace) => {
      expect(visibilityOf(acme, chosen)).toBe(visibility);
      expect(namespaceOfOwner(acme, chosen)).toBe(namespace);
    },
  );

  it('keeps an organization without a public namespace for the person on Organization', () => {
    expect(visibilitiesOf(globex)).toEqual(['organization']);
    expect(visibilityOf(globex, 'public')).toBe('organization');
    expect(namespaceOfOwner(globex, 'public')).toBe('org-globex');
  });
});
