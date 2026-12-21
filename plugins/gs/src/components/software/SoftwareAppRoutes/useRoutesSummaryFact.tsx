import { useState } from 'react';
import { Link, Text } from '@backstage/ui';
import { type Fact, StatusDot } from '@giantswarm/backstage-plugin-ui-react';
import {
  CERTIFICATE_EXPIRY_WARNING_DAYS,
  type ExpiringCertificate,
  expiringCertificatesOf,
} from '../routeCertificates';
import { useSoftwareLinks } from '../SoftwareLinks';
import { useCurrentSoftwareApp } from '../useCurrentSoftwareApp';
import { useSoftwareAppRoutes } from '../useSoftwareAppRoutes';

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/**
 * The certificates to look at, in a phrase: "1 certificate expires in 5
 * days", "2 certificates expire within 14 days", "1 certificate expired".
 */
export function expiryPhrase(
  expiring: readonly ExpiringCertificate[],
): string | undefined {
  const expired = expiring.filter(cert => cert.state.expiry === 'expired');
  const soon = expiring.filter(cert => cert.state.expiry === 'soon');
  const parts: string[] = [];
  if (expired.length > 0) {
    parts.push(`${plural(expired.length, 'certificate')} expired`);
  }
  if (soon.length === 1) {
    // "Expires in 5 days", "Not ready · expires in 3 days": its expiry.
    const label = soon[0].state.label.toLowerCase();
    parts.push(`1 certificate ${label.slice(label.indexOf('expires'))}`);
  } else if (soon.length > 1) {
    parts.push(
      `${soon.length} certificates expire within ${CERTIFICATE_EXPIRY_WARNING_DAYS} days`,
    );
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/**
 * The Overview's line on the app's routes, for its Status panel: "4
 * hostnames", a link to the Routes tab, then the certificates that expired
 * or expire soon. Only where the tab exists (`enabled`, where the
 * environment has Mimir) and once the routes were read: nothing while
 * they are read, nothing when there are none, and a muted "Routes could
 * not be read" where they could not (the tab says why). Where the routes
 * are every route of the namespace (not matched to the app), it says "In
 * namespace <ns>:" before the count. Its reads run
 * beside the Overview's and wait for none of them.
 */
export function useRoutesSummaryFact(enabled: boolean): Fact | undefined {
  const { view, address } = useCurrentSoftwareApp();
  const links = useSoftwareLinks();
  const [now] = useState(() => Date.now());
  const routes = useSoftwareAppRoutes(view, {
    enabled: enabled && Boolean(view.data.clusterName),
  });
  if (!enabled || !links || !view.data.clusterName) return undefined;
  const href = `${links.app(address)}/routes`;

  if (routes.error && !routes.hasRead) {
    return {
      label: 'Routes',
      value: (
        <Text variant="body-medium" color="secondary">
          Routes could not be read · <Link href={href}>See Routes</Link>
        </Text>
      ),
    };
  }
  if (routes.isLoading || routes.hostnames.length === 0) return undefined;

  const expiry = expiryPhrase(expiringCertificatesOf(routes.hostnames, now));
  const expired = /expired/.test(expiry ?? '');
  return {
    label: 'Routes',
    value: (
      <span
        style={{
          display: 'inline-flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          columnGap: 'var(--bui-space-2)',
        }}
      >
        {/* Every route of the namespace, not matched to the app: say so. */}
        {routes.matching === 'namespace' && (
          <Text variant="body-medium">
            In namespace {view.workloadNamespace}:
          </Text>
        )}
        <Link href={href} variant="body-medium">
          {plural(routes.hostnames.length, 'hostname')}
        </Link>
        {expiry ? (
          <StatusDot
            tone={expired ? 'danger' : 'warning'}
            label={expiry}
            wrap
          />
        ) : null}
      </span>
    ),
  };
}
