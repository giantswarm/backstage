import { type ReactNode, useCallback, useState } from 'react';
import {
  Alert,
  Cell,
  type ColumnConfig,
  Flex,
  Table,
  Text,
} from '@backstage/ui';
import {
  CellSkeleton,
  CopyableErrorAlert,
  ExternalLink,
  type FittingTier,
  StackedRowList,
  StatusDot,
  useFittingColumns,
} from '@giantswarm/backstage-plugin-ui-react';
import type { HttpRouteHostname } from '../../hooks/useMimirHttpRouteHostnames';
import { PlatformCellLines } from '../../platform/PlatformCellLines';
import { useGatewayTableStyles } from '../../platform/hooks';
import {
  type RouteMatching,
  useSoftwareAppRoutes,
} from '../useSoftwareAppRoutes';
import {
  certificateDescription,
  certificateStateOf,
  expiringCertificatesOf,
  isLinkableHostname,
  routeGroupVersion,
} from '../routeCertificates';
import { OtherAppsReadAlert } from '../OtherAppsReadAlert';
import { useCurrentSoftwareApp } from '../useCurrentSoftwareApp';

const WRAP = { overflowWrap: 'anywhere', minWidth: 0 } as const;

/** Each column's least width, in px: a hostname, "Ready · expires in 62 days". */
const MIN_WIDTHS: Record<string, number> = {
  hostname: 200,
  certificate: 220,
  route: 140,
};

/** Left out first, its value named under the hostname. */
const DROP_FIRST = ['route'] as const;

type HostnameRow = HttpRouteHostname & { id: string };

/** How the certificate reads went, for its cells. */
type CertificatesRead = { isLoading: boolean; failed: boolean };

/** The route (or routes) a hostname comes from: "storefront", "a, b". */
function routeNamesOf(row: HttpRouteHostname): string {
  return row.labels.name || '—';
}

function Hostname({ hostname }: { hostname: string }) {
  if (!isLinkableHostname(hostname)) {
    return (
      <Text variant="body-medium" style={WRAP}>
        {hostname || '—'}
      </Text>
    );
  }
  return (
    <ExternalLink
      href={`https://${hostname}/`}
      variant="body-medium"
      display="inline"
    >
      <span style={WRAP}>{hostname}</span>
    </ExternalLink>
  );
}

/**
 * A hostname's certificate: its state with the expiry in words, and which
 * Certificate it is under it; a skeleton while the certificates are read, a
 * dash where they could not be (the alert above says why).
 */
function Certificate({
  row,
  read,
  now,
}: {
  row: HttpRouteHostname;
  read: CertificatesRead;
  now: number;
}) {
  if (!row.cert && read.isLoading) {
    return <CellSkeleton width="70%" variant="body-medium" />;
  }
  if (!row.cert) {
    return (
      <Text variant="body-medium" color="secondary">
        {read.failed ? '—' : 'Not found'}
      </Text>
    );
  }
  const state = certificateStateOf(row.cert, now);
  return (
    <PlatformCellLines
      title={<StatusDot tone={state.tone} label={state.label} wrap />}
      description={certificateDescription(row.cert)}
    />
  );
}

/** The certificate in a phrase, for a stacked row's status. */
function certificateStatus(
  row: HttpRouteHostname,
  read: CertificatesRead,
  now: number,
): ReactNode {
  if (!row.cert) {
    if (read.isLoading) return <CellSkeleton width={120} />;
    return (
      <Text variant="body-small" color="secondary">
        {read.failed ? 'Certificate not read' : 'No certificate found'}
      </Text>
    );
  }
  const state = certificateStateOf(row.cert, now);
  return <StatusDot tone={state.tone} label={state.label} wrap />;
}

/**
 * The hostnames, a row each: the hostname, a link to it in a new tab; its
 * certificate; the route it comes from. Narrower, the route goes under the
 * hostname; then the rows stack.
 */
