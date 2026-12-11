import { DiscoveryApi, FetchApi } from '@backstage/core-plugin-api';
import { MIMIR_OUTSIDE_MATCHERS_REASON } from '@giantswarm/backstage-plugin-gs-common';
import { MimirQueryError } from './MimirQueryError';
import {
  MimirApi,
  MimirQueryResponse,
  MimirRangeQueryResponse,
} from '@giantswarm/backstage-plugin-gs-react';

export class MimirClient implements MimirApi {
  private readonly discoveryApi: DiscoveryApi;
  private readonly fetchApi: FetchApi;

  constructor(options: { discoveryApi: DiscoveryApi; fetchApi: FetchApi }) {
    this.discoveryApi = options.discoveryApi;
    this.fetchApi = options.fetchApi;
  }

  async query(params: {
    installationName: string;
    query: string;
    oidcToken: string | undefined;
  }): Promise<MimirQueryResponse> {
    const { installationName, query, oidcToken } = params;

    return this.get<MimirQueryResponse>(
      'query',
      { query, installationName },
      oidcToken,
    );
  }

  async queryRange(params: {
    installationName: string;
    query: string;
    start: string;
    end: string;
    step: string;
    oidcToken: string | undefined;
  }): Promise<MimirRangeQueryResponse> {
    const { installationName, query, start, end, step, oidcToken } = params;

    return this.get<MimirRangeQueryResponse>(
      'query_range',
      { query, installationName, start, end, step },
      oidcToken,
    );
  }

  /**
   * The shared request leg. The token travels in `X-Mimir-Token` rather than
   * `Authorization`, which on this hop carries the *Backstage* identity — the
   * same split `KAGENT_AUTH_HEADER` makes for kagent.
   */
  private async get<T>(
    path: 'query' | 'query_range',
    params: Record<string, string>,
    oidcToken: string | undefined,
  ): Promise<T> {
    if (!oidcToken) {
      throw new Error(
        `No OIDC token available for installation "${params.installationName}"`,
      );
    }
    const baseUrl = await this.discoveryApi.getBaseUrl('gs');
    const searchParams = new URLSearchParams(params);

    const response = await this.fetchApi.fetch(
      `${baseUrl}/mimir/${path}?${searchParams.toString()}`,
      {
        headers: {
          'X-Mimir-Token': oidcToken,
        },
      },
    );

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      // A query about another cluster than the one the installation's
      // `mimir.matchers` allow: the backend did not send it, and its answer
      // would have been empty. The page shows what it shows without metrics.
      if (
        response.status === 400 &&
        (errorData as any)?.error?.reason === MIMIR_OUTSIDE_MATCHERS_REASON
      ) {
        return {
          status: 'success',
          data: {
            resultType: path === 'query' ? 'vector' : 'matrix',
            result: [],
          },
        } as T;
      }
      const message =
        (errorData as any)?.error?.message ??
        `Mimir query failed with status ${response.status}`;
      const error = new MimirQueryError(message, {
        status: response.status,
        reason: (errorData as any)?.error?.reason,
      });
      // Mimir refused the query itself (bad PromQL, a range over its limits):
      // the message carries its words, and asking again gets the same answer.
      if (response.status === 400) error.name = 'InputError';
      if (response.status === 401) error.name = 'UnauthorizedError';
      if (response.status === 403) error.name = 'ForbiddenError';
      if (response.status === 404) error.name = 'NotFoundError';
      throw error;
    }

    return response.json() as Promise<T>;
  }
}
