import type { OrganizationListing } from './organizations';
import { publicListingOf, publicOwnerOf } from './publicNamespaces';

describe('publicListingOf', () => {
  it('keeps an agent only in a public namespace the answer names for its organization', () => {
    const listing = publicListingOf({
      public: true,
      publicNamespaces: [{ namespace: 'share-3fa', organization: 'lumen' }],
      agents: [
        {
          name: 'guide',
          namespace: 'share-3fa',
          organization: 'lumen',
          public: true,
          ready: true,
        },
        // Named for another organization than the namespace's.
        {
          name: 'stray',
          namespace: 'share-3fa',
          organization: 'payments',
          public: true,
          ready: true,
        },
        // In a namespace the answer names as no public namespace.
        {
          name: 'private',
          namespace: 'agents-lumen',
          organization: 'lumen',
          public: true,
          ready: true,
        },
      ],
    });
    expect(listing.agents.map(agent => agent.name)).toEqual(['guide']);
    expect(listing.publicNamespaces).toEqual([
      { namespace: 'share-3fa', organization: 'lumen' },
    ]);
  });
});

describe('publicOwnerOf', () => {
  const listing: OrganizationListing = {
    organizations: [
      {
        name: 'payments',
        displayName: 'Payments',
        namespace: 'agents-payments',
        publicNamespace: 'share-91c',
        permissions: { manage: false, member: true },
      },
      // Managed, not a member of.
      {
        name: 'lumen',
        displayName: 'Lumen',
        namespace: 'agents-lumen',
        permissions: { manage: true, member: false },
      },
    ],
  };
  const publicListing = {
    agents: [],
    publicNamespaces: [
      { namespace: 'share-3fa', organization: 'lumen' },
      { namespace: 'share-c07', organization: 'quince' },
    ],
  };

  it.each([
    [
      "the person's organization's",
      'share-91c',
      listing,
      { organization: 'payments', displayName: 'Payments', member: true },
    ],
    [
      'a listed organization the person only manages',
      'share-3fa',
      listing,
      { organization: 'lumen', displayName: 'Lumen', member: false },
    ],
    [
      'an organization the listing does not name',
      'share-c07',
      listing,
      { organization: 'quince', member: false },
    ],
    [
      'an organization while the listing is not answered',
      'share-c07',
      undefined,
      { organization: 'quince' },
    ],
  ])(
    'names the owner of %s public namespace',
    (_case, namespace, organizations, owner) => {
      expect(publicOwnerOf(namespace, organizations, publicListing)).toEqual(
        owner,
      );
    },
  );

  it('names no owner for an organization namespace or an unnamed one', () => {
    expect(
      publicOwnerOf('agents-payments', listing, publicListing),
    ).toBeUndefined();
    expect(publicOwnerOf('share-ffe', listing, publicListing)).toBeUndefined();
  });
});
