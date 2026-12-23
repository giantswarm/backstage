import { useRouteRef } from '@backstage/frontend-plugin-api';
import { Skeleton } from '@backstage/ui';

import { useModelHosting } from '../../hooks/useModelHosting';
import { servingRouteRef } from '../../routes';
import {
  ENTRY_CARD_HEIGHT,
  EntryCard,
} from '@giantswarm/backstage-plugin-ui-react';
import { ModelHostingHintText } from '../ModelHostingHint';
import { useServing } from '../ServingProvider';

/**
 * The way into Model hosting on Customize › Models, between the tabs and the
 * search: one link over the whole row where hosting is offered
 * (`useModelHosting`), else `ModelHostingHint`'s line saying what turns it
 * on, in the same place. That line is its text alone
 * (`ModelHostingHintText`): this component already holds the reads, and a
 * hint mounted anew each time they settle would start them over. While they
 * are read, a placeholder of the row's height holds its place, so the
 * search, the action and the list below don't move down when they answer.
 * Nothing when this app mounts no Model hosting page. Must be mounted inside
 * a `ServingProvider` and the plugin's QueryClientProvider.
 */
export function ModelHostingEntry() {
  const servingRoute = useRouteRef(servingRouteRef);
  const hosting = useModelHosting(useServing());
  if (!servingRoute) {
    return null;
  }
  if (hosting.isLoading) {
    return (
      <div aria-hidden data-testid="model-hosting-placeholder">
        <Skeleton
          width="100%"
          height={ENTRY_CARD_HEIGHT}
          style={{ borderRadius: 'var(--bui-radius-3)' }}
        />
      </div>
    );
  }
  if (!hosting.available) {
    return <ModelHostingHintText />;
  }
  return (
    <EntryCard
      href={servingRoute()}
      title="Model hosting"
      description="Run models on your own cluster nodes, so data stays in your clusters and cost is based on capacity, not tokens."
    />
  );
}
