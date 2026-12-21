import {
  defaultShouldDehydrateQuery,
  type Query,
  type QueryKey,
} from '@tanstack/react-query';

/**
 * Marks a query as unsafe to persist, for `shouldPersistQuery` below.
 *
 * Spread into a query's `meta`. Use it for anything whose answer is tied to the
 * signed-in identity or to a permission grant: the persisted cache is kept per
 * person and removed on sign-out, but outlives a session that ends without one
 * and a grant revoked in the meantime, so a rehydrated answer can be stale.
 * Use it as well for answers too large for the localStorage quota.
 *
 * A read through the muster gateway needs no meta: its key says it
 * ({@link MUSTER_QUERY_KEY_ROOT}).
 */
export const NON_PERSISTED_QUERY_META = { persist: false } as const;

/**
 * The first segment of the key of every read through the muster gateway, in
 * every plugin: `['muster', …]`. muster answers as the signed-in person -- the
 * servers their session lists, the tools and the organizations they may see,
 * their sign-in state -- so none of it is written to the browser's storage, by
 * any persisted client ({@link isMusterQueryKey}, applied by
 * {@link shouldPersistQuery}).
 *
 * The rule goes by the key rather than by a `meta` flag because every query
 * has a key and a flag can be left out: a new muster read is kept off the disk
 * by following the key convention every muster read already follows, and an
 * entry put into the cache with `setQueryData` (which has no `meta`) is caught
 * as well.
 */
export const MUSTER_QUERY_KEY_ROOT = 'muster';

/**
 * Whether a query key reads through the muster gateway: its first segment is
 * {@link MUSTER_QUERY_KEY_ROOT}, or starts with it and a hyphen (a muster read
 * kept out of `['muster', …]` so that a sign-in, which reads every query under
 * that prefix again, leaves it alone: `['muster-connector-names', …]`).
 */
export function isMusterQueryKey(queryKey: QueryKey): boolean {
  const [root] = queryKey;
  return (
    typeof root === 'string' &&
    (root === MUSTER_QUERY_KEY_ROOT ||
      root.startsWith(`${MUSTER_QUERY_KEY_ROOT}-`))
  );
}

/**
 * Pass as `dehydrateOptions.shouldDehydrateQuery` in the plugin
 * QueryClientProviders that wrap `PersistQueryClientProvider`.
 *
 * Keeps the library default (only successful queries are written out) and
 * additionally drops anything tagged with {@link NON_PERSISTED_QUERY_META} and
 * every read through muster ({@link isMusterQueryKey}).
 *
 * Named for the question it answers rather than after the react-query option, so
 * a provider can compose it with plugin-specific rules without the two shadowing
 * each other — see the agent-platform provider, which additionally filters
 * user-scoped query keys.
 */
export function shouldPersistQuery(query: Query): boolean {
  return (
    defaultShouldDehydrateQuery(query) &&
    query.meta?.persist !== false &&
    !isMusterQueryKey(query.queryKey)
  );
}
