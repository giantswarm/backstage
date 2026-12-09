import { toastApiRef, useApi } from '@backstage/frontend-plugin-api';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- the installations and the Clusters page's target are gs's.
import { useClusterPageTarget } from '@giantswarm/backstage-plugin-gs';

import { DeleteClusterAction } from '../ClusterActions';

/**
 * **Delete** in the header of the Platform section's cluster page, by the
 * classic page's rule (`DeleteClusterAction`): a cluster `create_cluster`
 * made, where the installation's cluster-manager offers `delete_cluster`;
 * disabled, saying why, where its muster has no per-user sign-in. Once the
 * deletion is under way it says so and calls `onDeleted`, where the app
 * leaves for the clusters list. Renders inside the page's cluster provider,
 * which `useClusterPageTarget` reads.
 */
export function DeleteClusterButton({ onDeleted }: { onDeleted: () => void }) {
  const toastApi = useApi(toastApiRef);
  const name = useClusterPageTarget()?.name;
  return (
    <DeleteClusterAction
      onDeleted={() => {
        toastApi.post({
          title: name
            ? `${name} is being deleted`
            : 'The cluster is being deleted',
          description:
            'helm-controller uninstalls it; the list shows it until it is gone.',
          status: 'success',
          timeout: 8000,
        });
        onDeleted();
      }}
    />
  );
}
