import { defaultShouldDehydrateQuery, Query } from '@tanstack/react-query';

/**
 * Marks a query as unsafe to persist, for `shouldPersistQuery` below.
 *
 * Spread into a query's `meta`. Use it for anything whose answer is tied to the
 * signed-in identity or to a permission grant: the persisted cache is kept per
 * person and removed on sign-out, but outlives a session that ends without one
 * and a grant revoked in the meantime, so a rehydrated answer can be stale. Use it as well for answers too large for
 * the localStorage quota, such as a bundled multi-megabyte dataset.
 */
export const NON_PERSISTED_QUERY_META = { persist: false } as const;

/**
 * Pass as `dehydrateOptions.shouldDehydrateQuery` in the plugin
 * QueryClientProviders that wrap `PersistQueryClientProvider`.
 *
 * Keeps the library default (only successful queries are written out) and
 * additionally drops anything tagged with {@link NON_PERSISTED_QUERY_META}.
 *
 * Named for the question it answers rather than after the react-query option, so
 * a provider can compose it with plugin-specific rules without the two shadowing
 * each other — see the agent-platform provider, which additionally filters
 * user-scoped query keys.
 */
export function shouldPersistQuery(query: Query): boolean {
  return defaultShouldDehydrateQuery(query) && query.meta?.persist !== false;
}
