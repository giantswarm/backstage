/**
 * muster's answers when the session is not connected to a server — the same
 * patterns gs-node's `looksNotConnected` matches on the backend.
 */
const NOT_CONNECTED_PATTERNS = [
  /tool not found/i,
  /unknown tool/i,
  /not connected/i,
  /not authenticated/i,
  /auth(entication|orization)? required/i,
  /requires authentication/i,
];

export function looksNotConnected(message: string): boolean {
  return NOT_CONNECTED_PATTERNS.some(pattern => pattern.test(message));
}
