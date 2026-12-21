import { useMemo } from 'react';
import { ButtonLink } from '@backstage/ui';

import { useAppDeploymentOffers } from '../../hooks/useAppDeploymentOffer';
import {
  deployableChartsOf,
  type DeployableEntity,
} from '../../lib/appDeployments';

/**
 * Deploy on a catalog entity's page, opening the Deploy flow (`href`): only
 * on an entity whose charts can be deployed (tagged `helmchart-deployable`,
 * its charts named). It shows while the environments are asked, where any
 * of the charts is deployed, and where the person is not signed in to an
 * environment's cluster-manager yet (its allow list is read with their
 * sign-in, which the flow offers), or where an environment could not be read
 * (the flow names it, with Try again). It goes only once every environment
 * answered that it deploys none of them: its cluster-manager does not deploy
 * apps, or no chart's registry is on its allow list.
 */
export function DeployAppButton({
  entity,
  href,
}: {
  entity: DeployableEntity;
  href: string;
}) {
  const charts = useMemo(() => deployableChartsOf(entity), [entity]);
  const offers = useAppDeploymentOffers(charts);
  if (charts.length === 0 || (!offers.isLoading && !offers.mayDeploy)) {
    return null;
  }
  return (
    <ButtonLink href={href} variant="primary">
      Deploy
    </ButtonLink>
  );
}
