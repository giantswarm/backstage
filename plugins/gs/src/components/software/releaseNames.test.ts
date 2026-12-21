import {
  App,
  HelmRelease,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { getWorkloadPodPrefix } from '../deployments/utils/getWorkloadIdentifiers';
import {
  appReleaseName,
  helmReleaseName,
  shortenReleaseName,
  softwarePodPrefix,
} from './releaseNames';

const release = (spec: object, status?: object) =>
  new HelmRelease(
    {
      apiVersion: 'helm.toolkit.fluxcd.io/v2',
      kind: 'HelmRelease',
      metadata: { name: 'podinfo', namespace: 'flux-apps' },
      spec,
      status,
    } as any,
    'meadow',
  );

describe('helmReleaseName', () => {
  it('takes spec.releaseName first', () => {
    expect(
      helmReleaseName(release({ releaseName: 'web', targetNamespace: 'apps' })),
    ).toBe('web');
  });

  it('prefixes the target namespace without a release name, as Flux does', () => {
    expect(helmReleaseName(release({ targetNamespace: 'apps' }))).toBe(
      'apps-podinfo',
    );
    expect(softwarePodPrefix(release({ targetNamespace: 'apps' }))).toBe(
      'apps-podinfo',
    );
    // The classic pages read it as they always have.
    expect(getWorkloadPodPrefix(release({ targetNamespace: 'apps' }))).toBe(
      'podinfo',
    );
  });

  it('is the name alone without either', () => {
    expect(helmReleaseName(release({}))).toBe('podinfo');
  });

  it('prefers the name Flux recorded in its history', () => {
    expect(
      helmReleaseName(
        release(
          { targetNamespace: 'apps' },
          { history: [{ name: 'recorded', namespace: 'apps', version: 2 }] },
        ),
      ),
    ).toBe('recorded');
  });
});

describe('shortenReleaseName', () => {
  it('keeps a name of 53 characters or fewer', () => {
    const name = 'a'.repeat(53);
    expect(shortenReleaseName(name)).toBe(name);
  });

  // helm-controller's own cases (internal/release/name_test.go).
  it.each([
    [
      'release-name-with-very-long-name-which-is-longer-than-53-characters',
      'release-name-with-very-long-name-which-i-788ca0d0d7b0',
    ],
    [
      'another-release-name-with-very-long-name-which-is-longer-than-53-characters',
      'another-release-name-with-very-long-name-7e72150d5a36',
    ],
  ])('shortens %s as helm-controller does', (name, shortened) => {
    expect(shortenReleaseName(name)).toBe(shortened);
  });
});

describe('appReleaseName', () => {
  const app = (name: string, inCluster: boolean) =>
    new App(
      {
        apiVersion: 'application.giantswarm.io/v1alpha1',
        kind: 'App',
        metadata: { name, namespace: 'org-shop' },
        spec: { name: 'ingress-nginx', kubeConfig: { inCluster } },
      } as any,
      'meadow',
    );

  it('is the App’s name where it installs in its own cluster', () => {
    expect(
      appReleaseName(app('thyme-juniper-ingress', true), 'thyme-juniper'),
    ).toBe('thyme-juniper-ingress');
  });

  it('drops the workload cluster’s ID as a prefix or a suffix, as app-operator does', () => {
    expect(
      appReleaseName(app('thyme-juniper-ingress', false), 'thyme-juniper'),
    ).toBe('ingress');
    expect(
      appReleaseName(app('ingress-thyme-juniper', false), 'thyme-juniper'),
    ).toBe('ingress');
    expect(appReleaseName(app('ingress', false), 'thyme-juniper')).toBe(
      'ingress',
    );
  });
});
