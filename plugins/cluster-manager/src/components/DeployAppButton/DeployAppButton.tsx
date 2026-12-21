import { ButtonLink } from '@backstage/ui';

import { useAppDeploymentOffer } from '../../hooks/useAppDeploymentOffer';
import {
  deployableChartsOf,
  type DeployableEntity,
} from '../../lib/appDeployments';

/**
 * Deploy on a catalog entity's page, opening the Deploy flow (`href`): only
 * on an entity whose chart can be deployed (tagged `helmchart-deployable`,
 * its chart named). It shows while the environments are asked, and goes
 * once every one has answered that it does not deploy the chart: its
 * cluster-manager does not deploy apps, or the registry is not on its allow
 * list.
 */
export function DeployAppButton({
  entity,
  href,
}: {
  entity: DeployableEntity;
  href: string;
}) {
  const [chart] = deployableChartsOf(entity);
  const offer = useAppDeploymentOffer(chart);
  if (!chart || (!offer.isLoading && offer.installations.length === 0)) {
    return null;
  }
  return (
    <ButtonLink href={href} variant="primary">
      Deploy
    </ButtonLink>
  );
}
