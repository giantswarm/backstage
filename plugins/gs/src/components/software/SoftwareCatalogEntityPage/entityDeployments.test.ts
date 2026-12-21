import type { Entity } from '@backstage/catalog-model';
import type { DeploymentData } from '../../deployments/DeploymentsDataProvider';
import {
  chartsPhrase,
  deploysChart,
  entityChartNames,
  entityDeploymentRows,
  hasDeploymentsTab,
} from './entityDeployments';

function entity(charts?: string, tags: string[] = ['helmchart']): Entity {
  return {
    apiVersion: 'backstage.io/v1alpha1',
    kind: 'Component',
    metadata: {
      name: 'thing',
      tags,
      annotations: charts ? { 'giantswarm.io/helmcharts': charts } : {},
    },
  };
}

function row(name: string, data: Partial<DeploymentData> = {}): DeploymentData {
  return {
    installationName: 'meadow',
    kind: 'app',
    name,
    version: '1.0.0',
    attemptedVersion: '1.0.0',
    apiVersion: 'application.giantswarm.io/v1alpha1',
    ...data,
  };
}

describe('hasDeploymentsTab', () => {
  it('is the classic filter: the helmchart tag', () => {
    expect(hasDeploymentsTab(entity('gsoci.azurecr.io/charts/a'))).toBe(true);
    expect(hasDeploymentsTab(entity('gsoci.azurecr.io/charts/a', []))).toBe(
      false,
    );
  });
});

describe('entityChartNames', () => {
  it('names each chart of the annotation once, by its name', () => {
    expect(
      entityChartNames(
        entity(
          'gsoci.azurecr.io/charts/giantswarm/loki,gsoci.azurecr.io/charts/giantswarm/redis , gsoci.azurecr.io/charts/other/loki',
        ),
      ),
    ).toEqual(['loki', 'redis']);
  });

  it('names none without the annotation', () => {
    expect(entityChartNames(entity())).toEqual([]);
  });
});

describe('deploysChart', () => {
  const names = new Set(['loki', 'payments-api']);

  it('matches an App or a HelmRelease by its chart’s name, not its own', () => {
    expect(deploysChart(row('org-loki', { chartName: 'loki' }), names)).toBe(
      true,
    );
    expect(
      deploysChart(
        row('loki', { kind: 'helmrelease', chartName: 'loki-stack' }),
        names,
      ),
    ).toBe(false);
  });

  it('matches no App or HelmRelease whose chart could not be read', () => {
    expect(deploysChart(row('loki', { kind: 'helmrelease' }), names)).toBe(
      false,
    );
  });

  it('matches a workload only Mimir reports by its name or its app.kubernetes.io/name label', () => {
    expect(
      deploysChart(row('payments-api', { kind: 'deployment' }), names),
    ).toBe(true);
    expect(
      deploysChart(
        row('payments', {
          kind: 'deployment',
          kubeLabels: { 'app.kubernetes.io/name': 'payments-api' },
        }),
        names,
      ),
    ).toBe(true);
    expect(deploysChart(row('checkout', { kind: 'deployment' }), names)).toBe(
      false,
    );
  });
});

describe('entityDeploymentRows', () => {
  it('gives a workload only Mimir reports the chart it was matched to', () => {
    const rows = [
      row('payments', {
        kind: 'deployment',
        kubeLabels: { 'app.kubernetes.io/name': 'payments-api' },
      }),
      row('loki', { kind: 'statefulset' }),
    ];
    expect(
      entityDeploymentRows(rows, ['loki', 'payments-api']).map(
        r => r.chartName,
      ),
    ).toEqual(['payments-api', 'loki']);
    // The rows the Apps list holds are left as they are.
    expect(rows.map(r => r.chartName)).toEqual([undefined, undefined]);
  });

  it('keeps the rows of the charts, in their order', () => {
    const rows = [
      row('a', { chartName: 'redis' }),
      row('b', { chartName: 'loki' }),
      row('payments-api', { kind: 'statefulset' }),
    ];
    expect(
      entityDeploymentRows(rows, ['loki', 'payments-api']).map(r => r.name),
    ).toEqual(['b', 'payments-api']);
  });
});

describe('chartsPhrase', () => {
  it('names one chart, or several', () => {
    expect(chartsPhrase(['loki'])).toBe('the chart loki');
    expect(chartsPhrase(['loki', 'redis', 'zot'])).toBe(
      'one of the charts loki, redis or zot',
    );
  });
});
