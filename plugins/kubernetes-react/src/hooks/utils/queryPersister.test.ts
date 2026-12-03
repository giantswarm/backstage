import { QueryClient } from '@tanstack/react-query';
import { persistQueryClientRestore } from '@tanstack/react-query-persist-client';
import {
  LEGACY_SHARED_PERSISTER_KEY,
  PLUGIN_QUERY_CACHE_KEY_PREFIX,
  PersistedQueryClient,
  createPluginQueryPersister,
  deserializePersistedClient,
  removePluginQueryCaches,
  trimPersistedClient,
} from './queryPersister';

type PersistedQuery = PersistedQueryClient['clientState']['queries'][number];

function makeQuery(
  id: string,
  dataUpdatedAt: number,
  payloadChars = 10,
): PersistedQuery {
  const queryKey = ['cluster', id];
  return {
    queryKey,
    queryHash: JSON.stringify(queryKey),
    state: {
      data: 'x'.repeat(payloadChars),
      dataUpdatedAt,
      status: 'success',
    },
  } as unknown as PersistedQuery;
}

function makeClient(queries: PersistedQuery[]): PersistedQueryClient {
  return {
    timestamp: 1_700_000_000_000,
    buster: '',
    clientState: { queries, mutations: [] },
  };
}

function ids(client: PersistedQueryClient): string[] {
  return client.clientState.queries.map(q => String(q.queryKey[1]));
}

const STORED_KEY = `${PLUGIN_QUERY_CACHE_KEY_PREFIX}test-react-query-cache`;
const asAlice = async () => 'user:default/alice';
const asBob = async () => 'user:default/bob';

class MemoryStorage {
  readonly map = new Map<string, string>();
  /** When set, `setItem` refuses values longer than this, like a full quota. */
  quotaChars?: number;
  writes = 0;

