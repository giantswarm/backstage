import { HelmRelease } from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  getWorkloadPodPrefix,
  helmReleaseName,
  shortenReleaseName,
} from './getWorkloadIdentifiers';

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
    expect(getWorkloadPodPrefix(release({ targetNamespace: 'apps' }))).toBe(
      'apps-podinfo',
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
