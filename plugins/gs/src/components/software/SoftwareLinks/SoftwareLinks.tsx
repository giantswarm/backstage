import { createContext, type ReactNode, useContext } from 'react';
import type { CompoundEntityRef } from '@backstage/catalog-model';
import type { ClusterAddress } from '../../clusters/ClusterDetailsPage/useClusterFromUrl';
import type { SoftwareAppAddress } from '../softwareAppAddress';

/**
 * The Software section's addresses, which the app resolves through its route
 * refs: the section lives in the app, its pages in this plugin.
 */
export type SoftwareLinks = {
  /** The section's own address, `/software`. */
  software: string;
  /** The apps list, `/software/apps`. */
  apps: string;
  /**
   * An app's page: `/software/apps/<installation>/<kind>/<namespace>/<name>`
   * for an App or a HelmRelease, and
   * `/software/apps/<installation>/<kind>/<cluster>/<namespace>/<name>` for a
   * workload only Mimir reports.
   */
  app: (address: SoftwareAppAddress) => string;
  /**
   * The catalog list, `/software/catalog`; undefined where the section's
   * catalog is not mounted, and its pages link nowhere.
   */
  catalog?: string;
  /**
   * A catalog entity's page,
   * `/software/catalog/<kind>/<namespace>/<name>`, the kind in lowercase;
   * undefined where the section's catalog is not mounted, and an entity is
   * named without a link.
   */
  entity?: (ref: CompoundEntityRef) => string;
  /**
   * A cluster's page in the Platform section, where the deployment turned it
   * on; undefined otherwise, and a page names the cluster without a link.
   */
  cluster?: (address: ClusterAddress) => string;
};

const SoftwareLinksContext = createContext<SoftwareLinks | undefined>(
  undefined,
);

/** Gives the Software section's pages their links. */
export function SoftwareLinksProvider({
  links,
  children,
}: {
  links: SoftwareLinks;
  children: ReactNode;
}) {
  return (
    <SoftwareLinksContext.Provider value={links}>
      {children}
    </SoftwareLinksContext.Provider>
  );
}

/**
 * The Software section's links; undefined outside a `SoftwareLinksProvider`,
 * where a page draws no link rather than a guessed one.
 */
export function useSoftwareLinks(): SoftwareLinks | undefined {
  return useContext(SoftwareLinksContext);
}
