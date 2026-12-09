import { useMemo } from 'react';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- the installations and the Clusters page's target are gs's.
import { useInstallations } from '@giantswarm/backstage-plugin-gs';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- cluster-manager is reached and signed in to through muster.
import { sharedIdentityReason } from '@giantswarm/backstage-plugin-muster';

import {
  useClusterManagerAvailability,
  useInstallationsOfferingState,
} from './useClusterManager';
import { CLUSTER_MANAGER_TOOLS } from '../lib/clusterManager';

export type CreateClusterOffer = {
  /** The installations whose cluster-manager offers `create_cluster`. */
  installations: string[];
  /**
   * Why Create cluster is there but disabled: cluster-manager is listed only
   * on installations whose muster has no per-user sign-in.
   */
  disabledReason?: string;
  /** Still asking muster and cluster-manager. */
  isLoading: boolean;
};

/**
 * Where Create cluster is offered: the installations whose muster registers a
 * cluster-manager that offers `create_cluster`. Where it is listed only on
 * installations whose muster has no per-user sign-in, the action is shown
 * disabled with the reason; nowhere else.
 */
export function useCreateClusterOffer(): CreateClusterOffer {
  const { installations } = useInstallations();
  const names = useMemo(
    () => installations.map(installation => installation.name),
    [installations],
  );
  const availability = useClusterManagerAvailability(names);
  const offering = useInstallationsOfferingState(
    availability.available,
    CLUSTER_MANAGER_TOOLS.createCluster,
  );
  const isLoading = availability.isLoading || offering.isLoading;
  const disabledReason =
    offering.installations.length === 0 &&
    availability.available.length === 0 &&
    !isLoading &&
    availability.sharedIdentity.length > 0
      ? sharedIdentityReason(
          'Clusters are created through cluster-manager',
          availability.sharedIdentity,
        )
      : undefined;
  return {
    installations: offering.installations,
    disabledReason,
    isLoading,
  };
}
