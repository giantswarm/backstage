import { Query } from '@tanstack/react-query';
import {
  isMusterQueryKey,
  NON_PERSISTED_QUERY_META,
  shouldPersistQuery,
} from './queryPersistence';

function makeQuery(options: {
  status?: 'success' | 'error' | 'pending';
  meta?: Record<string, unknown>;
  queryKey?: unknown[];
}): Query {
  return {
    queryKey: options.queryKey ?? ['cluster', 'gazelle'],
    state: { status: options.status ?? 'success' },
    meta: options.meta,
  } as unknown as Query;
}

describe('isMusterQueryKey', () => {
  it.each([
    [['muster']],
    [['muster', 'servers', 'gazelle']],
    [['muster', 'agent-platform', 'connector-credentials', 'gazelle']],
    [['muster-connector-names', 'gazelle']],
  ])('counts %j as a read through muster', queryKey => {
    expect(isMusterQueryKey(queryKey)).toBe(true);
  });

  it.each([
    [[]],
    [['cluster', 'muster']],
    [['musterish']],
    [['gs', 'installation-inventory', 'v1', 'gazelle']],
    [[{ muster: true }]],
  ])('does not count %j', queryKey => {
    expect(isMusterQueryKey(queryKey)).toBe(false);
  });
});

describe('shouldPersistQuery', () => {
  it('persists an ordinary successful query', () => {
    expect(shouldPersistQuery(makeQuery({}))).toBe(true);
  });

  it('keeps the library default of not persisting unsuccessful queries', () => {
    expect(shouldPersistQuery(makeQuery({ status: 'error' }))).toBe(false);
    expect(shouldPersistQuery(makeQuery({ status: 'pending' }))).toBe(false);
  });

  it('drops a query tagged as non-persistable', () => {
    expect(
      shouldPersistQuery(makeQuery({ meta: { ...NON_PERSISTED_QUERY_META } })),
    ).toBe(false);
  });

  it('never persists a read through muster, with or without its meta', () => {
    expect(
      shouldPersistQuery(makeQuery({ queryKey: ['muster', 'auth-status'] })),
    ).toBe(false);
    expect(
      shouldPersistQuery(
        makeQuery({ queryKey: ['muster-connector-names', 'gazelle'] }),
      ),
    ).toBe(false);
  });

  it('persists a query carrying unrelated meta', () => {
    expect(shouldPersistQuery(makeQuery({ meta: { label: 'x' } }))).toBe(true);
  });
});
