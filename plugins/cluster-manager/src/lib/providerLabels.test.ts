import { providerLabel, releaseNotesUrl } from './providerLabels';

describe('providerLabel', () => {
  it('names the known providers and keeps the id of any other', () => {
    expect(providerLabel('aws')).toBe('AWS');
    expect(providerLabel('eks')).toBe('EKS');
    expect(providerLabel('azure')).toBe('Azure');
    expect(providerLabel('openstack')).toBe('openstack');
  });
});

describe('releaseNotesUrl', () => {
  it('points at the release’s directory in giantswarm/releases', () => {
    expect(releaseNotesUrl('eks', '37.0.0')).toBe(
      'https://github.com/giantswarm/releases/tree/master/eks/v37.0.0',
    );
    expect(releaseNotesUrl('capa', 'v31.1.0')).toBe(
      'https://github.com/giantswarm/releases/tree/master/aws/v31.1.0',
    );
  });
});
