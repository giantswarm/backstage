import { Cluster } from '@giantswarm/backstage-plugin-kubernetes-react';
import { clusterPageTargetOf } from './clusterPageTargetOf';

function createCluster(labels?: Record<string, string>) {
  return new Cluster(
    {
      apiVersion: 'cluster.x-k8s.io/v1beta2',
      kind: 'Cluster',
      metadata: {
        name: 'demo1',
        namespace: 'org-acme',
        ...(labels && { labels }),
      },
      spec: {},
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any,
    'inst-1',
  );
}

describe('clusterPageTargetOf', () => {
  it('names the HelmRelease that rendered the cluster', () => {
    const target = clusterPageTargetOf({
      installationName: 'inst-1',
      cluster: createCluster({
        'helm.toolkit.fluxcd.io/name': 'demo1',
        'helm.toolkit.fluxcd.io/namespace': 'org-acme',
      }),
      isDeleting: false,
    });

    expect(target).toMatchObject({
      installationName: 'inst-1',
      name: 'demo1',
      namespace: 'org-acme',
      organization: 'acme',
      helmRelease: { name: 'demo1', namespace: 'org-acme' },
    });
  });

  it('names no HelmRelease for a cluster without helm-controller labels', () => {
    const target = clusterPageTargetOf({
      installationName: 'inst-1',
      cluster: createCluster({
        'kustomize.toolkit.fluxcd.io/name': 'flux',
        'kustomize.toolkit.fluxcd.io/namespace': 'default',
      }),
      isDeleting: false,
    });

    expect(target?.helmRelease).toBeUndefined();
  });

  it('is undefined while the cluster loads', () => {
    const target = clusterPageTargetOf({
      installationName: 'inst-1',
      isDeleting: false,
    });

    expect(target).toBeUndefined();
  });
});
