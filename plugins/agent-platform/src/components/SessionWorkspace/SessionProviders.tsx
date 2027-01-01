import { Skeleton, Text } from '@backstage/ui';

import { useAgentProviderApps } from '../../hooks/useAgentProviderApps';
import { Section } from './Section';

const TITLE = 'Acting as you on';

/**
 * The services the session's agent reaches with the person's own login. kagent
 * 1.x names them on the Session (`providers`); on kagent 2 they are read from
 * the EgressPolicies of its agent. Nothing when there are none.
 */
export function SessionProviders({
  installation,
  agent,
  providers,
}: {
  installation: string;
  agent?: { namespace: string; name: string };
  providers?: string[];
}) {
  const read = useAgentProviderApps(
    installation,
    providers ? undefined : agent,
  );
  if (providers) {
    return providers.length > 0 ? (
      <Section title={TITLE}>
        <Text variant="body-medium">{providers.join(', ')}</Text>
      </Section>
    ) : null;
  }
  if (read.isLoading) {
    return (
      <Section title={TITLE}>
        <Skeleton width="40%" height={16} />
      </Section>
    );
  }
  if (read.failure) {
    return (
      <Section title={TITLE}>
        <Text variant="body-medium" color="secondary">
          This could not be read: {read.failure}
        </Text>
      </Section>
    );
  }
  return read.apps.length > 0 ? (
    <Section title={TITLE}>
      <Text variant="body-medium">
        {read.apps
          .map(app =>
            app.status === 'connected'
              ? app.name
              : `${app.name} (not connected)`,
          )
          .join(', ')}
      </Text>
    </Section>
  ) : null;
}