function HostnamesTable({
  rows,
  isLoading,
  read,
  now,
  emptyState,
}: {
  rows: HostnameRow[];
  isLoading: boolean;
  read: CertificatesRead;
  now: number;
  emptyState: ReactNode;
}) {
  const classes = useGatewayTableStyles();
  const columnsFor = useCallback(
    (tier: FittingTier): ColumnConfig<HostnameRow>[] => {
      const isNarrow = tier !== 'full';
      return [
        {
          id: 'hostname',
          label: 'Hostname',
          isRowHeader: true,
          defaultWidth: '1.3fr',
          cell: row => (
            <Cell>
              <PlatformCellLines
                title={<Hostname hostname={row.hostname} />}
                description={
                  isNarrow ? `route ${routeNamesOf(row)}` : undefined
                }
              />
            </Cell>
          ),
        },
        {
          id: 'certificate',
          label: 'Certificate',
          defaultWidth: '1.4fr',
          cell: row => (
            <Cell>
              <Certificate row={row} read={read} now={now} />
            </Cell>
          ),
        },
        {
          id: 'route',
          label: 'Route',
          defaultWidth: '0.8fr',
          cell: row => (
            <Cell>
              <PlatformCellLines
                title={routeNamesOf(row)}
                description={routeGroupVersion(row.labels)}
              />
            </Cell>
          ),
        },
      ];
    },
    [read, now],
  );
  const fit = useFittingColumns(columnsFor, {
    minWidths: MIN_WIDTHS,
    dropFirst: DROP_FIRST,
  });

  return (
    <div ref={fit.ref} className={classes.table}>
      {fit.isCompact && !isLoading ? (
        <StackedRowList
          aria-label="Hostnames"
          emptyState={emptyState}
          rows={rows.map(row => ({
            id: row.id,
            title: <Hostname hostname={row.hostname} />,
            status: certificateStatus(row, read, now),
            facts: [
              `route ${routeNamesOf(row)}`,
              row.cert ? row.cert.certName : undefined,
            ],
          }))}
        />
      ) : (
        <Table<HostnameRow>
          aria-label="Hostnames"
          columnConfig={fit.columns}
          data={isLoading ? undefined : rows}
          isPending={isLoading}
          pagination={{ type: 'none' }}
          emptyState={emptyState}
        />
      )}
    </div>
  );
}

/** A certificate past or close to its expiry, said above the table. */
function ExpiryAlerts({
  hostnames,
  now,
}: {
  hostnames: HttpRouteHostname[];
  now: number;
}) {
  const expiring = expiringCertificatesOf(hostnames, now);
  return (
    <>
      {expiring.map(cert => (
        <Alert
          key={cert.key}
          status={cert.state.expiry === 'expired' ? 'danger' : 'warning'}
          icon
          title={`Certificate ${cert.certName}: ${cert.state.label.toLowerCase()}`}
          description={`It serves ${cert.hostnames.join(', ')}.`}
        />
      ))}
    </>
  );
}

/** Why the routes are those of the namespace, not matched to the app. */
function fallbackReason({
  backendsError,
  workloadsErrors,
  releasesErrors,
  clusterName,
  installationName,
}: {
  backendsError: Error | null;
  workloadsErrors: readonly Error[];
  releasesErrors: readonly Error[];
  clusterName: string;
  installationName: string;
}): string {
  if (backendsError) return 'the routes’ backends could not be read';
  if (workloadsErrors.length > 0) {
    return `the workloads of ${clusterName} could not be read`;
  }
  if (releasesErrors.length > 0) {
    return `the other apps of ${installationName} could not be read`;
  }
  return `${clusterName}’s metrics name no route backends`;
}

export type SoftwareAppRoutesContentProps = {
  installationName: string;
  /** The app's name, which the routes are matched to. */
  appName: string;
  /** By the routes' backend Services, every route of the namespace, or not yet. */
  matching: RouteMatching;
  /** The routes' backends could not be read. */
  backendsError: Error | null;
  /** The cluster's workloads could not be read. */
  workloadsErrors: readonly Error[];
  /** Whether they were read once: an error is then a re-read's. */
  workloadsRead: boolean;
  /** The installation's Apps or HelmReleases could not be listed. */
  releasesErrors: readonly Error[];
  /** Whether they were listed once: an error is then a re-read's. */
  releasesRead: boolean;
  clusterName: string | undefined;
  namespace: string;
  hostnames: HttpRouteHostname[];
  isLoading: boolean;
  error: Error | null;
  /** Whether the hostnames were read once: a later failure is a re-read's. */
  hasRead: boolean;
  certificatesLoading: boolean;
  certificatesError: Error | null;
  /** Whether every certificate read answered once, as `hasRead`. */
  certificatesRead: boolean;
  /** The time certificates' expiry is counted from, in ms. */
  now: number;
};

/**
 * The Routes tab's content: the hostnames of the HTTPRoutes in the app's
 * namespace on its cluster, each with its certificate. Data loading lives in
 * {@link SoftwareAppRoutes}.
 */
