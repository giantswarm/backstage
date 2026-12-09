import { providerLabel } from './providerLabels';

describe('providerLabel', () => {
  it('names the known providers and keeps the id of any other', () => {
    expect(providerLabel('aws')).toBe('AWS');
    expect(providerLabel('eks')).toBe('EKS');
    expect(providerLabel('azure')).toBe('Azure');
    expect(providerLabel('openstack')).toBe('openstack');
  });
});
