import { fetchApiRef, useApi } from '@backstage/core-plugin-api';
import { useIsRestoring, useQuery } from '@tanstack/react-query';
import { isAwaitingData } from '@giantswarm/backstage-plugin-ui-react';
import { useMemo } from 'react';
import { useInstallations } from '@giantswarm/backstage-plugin-gs-react';

const STATUS_CHECK_TIMEOUT = 5000;
const STATUS_CHECK_INTERVAL = 20000;
export const useDisabledInstallations = () => {
  const isRestoring = useIsRestoring();
  const fetchApi = useApi(fetchApiRef);
  const { installations } = useInstallations();

  // Installation name -> `backendUrl` override, derived reactively from the
  // loaded installations so this updates once they arrive after sign-in.
  const baseUrlOverrides = useMemo(() => {
    const overrides: Record<string, string> = {};
    for (const installation of installations) {
      if (installation.backendUrl) {
        overrides[installation.name] = installation.backendUrl;
      }
    }
    return overrides;
  }, [installations]);

  const uniqueEndpoints = useMemo(
    () => Array.from(new Set(Object.values(baseUrlOverrides))),
    [baseUrlOverrides],
  );

  const {
    data: endpointStatuses,
    isPending,
    fetchStatus,
  } = useQuery({
    queryKey: ['installations', 'status', ...uniqueEndpoints],
    queryFn: async () => {
      const requestPromises = uniqueEndpoints.map(endpoint => {
        const statusEndpoint = `${endpoint}/.backstage/health/v1/readiness`;
        return fetchApi.fetch(statusEndpoint, {
          signal: AbortSignal.timeout(STATUS_CHECK_TIMEOUT),
        });
      });

      const results = await Promise.allSettled(requestPromises);
      return Object.fromEntries(
        results.map((result, idx) => [
          uniqueEndpoints[idx],
          result.status === 'fulfilled',
        ]),
      );
    },
    retry: false,
    refetchInterval: STATUS_CHECK_INTERVAL,
  });
  const isLoadingEndpointStatuses = isAwaitingData({ isPending, fetchStatus });

  const disabledInstallations = useMemo(() => {
    const installationsWithBaseUrlOverrides = Object.keys(baseUrlOverrides);

    return installationsWithBaseUrlOverrides.filter(installationName => {
      const endpoint = baseUrlOverrides[installationName];
      return !endpointStatuses || endpointStatuses[endpoint] === false;
    });
  }, [baseUrlOverrides, endpointStatuses]);

  return {
    isLoading: isRestoring || isLoadingEndpointStatuses,
    disabledInstallations,
  };
};
