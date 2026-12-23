import { screen, within } from '@testing-library/react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { HelmRelease } from '@giantswarm/backstage-plugin-kubernetes-react';
import { PlatformGitOpsPanel } from './PlatformGitOpsPanel';

jest.mock('@giantswarm/backstage-plugin-flux-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-flux-react'),
  useGitOpsSource: () => ({
    inGit: true,
    isLoading: false,
    url: undefined,
    errorMessage: 'gitrepositories "meadow-management-clusters" is forbidden',
    kustomization: {
      name: 'meadow-management-clusters',
      namespace: 'flux-giantswarm',
    },
    resources: { kustomization: undefined, gitRepository: undefined },
  }),
}));

const release = new HelmRelease(
  {
    apiVersion: 'helm.toolkit.fluxcd.io/v2',
    kind: 'HelmRelease',
    metadata: { name: 'grafana-agent', namespace: 'monitoring' },
    spec: {},
  } as any,
  'meadow',
);

describe('PlatformGitOpsPanel', () => {
  it('says a GitOps source that could not be read, with the reason to copy, and a dash for it', async () => {
    await renderInTestApp(
      <PlatformGitOpsPanel
        resource={release}
        installationName="meadow"
        footnote="Changes to this app go through this repository."
        copyableError
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(
      'Could not read the GitOps source in meadow',
    );
    expect(alert).toHaveTextContent(
      'gitrepositories "meadow-management-clusters" is forbidden',
    );
    expect(
      within(alert).getByRole('button', { name: 'Copy error' }),
    ).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.queryByText('n/a')).not.toBeInTheDocument();
  });

  it('says it in the Source fact by default, as the cluster page always has', async () => {
    await renderInTestApp(
      <PlatformGitOpsPanel
        resource={release}
        installationName="meadow"
        footnote="Changes to this cluster go through this repository."
      />,
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Could not read the GitOps source in meadow'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('—')).not.toBeInTheDocument();
  });
});
