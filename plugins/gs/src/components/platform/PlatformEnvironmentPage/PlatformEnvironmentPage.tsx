import type { ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { Link, Skeleton, Text } from '@backstage/ui';
import {
  type BreadcrumbItem,
  EmptyStateCard,
  ExternalLink,
  type Fact,
  FactList,
  Mono,
  ShellPage,
  ShellPageFactsSkeleton,
  useFactTextVariant,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  type PlatformEnvironment,
  usePlatformEnvironments,
} from '../hooks/usePlatformEnvironments';
import { type PlatformLinks, usePlatformLinks } from '../PlatformLinks';
import {
  agentPlatformText,
  kubernetesVersionText,
  type ReadText,
} from '../utils/environments';

/** A value the environment does not have: a dash, the reason for a reader. */
function Absent({ reason }: { reason: string }) {
  const variant = useFactTextVariant();
  return (
    <Text variant={variant} title={reason} aria-label={reason}>
      —
    </Text>
  );
}

/**
 * A live read's value: a skeleton while it is read, the value, a failed
 * read's short reason (its error's text on hover), or a dash.
 */
function ReadValue({
  read,
  isLoading,
  absentReason,
}: {
  read: ReadText | undefined;
  isLoading: boolean;
  absentReason: string;
}) {
  const variant = useFactTextVariant();
  if (isLoading) {
    return <Skeleton width={96} height={16} aria-label="Loading" />;
  }
  if (!read) {
    return <Absent reason={absentReason} />;
  }
  return (
    <Text
      variant={variant}
      color={read.failed ? 'secondary' : undefined}
      title={read.title}
    >
      {read.text}
    </Text>
  );
}

function optional(
  value: string | undefined,
  render?: (v: string) => ReactNode,
) {
  if (!value) {
    return <Absent reason="Not configured in this portal" />;
  }
  return render ? render(value) : value;
}

/** The address of the clusters list narrowed to one environment. */
export function environmentClustersHref(clusters: string, name: string) {
  return `${clusters}?${new URLSearchParams({ environment: name })}`;
}

function factsOf(
  environment: PlatformEnvironment,
  links: PlatformLinks | undefined,
): Fact[] {
  const { kubernetes, agentPlatform } = environment;
  const kubernetesAbsent =
    kubernetes.state === 'absent' ? kubernetes.reason : 'Not known';
  return [
    {
      label: 'Provider',
      value: optional(environment.providers.join(', ') || undefined),
    },
    { label: 'Region', value: optional(environment.region) },
    {
      label: 'Base domain',
      value: optional(environment.baseDomain, domain => <Mono>{domain}</Mono>),
    },
    {
      label: 'Kubernetes version',
      value: (
        <ReadValue
          read={kubernetesVersionText(kubernetes)}
          isLoading={kubernetes.state === 'loading'}
          absentReason={kubernetesAbsent}
        />
      ),
    },
    {
      label: 'Agent Platform',
      value: (
        <ReadValue
          read={agentPlatformText(agentPlatform)}
          isLoading={agentPlatform.state === 'loading'}
          absentReason="Not known"
        />
      ),
    },
    {
      label: 'Grafana',
      value: optional(environment.grafanaUrl, url => (
        <ExternalLink href={url}>{new URL(url).host}</ExternalLink>
      )),
    },
    ...(links
      ? [
          {
            label: 'Clusters',
            value: (
              <Link
                href={environmentClustersHref(links.clusters, environment.name)}
              >
                Clusters in {environment.name}
              </Link>
            ),
          },
        ]
      : []),
  ];
}

function useFrame(name: string) {
  const links = usePlatformLinks();
  const breadcrumbs: BreadcrumbItem[] = [
    { label: 'Platform', href: links?.platform },
    { label: 'Environments', href: links?.environments },
    { label: name },
  ];
  return {
    links,
    frame: {
      breadcrumbs,
      documentTitle: [name, 'Environments', 'Platform'],
    },
  };
}

/**
 * An environment's page in the Platform section,
 * `/platform/environments/<installation>`: what the portal's configuration
 * says of it (provider, region, base domain), its management cluster's
 * Kubernetes version and whether the Agent Platform is available there, both
 * read live as the person, and links to its Grafana and to its clusters.
 * Never the catalog. Mounted inside a `PlatformLinksProvider` and a
 * react-query client (`PlatformClustersProvider`).
 */
export function PlatformEnvironmentPage({ name }: { name: string }) {
  const { environments, isLoading } = usePlatformEnvironments();
  const { links, frame } = useFrame(name);
  const environment = environments.find(entry => entry.name === name);

  if (isLoading) {
    return (
      <ShellPage title={name} {...frame}>
        <ShellPageFactsSkeleton />
      </ShellPage>
    );
  }

  if (!environment) {
    return (
      <ShellPage title={name} {...frame}>
        <EmptyStateCard
          title="Environment not found"
          description={`This portal is not connected to an environment named ${name}.`}
          actions={
            links ? (
              <Link href={links.environments}>Back to environments</Link>
            ) : undefined
          }
        />
      </ShellPage>
    );
  }

  return (
    <ShellPage title={name} {...frame}>
      <FactList facts={factsOf(environment, links)} />
    </ShellPage>
  );
}

/** {@link PlatformEnvironmentPage} at the address's environment. */
export function PlatformEnvironmentRoute() {
  const { name = '' } = useParams<{ name: string }>();
  return <PlatformEnvironmentPage name={name} />;
}
