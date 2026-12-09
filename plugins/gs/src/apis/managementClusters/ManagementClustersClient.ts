import { DiscoveryApi, FetchApi } from '@backstage/core-plugin-api';
import {
  FleetAccessResponse,
  ManagementClusterVersionsResponse,
  SUBJECT_TOKEN_HEADER,
} from '@giantswarm/backstage-plugin-gs-common';
import { asLoginRequestCallerApi } from '../auth/loginRequestCaller';
import { GSAuthProvidersApi } from '@giantswarm/backstage-plugin-gs-react';
import { ManagementClustersApi } from './types';

/** Thrown when the person has no main portal session to read with. */
function sessionExpired(): Error {
  const error = new Error(
    'The portal session expired: sign in to the portal again',
  );
  error.name = 'PortalSessionExpiredError';
  return error;
}

export class ManagementClustersClient implements ManagementClustersApi {
  constructor(
    private readonly options: {
      discoveryApi: DiscoveryApi;
      fetchApi: FetchApi;
      /** Owns the main login, whose ID token the backend reads with. */
      authProvidersApi: Pick<GSAuthProvidersApi, 'getMainAuthApi'>;
    },
  ) {}

  getAccess(): Promise<FleetAccessResponse> {
    return this.get('/installations/access', false, 'cluster access');
  }

  getVersions({
    interactive,
  }: {
    interactive: boolean;
  }): Promise<ManagementClusterVersionsResponse> {
    return this.get(
      '/installations/versions',
      interactive,
      'management cluster versions',
    );
  }

  private async get<T>(
    path: string,
    interactive: boolean,
    what: string,
  ): Promise<T> {
    const { discoveryApi, fetchApi, authProvidersApi } = this.options;
    const [idToken, baseUrl] = await Promise.all([
      asLoginRequestCallerApi(
        'installations-versions',
        authProvidersApi.getMainAuthApi(),
      ).getIdToken({ optional: !interactive }),
      discoveryApi.getBaseUrl('gs'),
    ]);
    if (!idToken) {
      throw sessionExpired();
    }
    const response = await fetchApi.fetch(`${baseUrl}${path}`, {
      headers: { [SUBJECT_TOKEN_HEADER]: idToken },
    });
    if (!response.ok) {
      const error = new Error(
        `The portal could not read the ${what} (HTTP ${response.status})`,
      );
      if (response.status === 403) {
        error.name = 'ForbiddenError';
      }
      throw error;
    }
    return response.json();
  }
}
