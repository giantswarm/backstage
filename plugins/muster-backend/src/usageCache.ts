/** How long a usage answer is reused: the frontend's own `staleTime`. */
export const USAGE_CACHE_TTL_MS = 5 * 60_000;

/**
 * The cache key of one usage read.
 *
 * It carries the Backstage user the request was authenticated as: a hit
 * answers without muster seeing the request, so it may only answer someone
 * muster already answered. The forwarded muster token cannot stand in for
 * them: the frontend gets a new ID token on every full load, and
 * `readCallOptions` checks its presence and expiry, not who it names. A
 * person whose access muster withdraws keeps the cached answer for up to
 * {@link USAGE_CACHE_TTL_MS}, as their browser keeps its own for as long.
 */
export function usageCacheKey(parts: {
  route: string;
  installation: string;
  hours: number;
  servers: readonly string[];
  tool?: string;
  userEntityRef: string;
}): string {
  return JSON.stringify([
    parts.route,
    parts.installation,
    parts.hours,
    [...new Set(parts.servers)].sort(),
    parts.tool ?? null,
    parts.userEntityRef,
  ]);
}
