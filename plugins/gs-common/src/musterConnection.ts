/**
 * Header the Giant Swarm frontends use to forward the person's own token for a
 * muster installation's `authProvider` to the backend plugins that call
 * muster on the person's behalf.
 */
export const MUSTER_AUTH_HEADER = 'backstage-muster-authorization';

/**
 * Muster's answers when the caller's session is not connected to the server:
 * the tool is not in the session's tool set, the connection needs auth, or
 * the aggregator refuses to open a connection because the session holds no
 * grant for the server (`failed to connect to server <name>: user not
 * authenticated to server <name>`, the answer for a first call before any
 * consent).
 */
const NOT_CONNECTED_PATTERNS = [
  /tool not found/i,
  /unknown tool/i,
  /not connected/i,
  /not authenticated/i,
  /auth(entication|orization)? required/i,
  /requires authentication/i,
];

/**
 * Whether muster answered that the session is not connected to the server.
 * Takes an error's message or the error itself; anything else is read as its
 * text.
 */
export function looksNotConnected(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return NOT_CONNECTED_PATTERNS.some(pattern => pattern.test(message));
}
