import { useInstallations } from '@giantswarm/backstage-plugin-gs-react';

const typedUrl = (
  baseDomain: string,
  dashboard: string,
  clusterName: string,
  namespace: string,
  applicationName: string,
): string => {
  const queryStringData = {
    'var-cluster': clusterName,
    'var-namespace': namespace,
    'var-application': applicationName,
  };

  const searchParams = new URLSearchParams(queryStringData);

  return `https://grafana.${baseDomain}${dashboard}?${searchParams.toString()}`;
};

export const useGrafanaDashboardLink = (
  dashboard: string,
  installationName: string,
  clusterName: string,
  namespace: string,
  applicationName: string,
): string | undefined => {
  const { installations } = useInstallations();
  const baseDomain = installations.find(
    installation => installation.name === installationName,
  )?.baseDomain;

  if (!baseDomain) {
    return undefined;
  }

  return typedUrl(
    baseDomain,
    dashboard,
    clusterName,
    namespace,
    applicationName,
  );
};
