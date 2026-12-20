import {
  appAddressKey,
  appAddressOf,
  isResourceAppKind,
  isWorkloadAppKind,
} from './softwareAppAddress';

describe('appAddressOf', () => {
  it('addresses an App or a HelmRelease by its resource, whatever cluster it installs to', () => {
    expect(
      appAddressOf({
        installationName: 'meadow',
        kind: 'app',
        clusterName: 'thyme-juniper',
        namespace: 'org-bramble-heather',
        name: 'thyme-juniper-ingress-nginx',
      }),
    ).toEqual({
      installationName: 'meadow',
      kind: 'app',
      namespace: 'org-bramble-heather',
      name: 'thyme-juniper-ingress-nginx',
    });
    expect(
      appAddressOf({
        installationName: 'meadow',
        kind: 'helmrelease',
        clusterName: 'meadow',
        namespace: 'monitoring',
        name: 'grafana-agent',
      }),
    ).toEqual({
      installationName: 'meadow',
      kind: 'helmrelease',
      namespace: 'monitoring',
      name: 'grafana-agent',
    });
  });

  it('addresses a workload alone by the cluster it runs on', () => {
    expect(
      appAddressOf({
        installationName: 'meadow',
        kind: 'deployment',
        clusterName: 'thyme-juniper',
        namespace: 'payments',
        name: 'payments-api',
      }),
    ).toEqual({
      installationName: 'meadow',
      kind: 'deployment',
      cluster: 'thyme-juniper',
      namespace: 'payments',
      name: 'payments-api',
    });
  });

  it('gives no address where a part is missing or the kind is unknown', () => {
    const base = {
      installationName: 'meadow',
      clusterName: 'meadow',
      namespace: 'shop',
      name: 'checkout',
    };
    expect(appAddressOf({ ...base, kind: 'secret' })).toBeUndefined();
    expect(appAddressOf({ ...base, kind: 'app', namespace: undefined })).toBe(
      undefined,
    );
    expect(
      appAddressOf({ ...base, kind: 'daemonset', clusterName: undefined }),
    ).toBeUndefined();
  });
});

describe('the kinds', () => {
  it('tells the two sets apart, with no kind in both', () => {
    expect(isResourceAppKind('app')).toBe(true);
    expect(isResourceAppKind('deployment')).toBe(false);
    expect(isWorkloadAppKind('statefulset')).toBe(true);
    expect(isWorkloadAppKind('helmrelease')).toBe(false);
  });
});

describe('appAddressKey', () => {
  it('differs between a resource and a workload of the same names', () => {
    expect(
      appAddressKey({
        installationName: 'meadow',
        kind: 'app',
        namespace: 'shop',
        name: 'checkout',
      }),
    ).toBe('meadow/app/shop/checkout');
    expect(
      appAddressKey({
        installationName: 'meadow',
        kind: 'deployment',
        cluster: 'meadow',
        namespace: 'shop',
        name: 'checkout',
      }),
    ).toBe('meadow/deployment/meadow/shop/checkout');
  });
});
