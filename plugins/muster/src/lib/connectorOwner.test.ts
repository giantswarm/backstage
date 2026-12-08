import {
  connectorOwnerLabels,
  connectorOwnerName,
  connectorOwnersOfSearch,
  PLATFORM_OWNER_KEY,
  withConnectorOwnersSearch,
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

  it("names the platform's own namespace the platform", () => {
    const ownerOf = () => PLATFORM_OWNER_KEY;
    expect(connectorOwnerName('agents-platform', 'gazelle', ownerOf)).toBe(
      'Platform',
    );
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

describe('connectorOwnersOfSearch', () => {
  it('reads ?owner=, a list without repeats, and nothing from an empty one', () => {
    expect(
      connectorOwnersOfSearch('?installation=gazelle&owner=org-a'),
    ).toEqual(['org-a']);
    expect(connectorOwnersOfSearch('?owner=org-a,-,org-a,')).toEqual([
      'org-a',
      '-',
    ]);
    expect(connectorOwnersOfSearch('?owner=')).toEqual([]);
    expect(connectorOwnersOfSearch('')).toEqual([]);
  });
});

describe('withConnectorOwnersSearch', () => {
  it('sets the owners, keeps the rest, and drops the parameter for none', () => {
    expect(
      withConnectorOwnersSearch('?installation=gazelle', ['org-a', '-']),
    ).toBe('?installation=gazelle&owner=org-a,-');
    expect(
      withConnectorOwnersSearch('?installation=gazelle&owner=org-a', []),
    ).toBe('?installation=gazelle');
    expect(withConnectorOwnersSearch('?owner=org-a', [])).toBe('');
  });
});
