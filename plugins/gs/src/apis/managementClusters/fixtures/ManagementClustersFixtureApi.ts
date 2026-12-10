import { isFixtureInstallation } from '@giantswarm/backstage-plugin-gs-common';
import { getInstallationsConfigSnapshot } from '@giantswarm/backstage-plugin-gs-react';
import { ManagementClustersApi } from '../types';

/**
 * The fixture installations' access: healthy, as the fixture Kubernetes API
 * serves them without a sign-in. Every other installation is left out, so the
 * browser checks it as it would without the backend. Versions are the real
 * backend's.
 */
export function managementClustersFixtureApi(
  real: ManagementClustersApi,
): ManagementClustersApi {
  return {
    async getAccess() {
      const fixtures = (getInstallationsConfigSnapshot() ?? []).filter(
        ({ name }) => isFixtureInstallation(name),
      );
      return {
        installations: Object.fromEntries(
          fixtures.map(({ name }) => [name, { state: 'healthy' as const }]),
        ),
        readInBrowser: [],
      };
    },
    getVersions: options => real.getVersions(options),
  };
}
