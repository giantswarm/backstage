import { LEGACY_SHARED_PERSISTER_KEY } from '@giantswarm/backstage-plugin-kubernetes-react';
import type { Query } from '@tanstack/react-query';
import { connectorNamesQueryKey } from '@giantswarm/backstage-plugin-muster-react';
import { GS_PERSISTER_KEY, shouldPersistGsQuery } from './QueryClientProvider';

describe('GS_PERSISTER_KEY', () => {
  it("is this plugin's own localStorage key, not the shared library default", () => {
    // Sharing the default key with the flux and agent-platform providers merged
    // the three caches into one blob that grew towards the origin's quota.
    expect(GS_PERSISTER_KEY).toBe('gs-react-query-cache');
    expect(GS_PERSISTER_KEY).not.toBe(LEGACY_SHARED_PERSISTER_KEY);
  });
});

function successfulQuery(queryKey: readonly unknown[], meta?: object): Query {
  return {
    queryKey,
    meta,
    state: { status: 'success' },
  } as unknown as Query;
}

describe('shouldPersistGsQuery', () => {
  it('keeps the reads of the clusters', () => {
    expect(shouldPersistGsQuery(successfulQuery(['gs', 'clusters']))).toBe(
      true,
    );
  });

  it("never writes muster's reads, one person's view, to the browser's storage", () => {
    expect(
      shouldPersistGsQuery(successfulQuery(['muster', 'servers', 'meadow'])),
    ).toBe(false);
    expect(
      shouldPersistGsQuery(successfulQuery(['muster', 'installations'])),
    ).toBe(false);
    // `useConnectorLabels`' query, by its key alone.
    expect(
      shouldPersistGsQuery(successfulQuery(connectorNamesQueryKey('meadow'))),
    ).toBe(false);
  });

  it('leaves out what is tagged as not persisted', () => {
    expect(
      shouldPersistGsQuery(successfulQuery(['gs', 'x'], { persist: false })),
    ).toBe(false);
  });
});