  get length() {
    return this.map.size;
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.writes += 1;
    if (this.quotaChars !== undefined && value.length > this.quotaChars) {
      throw new DOMException('quota', 'QuotaExceededError');
    }
    this.map.set(key, value);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
}

describe('trimPersistedClient', () => {
  const old = makeQuery('old', 1_000, 400);
  const mid = makeQuery('mid', 2_000, 400);
  const recent = makeQuery('recent', 3_000, 400);

  it('leaves a client under budget untouched', () => {
    const client = makeClient([old, mid, recent]);
    const result = trimPersistedClient(client, 10_000_000);
    expect(result.client).toBe(client);
    expect(result.dropped).toBe(0);
    expect(result.serialized).toBe(JSON.stringify(client));
  });

  it('drops the oldest queries first until the serialisation fits', () => {
    const client = makeClient([old, mid, recent]);
    const budget = JSON.stringify(makeClient([mid, recent])).length;

    const result = trimPersistedClient(client, budget);

    expect(ids(result.client)).toEqual(['mid', 'recent']);
    expect(result.dropped).toBe(1);
    expect(result.serialized.length).toBeLessThanOrEqual(budget);
    expect(result.serialized).toBe(JSON.stringify(result.client));
  });

  it('keeps the surviving queries in their original order', () => {
    // Age decides what goes; it does not reorder what stays.
    const client = makeClient([recent, old, mid]);
    const budget = JSON.stringify(makeClient([recent, mid])).length;

    expect(ids(trimPersistedClient(client, budget).client)).toEqual([
      'recent',
      'mid',
    ]);
  });

  it('drops more than the first estimate when that still does not fit', () => {
    // Budget just below two entries: the first pass (excess ≈ one entry) is
    // not enough, a second pass has to go for the next-oldest as well.
    const client = makeClient([old, mid, recent]);
    const budget = JSON.stringify(makeClient([mid, recent])).length - 1;

    const result = trimPersistedClient(client, budget);

    expect(ids(result.client)).toEqual(['recent']);
    expect(result.dropped).toBe(2);
    expect(result.serialized.length).toBeLessThanOrEqual(budget);
  });

  it('empties the query list when no single entry fits', () => {
    const client = makeClient([old, mid, recent]);
    const result = trimPersistedClient(client, 50);
    expect(result.client.clientState.queries).toEqual([]);
    expect(result.dropped).toBe(3);
    expect(JSON.parse(result.serialized)).toEqual(makeClient([]));
  });

  it('does not mutate the client it was given', () => {
    const client = makeClient([old, mid, recent]);
    trimPersistedClient(client, 50);
    expect(ids(client)).toEqual(['old', 'mid', 'recent']);
  });
});

describe('deserializePersistedClient', () => {
  it('returns a client the library discards for anything but an envelope', () => {
    // timestamp 0 makes persistQueryClientRestore remove the key instead of
    // hydrating, without an error per mount.
    for (const raw of [
      'not json',
      '"string"',
      '[]',
      '{"foo":1}',
      '{"timestamp":"x","clientState":{"queries":[]}}',
      '{"timestamp":1,"clientState":{"queries":{}}}',
    ]) {
      expect(deserializePersistedClient(raw).timestamp).toBe(0);
    }
  });

  it('passes a well-formed envelope through', () => {
    const client = makeClient([makeQuery('a', 1)]);
    expect(deserializePersistedClient(JSON.stringify(client))).toEqual(client);
  });

  it('drops individual query entries hydrate() could not take', () => {
    const good = makeQuery('a', 1);
    const raw = JSON.stringify({
      timestamp: 5,
      clientState: {
        queries: [
          good,
          null,
          'x',
          { queryKey: 'not-an-array' },
          { queryKey: [], state: {} },
        ],
      },
    });
    const client = deserializePersistedClient(raw);
    expect(client.timestamp).toBe(5);
    expect(client.buster).toBe('');
    expect(client.clientState.queries).toEqual([good]);
    expect(client.clientState.mutations).toEqual([]);
  });
});

describe('createPluginQueryPersister', () => {
  it('refuses the shared library default key', () => {
    expect(() =>
      createPluginQueryPersister({
        key: LEGACY_SHARED_PERSISTER_KEY,
        owner: asAlice,
        storage: new MemoryStorage(),
      }),
    ).toThrow(/shared library default/);
  });

  it('writes under its prefixed key and removes the blobs nothing reads', async () => {
    const storage = new MemoryStorage();
    storage.setItem(LEGACY_SHARED_PERSISTER_KEY, '{"huge":true}');
    storage.setItem('test-react-query-cache', '{"unowned":true}');
    storage.setItem('unrelated', 'kept');
    const persister = createPluginQueryPersister({
      key: 'test-react-query-cache',
      owner: asAlice,
      storage,
      throttleTime: 0,
    });
    expect(storage.getItem(LEGACY_SHARED_PERSISTER_KEY)).toBeNull();
    expect(storage.getItem('test-react-query-cache')).toBeNull();
    expect(storage.getItem('unrelated')).toBe('kept');

    const client = makeClient([makeQuery('a', 1)]);
    await persister.persistClient(client);

    const owned = { ...client, owner: 'user:default/alice' };
    expect(JSON.parse(storage.getItem(STORED_KEY)!)).toEqual(owned);
    expect(await persister.restoreClient()).toEqual(owned);
  });

  it("restores none of another person's cache, which restore then removes", async () => {
    const storage = new MemoryStorage();
    const alice = createPluginQueryPersister({
      key: 'test-react-query-cache',
      owner: asAlice,
      storage,
      throttleTime: 0,
    });
    await alice.persistClient(makeClient([makeQuery('alice-list', 1)]));

    const bob = createPluginQueryPersister({
      key: 'test-react-query-cache',
      owner: asBob,
      storage,
    });
    const queryClient = new QueryClient();
    await persistQueryClientRestore({
      queryClient,
      persister: bob,
      maxAge: Number.MAX_SAFE_INTEGER,
    });

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(storage.getItem(STORED_KEY)).toBeNull();
  });

  it.each([
    ['an identity that cannot be read', () => Promise.reject(new Error('x'))],
    ['an empty user entity ref', async () => ''],
  ])(
    'restores nothing for %s',
    async (_label, owner: () => Promise<string>) => {
      const storage = new MemoryStorage();
      const writer = createPluginQueryPersister({
        key: 'test-react-query-cache',
        owner,
        storage,
        throttleTime: 0,
      });
      await writer.persistClient(makeClient([makeQuery('a', 1)]));

      const reader = createPluginQueryPersister({
        key: 'test-react-query-cache',
        owner,
        storage,
      });
      expect((await reader.restoreClient())?.timestamp).toBe(0);
    },
  );

  it('restores for whoever reads it without an owner', async () => {
    const storage = new MemoryStorage();
    const client = makeClient([makeQuery('a', 1)]);
    await createPluginQueryPersister({
      key: 'test-react-query-cache',
      storage,
      throttleTime: 0,
    }).persistClient(client);

    const reader = createPluginQueryPersister({
      key: 'test-react-query-cache',
      storage,
    });
    expect(await reader.restoreClient()).toEqual(client);
  });

  it('restores nothing when the key is absent', async () => {
    const persister = createPluginQueryPersister({
      key: 'test-react-query-cache',
      owner: asAlice,
      storage: new MemoryStorage(),
    });
    expect(await persister.restoreClient()).toBeUndefined();
  });

  it('persists only what fits the size budget, newest first', async () => {
    const storage = new MemoryStorage();
    const client = makeClient([
      makeQuery('old', 1_000, 400),
      makeQuery('recent', 3_000, 400),
      makeQuery('mid', 2_000, 400),
    ]);
    const persister = createPluginQueryPersister({
      key: 'test-react-query-cache',
      owner: asAlice,
      storage,
      throttleTime: 0,
      maxChars: JSON.stringify({
        ...makeClient([
          client.clientState.queries[1],
          client.clientState.queries[2],
        ]),
        owner: 'user:default/alice',
      }).length,
    });

    await persister.persistClient(client);

    const stored = JSON.parse(storage.getItem(STORED_KEY)!);
    expect(ids(stored)).toEqual(['recent', 'mid']);
    // The live client is untouched: only the persisted copy shrank.
    expect(ids(client)).toEqual(['old', 'recent', 'mid']);
  });

  it('retries a quota error with the oldest entries dropped', async () => {
    const storage = new MemoryStorage();
    const queries = Array.from({ length: 8 }, (_, i) =>
      makeQuery(`q${i}`, (i + 1) * 1_000, 300),
    );
    const client = makeClient(queries);
    // Room for roughly three entries; the budget itself would allow all eight.
    storage.quotaChars =
      JSON.stringify(makeClient(queries.slice(5))).length + 20;
    const persister = createPluginQueryPersister({
      key: 'test-react-query-cache',
      owner: asAlice,
      storage,
      throttleTime: 0,
    });

    await persister.persistClient(client);

    const stored = JSON.parse(storage.getItem(STORED_KEY)!);
    const kept = ids(stored);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(queries.length);
    // Whatever survived is the newest tail of the list.
    expect(kept).toEqual(
      ids(makeClient(queries.slice(queries.length - kept.length))),
    );
  });

  it('gives up on a storage that rejects even an empty client', async () => {
    const storage = new MemoryStorage();
    storage.quotaChars = 0;
    const persister = createPluginQueryPersister({
      key: 'test-react-query-cache',
      owner: asAlice,
      storage,
      throttleTime: 0,
    });

    await persister.persistClient(makeClient([makeQuery('a', 1)]));

    expect(storage.getItem(STORED_KEY)).toBeNull();
    // One write per shrink step, then nothing left to drop: no endless loop.
    expect(storage.writes).toBeLessThanOrEqual(3);
  });
});

describe('removePluginQueryCaches', () => {
  it("removes every plugin's cache and nothing else", async () => {
    const storage = new MemoryStorage();
    for (const key of ['gs', 'flux']) {
      await createPluginQueryPersister({
        key,
        owner: asAlice,
        storage,
        throttleTime: 0,
      }).persistClient(makeClient([makeQuery('a', 1)]));
    }
    storage.setItem('@backstage/core:SignInPage:provider', 'oidc');

    removePluginQueryCaches(storage);

    expect([...storage.map.keys()]).toEqual([
      '@backstage/core:SignInPage:provider',
    ]);
  });
});