export function SoftwareAppRoutesContent({
  installationName,
  appName,
  matching,
  backendsError,
  workloadsErrors,
  workloadsRead,
  releasesErrors,
  releasesRead,
  clusterName,
  namespace,
  hostnames,
  isLoading,
  error,
  hasRead,
  certificatesLoading,
  certificatesError,
  certificatesRead,
  now,
}: SoftwareAppRoutesContentProps) {
  if (!clusterName) {
    return (
      <Text variant="body-medium" color="secondary">
        The cluster this app runs on is not known, so its routes cannot be read.
      </Text>
    );
  }
  const where = `namespace ${namespace} on ${clusterName}`;
  const rows = hostnames.map(entry => ({ ...entry, id: entry.hostname }));
  // A failed re-read keeps what the last read found: only a read that never
  // answered leaves a dash.
  const read = {
    isLoading: certificatesLoading,
    failed: Boolean(certificatesError) && !certificatesRead,
  };

  return (
    <Flex direction="column" gap="4">
      {matching === 'backends' && (
        <Text variant="body-medium" color="secondary">
          The hostnames of the Gateway API HTTPRoutes in {where} that send
          traffic to a Service of {appName}, from {installationName}&apos;s
          metrics.
        </Text>
      )}
      {/* While the match is read, no claim either way: the table is pending. */}
      {matching === 'pending' && (
        <Text variant="body-medium" color="secondary">
          The hostnames of the Gateway API HTTPRoutes in {where} that send
          traffic to {appName}, from {installationName}&apos;s metrics.
        </Text>
      )}
      {matching === 'namespace' && (
        <Text variant="body-medium" color="secondary">
          The hostnames of every Gateway API HTTPRoute in {where}, from{' '}
          {installationName}&apos;s metrics:{' '}
          {fallbackReason({
            backendsError,
            workloadsErrors: workloadsRead ? [] : workloadsErrors,
            releasesErrors: releasesRead ? [] : releasesErrors,
            clusterName,
            installationName,
          })}
          , so another app&apos;s routes in {namespace} show here too.
        </Text>
      )}
      {backendsError && (
        <CopyableErrorAlert
          title={`Could not read the backends of the routes in ${where}`}
          message={backendsError.message}
        />
      )}
      {workloadsErrors.length > 0 && (
        <CopyableErrorAlert
          title={`Could not ${workloadsRead ? 're-read' : 'read'} the workloads of ${clusterName}`}
          message={[
            workloadsRead
              ? 'The routes are matched to the app as last read, and it keeps trying.'
              : 'The routes cannot be told apart by the Services they send traffic to.',
            ...workloadsErrors.map(e => e.message),
          ].join('\n')}
        />
      )}
      {releasesRead ? (
        releasesErrors.length > 0 && (
          <CopyableErrorAlert
            title={`Could not re-read the other apps of ${installationName}`}
            message={[
              'The routes are matched to the app as last read, and it keeps trying.',
              ...releasesErrors.map(e => e.message),
            ].join('\n')}
          />
        )
      ) : (
        <OtherAppsReadAlert
          installationName={installationName}
          errors={releasesErrors}
          consequence="The routes cannot be told apart by the Services they send traffic to."
        />
      )}
      {error && !hasRead ? (
        <CopyableErrorAlert
          title={`Could not read the routes in ${where}`}
          message={error.message}
        />
      ) : (
        <>
          {error && (
            <CopyableErrorAlert
              title={`Could not re-read the routes in ${where}`}
              message={`The table shows the routes as last read and keeps trying: ${error.message}`}
            />
          )}
          {certificatesError && (
            <CopyableErrorAlert
              title={
                certificatesRead
                  ? `Could not re-read the certificates of the routes in ${where}`
                  : `Could not read the certificates of the routes in ${where}`
              }
              message={
                certificatesRead
                  ? `The certificates show as last read: ${certificatesError.message}`
                  : certificatesError.message
              }
            />
          )}
          {!isLoading && <ExpiryAlerts hostnames={hostnames} now={now} />}
          <HostnamesTable
            rows={rows}
            isLoading={isLoading}
            read={read}
            now={now}
            emptyState={
              <Text variant="body-medium" color="secondary">
                {matching === 'backends'
                  ? `No route in ${where} sends traffic to a Service of ${appName}.`
                  : `No routes in ${where}.`}
              </Text>
            }
          />
          {/* Without a hostname there is no certificate to explain. */}
          {(isLoading || hostnames.length > 0) && (
            <Text variant="body-medium" color="secondary">
              A hostname&apos;s certificate is the one cert-manager issues for
              the Gateway listener its route attaches to (
              <code>gateway-&lt;gateway&gt;-&lt;listener&gt;</code>). Changes
              can take a minute or two to appear.
            </Text>
          )}
        </>
      )}
    </Flex>
  );
}

/**
 * The Routes tab of a Software app's page
 * (`/software/apps/<inst>/<kind>/…/<name>/routes`): the classic deployment
 * page's "Hostnames and certificates", from the same Mimir reads, kept
 * where a route sends traffic to a Service of the app
 * ({@link useSoftwareAppRoutes}); where the cluster names no backends,
 * every route of the namespace, as the classic card lists them.
 */
export function SoftwareAppRoutes() {
  const { view } = useCurrentSoftwareApp();
  const { installationName, clusterName, name } = view.data;
  // The page's time, so an expiry reads the same until the page is left.
  const [now] = useState(() => Date.now());
  const routes = useSoftwareAppRoutes(view);
  return (
    <SoftwareAppRoutesContent
      installationName={installationName}
      appName={name}
      clusterName={clusterName}
      namespace={view.workloadNamespace}
      now={now}
      {...routes}
    />
  );
}
