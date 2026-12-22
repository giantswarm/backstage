import type { HostnameCertInfo } from '../hooks/resolveHostnameCert';
import {
  certificateDescription,
  certificateStateOf,
  expiringCertificatesOf,
  isLinkableHostname,
  routeGroupVersion,
} from './routeCertificates';

const NOW = Date.parse('2026-12-21T12:00:00Z');
const DAY = 86_400_000;

function cert(
  daysLeft: number | undefined,
  ready?: HostnameCertInfo['ready'],
  name = 'gateway-giantswarm-default-https',
): HostnameCertInfo {
  return {
    certName: name,
    namespace: 'envoy-gateway-system',
    hostnamePattern: '*.example.com',
    ready,
    expirationSeconds:
      daysLeft === undefined ? undefined : (NOW + daysLeft * DAY) / 1000,
    issuerName: 'letsencrypt-giantswarm',
  };
}

describe('certificateStateOf', () => {
  it.each([
    [62, 'True', 'success', 'Ready · expires in 62 days', undefined],
    [5, 'True', 'warning', 'Expires in 5 days', 'soon'],
    [1, 'True', 'warning', 'Expires in 1 day', 'soon'],
    [-2, 'True', 'danger', 'Expired 2 days ago', 'expired'],
    [-2, 'False', 'danger', 'Expired 2 days ago', 'expired'],
    [40, 'False', 'danger', 'Not ready · expires in 40 days', undefined],
    [3, 'False', 'danger', 'Not ready · expires in 3 days', 'soon'],
    [40, undefined, 'neutral', 'Expires in 40 days', undefined],
    [undefined, 'True', 'success', 'Ready', undefined],
    [undefined, undefined, 'neutral', 'Readiness not known', undefined],
  ] as const)(
    'reads %s days left and ready %s as %s, "%s"',
    (daysLeft, ready, tone, label, expiry) => {
      expect(certificateStateOf(cert(daysLeft, ready), NOW)).toEqual({
        tone,
        label,
        ...(expiry && { expiry }),
      });
    },
  );

  it('says a certificate not issued yet (an expiry of 0) is being issued, not expired', () => {
    const issuing = { ...cert(undefined, 'False'), expirationSeconds: 0 };
    expect(certificateStateOf(issuing, NOW)).toEqual({
      tone: 'neutral',
      label: 'Being issued',
    });
    expect(
      expiringCertificatesOf(
        [{ hostname: 'new.example.com', labels: {}, cert: issuing }],
        NOW,
      ),
    ).toEqual([]);
  });

  it('says a certificate expiring within the day expires today', () => {
    expect(certificateStateOf(cert(0.2, 'True'), NOW).label).toBe(
      'Expires today',
    );
  });
});

describe('certificateDescription', () => {
  it('names the Certificate and its issuer', () => {
    expect(certificateDescription(cert(10))).toBe(
      'envoy-gateway-system/gateway-giantswarm-default-https · issued by letsencrypt-giantswarm',
    );
    expect(certificateDescription({ ...cert(10), issuerName: undefined })).toBe(
      'envoy-gateway-system/gateway-giantswarm-default-https',
    );
  });
});

describe('routeGroupVersion', () => {
  it('reads the resource group and version where the series names them', () => {
    expect(
      routeGroupVersion({
        customresource_group: 'gateway.networking.k8s.io',
        customresource_version: 'v1',
      }),
    ).toBe('gateway.networking.k8s.io/v1');
    expect(routeGroupVersion({ name: 'shop' })).toBeUndefined();
  });
});

describe('expiringCertificatesOf', () => {
  it('lists each certificate close to or past its expiry once, the expired first', () => {
    const internal = cert(5, 'True', 'gateway-payments-internal-https');
    const old = cert(-1, 'True', 'gateway-legacy-https');
    expect(
      expiringCertificatesOf(
        [
          { hostname: 'ledger.example.com', labels: {}, cert: internal },
          { hostname: 'settlement.example.com', labels: {}, cert: internal },
          { hostname: 'shop.example.com', labels: {}, cert: cert(62, 'True') },
          { hostname: 'old.example.com', labels: {}, cert: old },
          { hostname: 'plain.example.com', labels: {} },
        ],
        NOW,
      ).map(({ certName, hostnames, state }) => ({
        certName,
        hostnames,
        expiry: state.expiry,
      })),
    ).toEqual([
      {
        certName: 'gateway-legacy-https',
        hostnames: ['old.example.com'],
        expiry: 'expired',
      },
      {
        certName: 'gateway-payments-internal-https',
        hostnames: ['ledger.example.com', 'settlement.example.com'],
        expiry: 'soon',
      },
    ]);
  });
});

describe('isLinkableHostname', () => {
  it('links a concrete hostname, not a wildcard', () => {
    expect(isLinkableHostname('shop.example.com')).toBe(true);
    expect(isLinkableHostname('*.example.com')).toBe(false);
    expect(isLinkableHostname('')).toBe(false);
  });
});
