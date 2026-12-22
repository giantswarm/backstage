import { FIXTURE_INSTALLATIONS } from '../fixtureMode';
import {
  CertmanagerCertificateExpirationTimestampSeconds,
  CertmanagerCertificateReadyStatus,
  GatewayApiGatewayInfo,
  GatewayApiHttprouteParentInfo,
  GatewayApiHttprouteRuleBackendInfo,
  GatewayApiHttprouteStatusParentAccepted,
} from '../mimirMetrics';
import { baseDataSet } from './dataSet';
import { gatewayApiSeries, gatewayApiSeriesOf } from './gatewayApiSeries';
import { MAX_NAME_LENGTH } from './names';
import { scenarioDataSet } from './scenarios';

const installation = FIXTURE_INSTALLATIONS[0];

function clustersWith(
  series: ReturnType<typeof gatewayApiSeriesOf>,
  metric: string,
): Set<string> {
  return new Set(
    series
      .filter(s => s.labels.__name__ === metric)
      .map(s => s.labels.cluster_id),
  );
}

function routesOn(
  series: ReturnType<typeof gatewayApiSeriesOf>,
  cluster: string,
): string[] {
  return series
    .filter(
      s =>
        s.labels.__name__ === GatewayApiHttprouteParentInfo.name &&
        s.labels.cluster_id === cluster,
    )
    .map(s => s.labels.name);
}

describe('gatewayApiSeries', () => {
  const data = baseDataSet();
  const series = gatewayApiSeriesOf(data, installation);
  const workload = data.clusters.filter(
    c =>
      c.installation === installation &&
      c.kind === 'workload' &&
      c.state === 'ready',
  );

  it('gives every ready workload cluster a Gateway, the others none', () => {
    const withGateway = clustersWith(series, GatewayApiGatewayInfo.name);
    expect([...withGateway].sort()).toEqual(workload.map(c => c.name).sort());
    const others = data.clusters.filter(
      c =>
        c.installation === installation &&
        (c.kind === 'management' || c.state !== 'ready'),
    );
    expect(others.length).toBeGreaterThan(0);
    expect(others.filter(c => withGateway.has(c.name))).toEqual([]);
  });

  it('leaves the conditions and backends out on every third workload cluster', () => {
    const withBackends = clustersWith(
      series,
      GatewayApiHttprouteRuleBackendInfo.name,
    );
    const withConditions = clustersWith(
      series,
      GatewayApiHttprouteStatusParentAccepted.name,
    );
    workload.forEach((cluster, index) => {
      const older = index % 3 === 2;
      expect(withBackends.has(cluster.name)).toBe(!older);
      expect(withConditions.has(cluster.name)).toBe(!older);
    });
  });

  it('builds the series once per data set and installation', () => {
    expect(gatewayApiSeries(data, installation)).toBe(
      gatewayApiSeries(data, installation),
    );
  });

  it('has nothing in the empty scenario', () => {
    expect(gatewayApiSeriesOf(scenarioDataSet('empty'), installation)).toEqual(
      [],
    );
  });

  it('gives the first cluster hundreds of routes in the many scenario', () => {
    const many = scenarioDataSet('many');
    const first = many.clusters.find(
      c =>
        c.installation === installation &&
        c.kind === 'workload' &&
        c.state === 'ready',
    )!;
    const manySeries = gatewayApiSeriesOf(many, installation);
    // A route with two parents has a series for each.
    const routes = new Set(routesOn(manySeries, first.name));
    expect(routes.size).toBeGreaterThanOrEqual(150);
    const gateways = manySeries.filter(
      s =>
        s.labels.__name__ === 'gatewayapi_gateway_info' &&
        s.labels.cluster_id === first.name,
    );
    expect(gateways.length).toBeGreaterThan(10);
  });

  it('names objects as long as a Kubernetes name may be in the long-names scenario', () => {
    const long = gatewayApiSeriesOf(
      scenarioDataSet('long-names'),
      installation,
    );
    // A cert-manager Certificate's name is a DNS subdomain, up to 253
    // characters: gateway-shim's `gateway-<gateway>-<listener>` may pass 63.
    const certificateMetrics: ReadonlySet<string> = new Set([
      CertmanagerCertificateExpirationTimestampSeconds.name,
      CertmanagerCertificateReadyStatus.name,
    ]);
    const names = long
      .filter(s => !certificateMetrics.has(s.labels.__name__))
      .flatMap(s =>
        Object.entries(s.labels)
          .filter(
            ([key]) =>
              key === 'name' ||
              key === 'namespace' ||
              key.endsWith('_name') ||
              key.endsWith('_namespace'),
          )
          .filter(
            ([key]) => key !== 'listener_name' && key !== 'gatewayclass_name',
          )
          .map(([, value]) => value),
      );
    expect(names.some(name => name.length === MAX_NAME_LENGTH)).toBe(true);
    expect(names.filter(name => name.length > MAX_NAME_LENGTH)).toEqual([]);
  });

  it('gives each HTTPS listener its Certificate, the internal Gateway one that expires soon', () => {
    const cluster = workload[0].name;
    const expiry = new Map(
      series
        .filter(
          s =>
            s.labels.__name__ ===
              CertmanagerCertificateExpirationTimestampSeconds.name &&
            s.labels.cluster_id === cluster,
        )
        .map(s => [
          `${s.labels.exported_namespace}/${s.labels.name}`,
          s.points[0][1] === 0
            ? 'not issued'
            : Math.round((s.points[0][1] * 1000 - data.now) / 86_400_000),
        ]),
    );
    expect(Object.fromEntries(expiry)).toEqual({
      'envoy-gateway-system/gateway-giantswarm-default-https': 62,
      // Not issued yet: cert-manager exports an expiry of 0.
      'envoy-gateway-system/gateway-legacy-edge-https': 'not issued',
      'payments/gateway-payments-internal-internal-https': 5,
    });
    const ready = series.filter(
      s =>
        s.labels.__name__ === CertmanagerCertificateReadyStatus.name &&
        s.labels.cluster_id === cluster &&
        s.points[0][1] === 1,
    );
    expect(
      Object.fromEntries(ready.map(s => [s.labels.name, s.labels.condition])),
    ).toEqual({
      'gateway-giantswarm-default-https': 'True',
      'gateway-legacy-edge-https': 'False',
      'gateway-payments-internal-internal-https': 'True',
    });
  });
});
