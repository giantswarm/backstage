/**
 * RFC 6749 §5.2, RFC 6750 §3.1 and RFC 8693 §2.2.2 error codes, and
 * `access_denied`, which Dex's token exchange answers for a refused subject
 * token.
 */
const TOKEN_ERROR_CODES = new Set([
  'access_denied',
  'invalid_request',
  'invalid_client',
  'invalid_grant',
  'unauthorized_client',
  'unsupported_grant_type',
  'invalid_scope',
  'invalid_token',
  'insufficient_scope',
  'invalid_target',
]);

/** Unrecognized issuer values must not enter logs as protocol error codes. */
export function oauthTokenErrorCode(value: unknown): string | undefined {
  return typeof value === 'string' && TOKEN_ERROR_CODES.has(value)
    ? value
    : undefined;
}
