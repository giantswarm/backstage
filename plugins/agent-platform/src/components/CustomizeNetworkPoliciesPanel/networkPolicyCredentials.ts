import type { AgentManagerEgressPolicy } from '../../lib/agentManager';

/** One credential Secret and key of a policy, with what sends it. */
export type NetworkPolicyCredentialPair = {
  secret: string;
  key: string;
  headers: string[];
  origins: string[];
};

/**
 * A network policy's credential Secrets and keys, once each, with the
 * headers and origins that send each: several destinations may read the same
 * pair. A destination that names no Secret and key (none, or an
 * agent-manager older than giantswarm/agent-manager#371) gives none.
 */
export function credentialPairsOf(
  policy: AgentManagerEgressPolicy,
): NetworkPolicyCredentialPair[] {
  const pairs = new Map<string, NetworkPolicyCredentialPair>();
  for (const destination of policy.destinations) {
    const { credentialSecret: secret, credentialKey: key } = destination;
    if (!secret || !key) {
      continue;
    }
    const id = `${secret}/${key}`;
    const pair = pairs.get(id) ?? { secret, key, headers: [], origins: [] };
    if (
      destination.credentialHeader &&
      !pair.headers.includes(destination.credentialHeader)
    ) {
      pair.headers.push(destination.credentialHeader);
    }
    pair.origins.push(destination.origin);
    pairs.set(id, pair);
  }
  return [...pairs.values()];
}

/**
 * What tells a policy's pairs apart: their headers, or their origins when
 * two pairs have the same headers.
 */
export function credentialPairNames(
  pairs: readonly NetworkPolicyCredentialPair[],
): string[] {
  const byHeaders = pairs.map(pair => pair.headers.join(', '));
  return byHeaders.every(
    (name, index) => name && byHeaders.indexOf(name) === index,
  )
    ? byHeaders
    : pairs.map(pair => pair.origins.join(', '));
}

/** A policy's origins in a line: each with the header the gateway adds. */
export function originsText(policy: AgentManagerEgressPolicy): string {
  return policy.destinations
    .map(destination =>
      destination.credentialHeader
        ? `${destination.origin} (adds ${destination.credentialHeader})`
        : destination.origin,
    )
    .join(', ');
}
