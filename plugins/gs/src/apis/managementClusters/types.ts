import { createApiRef } from '@backstage/core-plugin-api';
import {
  FleetAccessResponse,
  ManagementClusterVersionsResponse,
} from '@giantswarm/backstage-plugin-gs-common';

/**
 * The gs backend's reads of every management cluster as the signed-in
 * person, each in one request.
 */
export interface ManagementClustersApi {
  /**
   * Whether the person can reach each installation's cluster. Answers at
   * once: an installation still being checked is `connecting`, and a later
   * call finds its answer. Never opens a sign-in.
   */
  getAccess(): Promise<FleetAccessResponse>;

  /**
   * Each installation's Kubernetes version and Giant Swarm release. Opens
   * the sign-in only when `interactive` is set.
   */
  getVersions(options: {
    interactive: boolean;
  }): Promise<ManagementClusterVersionsResponse>;
}

export const managementClustersApiRef = createApiRef<ManagementClustersApi>({
  id: 'plugin.gs.management-clusters',
});
