import type { StatusDotTone } from '@giantswarm/backstage-plugin-ui-react';
import type { HostnameCertInfo } from '../hooks/resolveHostnameCert';
import type { HttpRouteHostname } from '../hooks/useMimirHttpRouteHostnames';

/** Under this many days before it expires, a certificate is a warning. */
export const CERTIFICATE_EXPIRY_WARNING_DAYS = 14;

const DAY_MS = 86_400_000;

/** How a certificate stands: its tone, the words for it, and its expiry. */
export type CertificateState = {
  tone: StatusDotTone;
  /** "Ready · expires in 62 days", "Expires in 5 days", "Expired 2 days ago". */
  label: string;
  /** Past its expiry, or within {@link CERTIFICATE_EXPIRY_WARNING_DAYS}. */
  expiry?: 'expired' | 'soon';
};

function days(count: number): string {
  return `${count} ${count === 1 ? 'day' : 'days'}`;
}

/** "expires in 5 days", "expires today", "expired 2 days ago". */
function expiryText(expiresMs: number, now: number): string {
  const left = Math.round((expiresMs - now) / DAY_MS);
  if (expiresMs <= now) {
    return left === 0 ? 'expired today' : `expired ${days(-left)} ago`;
  }
  return left === 0 ? 'expires today' : `expires in ${days(left)}`;
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The state of a hostname's certificate at `now`, as the classic card reads
 * it, but for one not issued yet (an expiry of 0: "Being issued", neutral):
 * expired or not ready is danger, expiring within
 * {@link CERTIFICATE_EXPIRY_WARNING_DAYS} a warning, ready success. The
 * expiry is in the words, so it shows without a tooltip.
 */
export function certificateStateOf(
  cert: HostnameCertInfo,
  now: number,
): CertificateState {
  // cert-manager exports an expiry of 0 while a Certificate has no
  // `notAfter`: it has not been issued yet, which is not an expiry.
  if (cert.expirationSeconds !== undefined && cert.expirationSeconds <= 0) {
    return { tone: 'neutral', label: 'Being issued' };
  }
  const expiresMs =
    cert.expirationSeconds !== undefined
      ? cert.expirationSeconds * 1000
      : undefined;
  const expiry = expiresMs !== undefined ? expiryText(expiresMs, now) : '';
  const isExpired = expiresMs !== undefined && expiresMs <= now;
  const isSoon =
    expiresMs !== undefined &&
    !isExpired &&
    (expiresMs - now) / DAY_MS < CERTIFICATE_EXPIRY_WARNING_DAYS;

  if (isExpired) {
    return { tone: 'danger', label: capitalized(expiry), expiry: 'expired' };
  }
  if (cert.ready === 'False') {
    return {
      tone: 'danger',
      label: ['Not ready', expiry].filter(Boolean).join(' · '),
      ...(isSoon && { expiry: 'soon' as const }),
    };
  }
  if (isSoon) {
    return { tone: 'warning', label: capitalized(expiry), expiry: 'soon' };
  }
  if (cert.ready === 'True') {
    return {
      tone: 'success',
      label: ['Ready', expiry].filter(Boolean).join(' · '),
    };
  }
  return {
    tone: 'neutral',
    label: expiry ? capitalized(expiry) : 'Readiness not known',
  };
}

/** "envoy-gateway-system/gateway-giantswarm-default-https · issued by letsencrypt". */
export function certificateDescription(cert: HostnameCertInfo): string {
  return [
    `${cert.namespace}/${cert.certName}`,
    cert.issuerName ? `issued by ${cert.issuerName}` : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The route's resource group and version, where its series names them. */
export function routeGroupVersion(
  labels: Record<string, string>,
): string | undefined {
  const group = labels.customresource_group;
  const version = labels.customresource_version;
  if (group && version) return `${group}/${version}`;
  return group || version || undefined;
}

/** A certificate close to or past its expiry, with the hostnames it serves. */
export type ExpiringCertificate = {
  key: string;
  certName: string;
  namespace: string;
  state: CertificateState;
  hostnames: string[];
};

/**
 * The certificates among the hostnames' that are expired or expire soon,
 * each once with the hostnames it serves, the expired first.
 */
export function expiringCertificatesOf(
  hostnames: readonly HttpRouteHostname[],
  now: number,
): ExpiringCertificate[] {
  const found = new Map<string, ExpiringCertificate>();
  for (const { hostname, cert } of hostnames) {
    if (!cert) continue;
    const state = certificateStateOf(cert, now);
    if (!state.expiry) continue;
    const key = `${cert.namespace}/${cert.certName}`;
    const entry = found.get(key) ?? {
      key,
      certName: cert.certName,
      namespace: cert.namespace,
      state,
      hostnames: [],
    };
    entry.hostnames.push(hostname);
    found.set(key, entry);
  }
  return [...found.values()].sort((a, b) => {
    if (a.state.expiry !== b.state.expiry) {
      return a.state.expiry === 'expired' ? -1 : 1;
    }
    return a.key.localeCompare(b.key);
  });
}

/** A concrete hostname, which a link can open; a wildcard is not one. */
export function isLinkableHostname(hostname: string): boolean {
  return hostname !== '' && !hostname.includes('*');
}
