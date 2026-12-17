import {
  isFixtureInstallation,
  type ManagementClusterVersionsResponse,
} from '@giantswarm/backstage-plugin-gs-common';
import { fixtureScenario } from '@giantswarm/backstage-plugin-gs-common/fixtures';
import { getInstallationsConfigSnapshot } from '@giantswarm/backstage-plugin-gs-react';
import { ManagementClustersApi } from '../types';

/**
 * The fixture installation the backend cannot read in `mixed-fleet`, as an
 * installation whose API server does not answer: the scenario's
 * installation whose API groups cannot be read either.
 */
const UNREACHABLE_IN_MIXED_FLEET = 'tarragon';

/**
 * The fixture installations' versions: the browser reads each through the
 * fixture Kubernetes API, as it does an installation with its own sign-in,
 * except in `mixed-fleet`, where the backend reports `tarragon`'s read as
 * timed out. The other installations' versions are the real backend's.
 */
async function fixtureVersions(
  real: ManagementClustersApi,
  options: { interactive: boolean },
): Promise<ManagementClusterVersionsResponse> {
  const names = (getInstallationsConfigSnapshot() ?? []).map(
    ({ name }) => name,
  );
  const fixtures = names.filter(isFixtureInstallation);
  const others = names.filter(name => !isFixtureInstallation(name));
  const answer: ManagementClusterVersionsResponse =
    others.length > 0
      ? await real.getVersions(options)
      : { installations: {}, readInBrowser: [] };
  const unreachable =
    fixtureScenario() === 'mixed-fleet' ? [UNREACHABLE_IN_MIXED_FLEET] : [];
  const timedOut = {
    state: 'failed' as const,
    reason: 'Timed out',
    detail: `The API server of ${UNREACHABLE_IN_MIXED_FLEET} did not answer within 10 seconds.`,
  };
  return {
    installations: {
      ...answer.installations,
      ...Object.fromEntries(
        fixtures
          .filter(name => unreachable.includes(name))
          .map(name => [name, { kubernetes: timedOut, release: timedOut }]),
      ),
    },
    readInBrowser: [
      ...answer.readInBrowser,
      ...fixtures.filter(name => !unreachable.includes(name)),
    ],
  };
}

/**
 * The fixture installations' access: healthy, as the fixture Kubernetes API
 * serves them without a sign-in. Every other installation is left out, so the
 * browser checks it as it would without the backend. Their versions: see
 * {@link fixtureVersions}.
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
    getVersions: options => fixtureVersions(real, options),
  };
}
