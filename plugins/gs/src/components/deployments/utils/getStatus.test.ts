import { HelmRelease } from '@giantswarm/backstage-plugin-kubernetes-react';
import { getAggregatedStatus, getStatus } from './getStatus';

const helmRelease = (conditions: { type: string; status: string }[]) =>
  new HelmRelease(
    {
      apiVersion: 'helm.toolkit.fluxcd.io/v2',
      kind: 'HelmRelease',
      metadata: { name: 'loki', namespace: 'logging' },
      spec: {},
      status: { conditions },
    } as any,
    'meadow',
  );

describe('getStatus of a HelmRelease', () => {
  it.each([
    [[{ type: 'Ready', status: 'True' }], 'reconciled', 'successful'],
    [[{ type: 'Ready', status: 'False' }], 'failed', 'failed'],
    [
      [
        { type: 'Stalled', status: 'True' },
        { type: 'Ready', status: 'Unknown' },
      ],
      'stalled',
      'failed',
    ],
    // helm-controller counts any Remediated condition as an error.
    [
      [
        { type: 'Ready', status: 'True' },
        { type: 'Remediated', status: 'True' },
      ],
      'failed',
      'failed',
    ],
    [[{ type: 'Reconciling', status: 'True' }], 'reconciling', 'pending'],
  ])('reads %j as %s', (conditions, status, aggregated) => {
    const release = helmRelease(conditions);
    expect(getStatus(release)).toBe(status);
    expect(getAggregatedStatus(release)).toBe(aggregated);
  });
});
