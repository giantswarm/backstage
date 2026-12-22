import type { DeploymentData } from '../../deployments/DeploymentsDataProvider';
import {
  appRowKey,
  DEFAULT_SOFTWARE_APP_COLUMNS,
  replicasLabel,
  type SoftwareAppRow,
  sortSoftwareAppRows,
  sourceLabel,
  visibleAppColumnsOf,
} from './softwareAppColumns';

function row(name: string, data: Partial<DeploymentData> = {}): SoftwareAppRow {
  const item: DeploymentData = {
    installationName: 'meadow',
    kind: 'app',
    name,
    version: '',
    attemptedVersion: '',
    apiVersion: '',
    ...data,
  };
  return { ...item, id: appRowKey(item) };
}

describe('visibleAppColumnsOf', () => {
  it('shows the default columns until a person chose', () => {
    expect(visibleAppColumnsOf([])).toEqual([...DEFAULT_SOFTWARE_APP_COLUMNS]);
  });

  it('keeps the list’s own order and only the columns it knows', () => {
    expect(visibleAppColumnsOf(['version', 'name', 'gone', 'status'])).toEqual([
      'status',
      'version',
    ]);
  });

  it('takes another list’s defaults and only the columns it offers', () => {
    expect(visibleAppColumnsOf([], ['status', 'chart'])).toEqual([
      'status',
      'chart',
    ]);
    expect(
      visibleAppColumnsOf(['component', 'chart', 'status'], [], ['status']),
    ).toEqual(['status']);
  });

  it('shows the name alone when every other column was unchecked', () => {
    expect(visibleAppColumnsOf(['name'])).toEqual([]);
  });
});

describe('sortSoftwareAppRows', () => {
  it('puts rows without the value last, whichever way it sorts', () => {
    const rows = [
      row('a', { namespace: 'zeta' }),
      row('b'),
      row('c', { namespace: 'alpha' }),
    ];
    const names = (direction: 'ascending' | 'descending') =>
      sortSoftwareAppRows(rows, { column: 'namespace', direction }).map(
        r => r.name,
      );
    expect(names('ascending')).toEqual(['c', 'a', 'b']);
    expect(names('descending')).toEqual(['a', 'c', 'b']);
  });

  it('sorts versions by their parts', () => {
    const rows = [
      row('a', { version: '1.10.0' }),
      row('b', { version: '1.9.2' }),
      row('c', { version: '1.10.0-rc.1' }),
    ];
    expect(
      sortSoftwareAppRows(rows, {
        column: 'version',
        direction: 'ascending',
      }).map(r => r.name),
    ).toEqual(['b', 'c', 'a']);
  });

  describe('by status', () => {
    const rows = [
      row('kyverno', { status: 'successful' }),
      row('zot', { status: 'failed' }),
      row('grafana', { status: 'pending' }),
      row('none-yet', { status: undefined }),
      row('orders-db', { status: 'suspended' }),
      row('beta', { status: 'mystery' }),
      row('alpha', { status: 'failed' }),
      row('cert-manager', { status: 'successful' }),
      row('alder', { status: 'mystery' }),
    ];
    const sorted = (direction: 'ascending' | 'descending') =>
      sortSoftwareAppRows(rows, { column: 'status', direction }).map(
        r => r.name,
      );

    it('puts what needs a look first: failed, pending, suspended, successful, then any other state, ties by name', () => {
      expect(sorted('ascending')).toEqual([
        'alpha',
        'zot',
        'grafana',
        'orders-db',
        'cert-manager',
        'kyverno',
        'alder',
        'beta',
        'none-yet',
      ]);
    });

    it('reverses the order descending, ties still by name, a row without a state still last', () => {
      expect(sorted('descending')).toEqual([
        'alder',
        'beta',
        'cert-manager',
        'kyverno',
        'orders-db',
        'grafana',
        'alpha',
        'zot',
        'none-yet',
      ]);
    });
  });
});

describe('labels', () => {
  it('says where a chart comes from, or nothing', () => {
    expect(
      sourceLabel(row('a', { sourceKind: 'OCIRepository', sourceName: 'x' })),
    ).toBe('OCIRepository x');
    expect(sourceLabel(row('a'))).toBeUndefined();
  });

  it('says the replicas ready of those wanted', () => {
    expect(
      replicasLabel(row('a', { replicaStatus: { desired: 3, ready: 1 } })),
    ).toBe('1 of 3');
    expect(replicasLabel(row('a'))).toBeUndefined();
  });
});
