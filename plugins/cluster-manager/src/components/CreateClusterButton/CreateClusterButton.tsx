import { ButtonLink } from '@backstage/ui';

import { useCreateClusterOffer } from '../../hooks/useCreateClusterOffer';
import { DisabledCreateCluster } from '../ClusterActions';

/**
 * **Create cluster** on the Platform section's clusters list, opening the
 * create page at `href`. Offered by the same rule as the classic page's
 * button (`useCreateClusterOffer`): where an installation's cluster-manager
 * offers `create_cluster`; disabled, saying why, where cluster-manager is
 * listed only on installations whose muster has no per-user sign-in; nothing
 * elsewhere.
 */
export function CreateClusterButton({ href }: { href: string }) {
  const { installations, disabledReason } = useCreateClusterOffer();
  if (installations.length === 0) {
    return disabledReason ? (
      <DisabledCreateCluster reason={disabledReason} />
    ) : null;
  }
  return (
    <ButtonLink variant="primary" size="small" href={href}>
      Create cluster
    </ButtonLink>
  );
}
