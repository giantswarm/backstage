import { GitHubApi } from '../../../apis/github/types';

/** Largest referenced schema file we read, in characters. */
export const MAX_SCHEMA_REF_LENGTH = 5 * 1024 * 1024;

function ipv4Octets(hostname: string): number[] | undefined {
  const parts = hostname.split('.');
  if (parts.length !== 4 || !parts.every(p => /^\d{1,3}$/.test(p))) {
    return undefined;
  }
  const octets = parts.map(Number);
  return octets.every(o => o <= 255) ? octets : undefined;
}

function isNonPublicIPv4([a, b]: number[]): boolean {
  return (
    a === 0 || // this network
    a === 10 || // private
    a === 127 || // loopback
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local
    (a === 172 && b >= 16 && b <= 31) || // private
    (a === 192 && b === 168) || // private
    a >= 224 // multicast and reserved
  );
}

/** Expands an IPv6 literal (as the URL parser normalises it) to 8 groups. */
function ipv6Groups(literal: string): number[] | undefined {
  const halves = literal.split('::');
  if (halves.length > 2) {
    return undefined;
  }
  const parse = (part: string) =>
    part === '' ? [] : part.split(':').map(g => parseInt(g, 16));
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  const groups = [...head, ...new Array(fill).fill(0), ...tail];
  return groups.length === 8 && groups.every(g => g >= 0 && g <= 0xffff)
    ? groups
    : undefined;
}

function isNonPublicIPv6(groups: number[]): boolean {
  const [g0, , , , , g5, g6, g7] = groups;
  const allZeroUpTo = (n: number) => groups.slice(0, n).every(g => g === 0);
  if (allZeroUpTo(7) && (g7 === 0 || g7 === 1)) {
    return true; // unspecified, loopback
  }
  if (allZeroUpTo(5) && g5 === 0xffff) {
    // IPv4-mapped
    return isNonPublicIPv4([g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff]);
  }
  return (
    (g0 & 0xfe00) === 0xfc00 || // unique local
    (g0 & 0xffc0) === 0xfe80 || // link-local
    (g0 & 0xff00) === 0xff00 // multicast
  );
}

/**
 * Whether a URL is one we may fetch a referenced schema from: https only,
 * and not localhost, loopback, link-local or private address literals. A
 * chart's values schema decides these URLs, and the person's browser
 * requests them.
 */
export function isAllowedSchemaRefUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return false;
  }
  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
    return false;
  }
  const octets = ipv4Octets(hostname);
  if (octets) {
    return !isNonPublicIPv4(octets);
  }
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    const groups = ipv6Groups(hostname.slice(1, -1));
    return groups !== undefined && !isNonPublicIPv6(groups);
  }
  return true;
}

function tooLarge(): Error {
  return new Error(
    `Schema file larger than ${MAX_SCHEMA_REF_LENGTH} characters`,
  );
}

async function readCapped(response: Response): Promise<string> {
  if (Number(response.headers.get('content-length')) > MAX_SCHEMA_REF_LENGTH) {
    throw tooLarge();
  }
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    if (text.length > MAX_SCHEMA_REF_LENGTH) {
      throw tooLarge();
    }
    return text;
  }
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return text + decoder.decode();
    }
    text += decoder.decode(value, { stream: true });
    if (text.length > MAX_SCHEMA_REF_LENGTH) {
      await reader.cancel();
      throw tooLarge();
    }
  }
}

/**
 * Fetches a schema file a `$ref` points to. Refuses URLs that
 * `isAllowedSchemaRefUrl` rejects, does not follow redirects, and caps the
 * size. A file that isn't there reads as empty. raw.githubusercontent.com goes
 * through the GitHub backend proxy, so that private repositories work.
 */
export async function fetchSchemaRef(
  url: string,
  gitHubApi: GitHubApi,
): Promise<string> {
  if (!isAllowedSchemaRefUrl(url)) {
    throw new Error(`Refusing to fetch schema reference ${url}`);
  }

  if (url.startsWith('https://raw.githubusercontent.com/')) {
    const content = await gitHubApi.fetchRawContent(url);
    if (content && content.length > MAX_SCHEMA_REF_LENGTH) {
      throw tooLarge();
    }
    return content ?? '';
  }

  const response = await fetch(url, {
    redirect: 'error',
    credentials: 'omit',
  });
  if (!response.ok) {
    return '';
  }
  return readCapped(response);
}
