import { useQueries } from '@tanstack/react-query';
import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';

import { useOrganizationDirectory } from '../components/OrganizationDirectoryProvider';
import {
  type CredentialConnector,
  listCredentialConnectors,
} from '../lib/connectorCredentials';

export type CredentialConnectorRow = CredentialConnector & {
  installation: string;
};

/**
 * The prefix of every installation's and organization's connector
 * credentials: the connectors of the organizations the person is a member
 * of, with the secret each one reads, listed through muster as them. Under
 * `muster`, so no persisted client writes it to the browser's storage.
 */
export const CONNECTOR_CREDENTIALS_QUERY_KEY = [
  'muster',
  'agent-platform',
  'connector-credentials',
];

export function useConnectorCredentials(installations: readonly string[]) {
  const api = useMusterPluginApi();
  const { organizationsOf } = useOrganizationDirectory();
  const sources = installations.flatMap(installation =>
    (organizationsOf(installation)?.organizations ?? []).flatMap(
      organization =>
        organization.permissions?.member
          ? [
              { namespace: organization.namespace, public: false },
              { namespace: organization.publicNamespace, public: true },
            ].flatMap(source =>
              source.namespace
                ? [{ ...source, installation, organization: organization.name }]
                : [],
            )
          : [],
    ),
  );
  return useQueries({
    queries: sources.map(source => ({
      queryKey: [
        ...CONNECTOR_CREDENTIALS_QUERY_KEY,
        source.installation,
        source.namespace,
        source.organization,
        source.public,
      ],
      enabled: Boolean(api),
      retry: false,
      queryFn: async () => {
        if (!api) {
          return [];
        }
        const connectors = await listCredentialConnectors(
          api,
          source.installation,
          {
            organization: source.organization,
            ...(source.public && { public: true }),
          },
        );
        return connectors
          .filter(connector => connector.namespace === source.namespace)
          .map(connector => ({
            ...connector,
            installation: source.installation,
          }));
      },
    })),
    combine: combineConnectorCredentials,
  });
}

function combineConnectorCredentials(
  results: readonly {
    data?: CredentialConnectorRow[];
    isLoading: boolean;
    isError: boolean;
  }[],
) {
  return {
    rows: results.flatMap(result =>
      result.isError ? [] : (result.data ?? []),
    ),
    isLoading: results.some(result => result.isLoading),
    hasError: results.some(result => result.isError),
  };
}
