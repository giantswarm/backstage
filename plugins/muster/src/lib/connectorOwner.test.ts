import {
  connectorOwnerLabels,
  connectorOwnerName,
  connectorOwnerOfSearch,
  PLATFORM_OWNER_KEY,
} from './connectorOwner';

describe('connectorOwnerName', () => {
  it('names the platform, and a namespace as it is read', () => {
    const ownerOf = (_: string, namespace: string) =>
      namespace === 'org-a' ? 'Acme' : undefined;
    expect(connectorOwnerName(PLATFORM_OWNER_KEY, 'gazelle', ownerOf)).toBe(
      'Platform',
    );
    expect(connectorOwnerName('org-a', 'gazelle', ownerOf)).toBe('Acme');
    // Still read.
    expect(connectorOwnerName('org-b', 'gazelle', ownerOf)).toBeUndefined();
    // Nothing names it: the namespace itself.
    expect(connectorOwnerName('org-b', 'gazelle', undefined)).toBe('org-b');
  });
});

describe('connectorOwnerLabels', () => {
  it('adds the namespace only where two owners read alike, any case', () => {
    expect(
      connectorOwnerLabels(
        new Map([
          [PLATFORM_OWNER_KEY, 'Platform'],
          ['org-a', 'Acme'],
          ['public-a', 'acme'],
          ['org-b', 'Bolt'],
          ['org-c', undefined],
        ]),
      ),
    ).toEqual(
      new Map([
        [PLATFORM_OWNER_KEY, 'Platform'],
        ['org-a', 'Acme (org-a)'],
        ['public-a', 'acme (public-a)'],
        ['org-b', 'Bolt'],
        ['org-c', 'org-c'],
      ]),
    );
  });
});

describe('connectorOwnerOfSearch', () => {
  it('reads ?owner=, and nothing from an empty one', () => {
    expect(connectorOwnerOfSearch('?installation=gazelle&owner=org-a')).toBe(
      'org-a',
    );
    expect(connectorOwnerOfSearch('?owner=')).toBeUndefined();
    expect(connectorOwnerOfSearch('')).toBeUndefined();
  });
});
