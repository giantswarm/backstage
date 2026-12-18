import { Fragment } from 'react';
import { Flex, Skeleton } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import {
  EmptyStateCard,
  ENTRY_CARD_HEIGHT,
  EntryCard,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  type PlatformEnvironment,
  usePlatformEnvironments,
} from '../hooks/usePlatformEnvironments';
import { usePlatformLinks } from '../PlatformLinks';
import {
  agentPlatformLine,
  kubernetesLine,
  type ReadText,
} from '../utils/environments';

const useStyles = makeStyles({
  list: {
    listStyle: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 'var(--bui-space-3)',
  },
});

/**
 * An environment's line on the list: where it runs, its Kubernetes version
 * and whether the Agent Platform is available there. A failed read says why
 * in a few words, the error's own text on hover.
 */
export function environmentLine(environment: PlatformEnvironment): ReadText[] {
  const where: ReadText[] = [
    environment.providers.length > 0
      ? { text: environment.providers.join(', ') }
      : undefined,
    environment.region ? { text: environment.region } : undefined,
  ].filter((part): part is ReadText => part !== undefined);
  const kubernetes = kubernetesLine(environment.kubernetes);
  return [
    ...where,
    ...(kubernetes ? [kubernetes] : []),
    agentPlatformLine(environment.agentPlatform),
  ];
}

function EnvironmentLine({
  environment,
}: {
  environment: PlatformEnvironment;
}) {
  return (
    <>
      {environmentLine(environment).map((part, index) => (
        <Fragment key={part.text}>
          {index > 0 && ' · '}
          {part.title ? <span title={part.title}>{part.text}</span> : part.text}
        </Fragment>
      ))}
    </>
  );
}

/**
 * The Platform page's Environments tab: one entry per installation the
 * portal knows (`gs.installations`), each opening the environment's page.
 * An installation the person cannot reach is listed too, its reads saying
 * why they failed. Mounted inside a `PlatformLinksProvider` and a react-query
 * client (`PlatformClustersProvider`); without the links it draws nothing.
 */
export function PlatformEnvironmentsPanel() {
  const classes = useStyles();
  const links = usePlatformLinks();
  const { environments, isLoading } = usePlatformEnvironments();

  if (!links) {
    return null;
  }

  if (isLoading) {
    return (
      <Flex direction="column" gap="3" aria-busy="true" aria-label="Loading">
        <Skeleton height={ENTRY_CARD_HEIGHT} />
        <Skeleton height={ENTRY_CARD_HEIGHT} />
      </Flex>
    );
  }

  if (environments.length === 0) {
    return (
      <EmptyStateCard
        title="No environments"
        description="This portal is not connected to any environment."
      />
    );
  }

  return (
    <ul className={classes.list} aria-label="Environments">
      {environments.map(environment => (
        <li key={environment.name}>
          <EntryCard
            href={links.environment(environment.name)}
            title={environment.name}
            description={<EnvironmentLine environment={environment} />}
          />
        </li>
      ))}
    </ul>
  );
}
