import { HelmRelease } from '@giantswarm/backstage-plugin-kubernetes-react';
import { SOFTWARE_STATUS_OPTIONS } from '../../software/softwareStatus';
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
    [[{ type: 'Reconciling', status: 'True' }], 'reconciling', 'pending'],
  ])('reads %j as %s', (conditions, status, aggregated) => {
    const release = helmRelease(conditions);
    expect(getStatus(release)).toBe(status);
    expect(getAggregatedStatus(release)).toBe(aggregated);
  });
});

describe('a HelmRelease with a Remediated condition', () => {
  // A rollback after a failed upgrade, with the release Ready again.
  const remediated = helmRelease([
    { type: 'Ready', status: 'True' },
    { type: 'Remediated', status: 'True' },
  ]);

  it('reads as the classic pages always read it, by default', () => {
    expect(getStatus(remediated)).toBe('reconciled');
    expect(getAggregatedStatus(remediated)).toBe('successful');
  });

  it('is Failed for the Software section, as helm-controller counts it', () => {
    expect(getStatus(remediated, SOFTWARE_STATUS_OPTIONS)).toBe('failed');
    expect(getAggregatedStatus(remediated, SOFTWARE_STATUS_OPTIONS)).toBe(
      'failed',
    );
  });
});
