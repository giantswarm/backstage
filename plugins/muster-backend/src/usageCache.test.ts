import { usageCacheKey } from './usageCache';

const key = (overrides: Partial<Parameters<typeof usageCacheKey>[0]> = {}) =>
  usageCacheKey({
    route: 'usage',
    installation: 'graveler',
    hours: 720,
    servers: [],
    userEntityRef: 'user:default/ada',
    ...overrides,
  });

describe('usageCacheKey', () => {
  it('is one key for the same servers in any order or repeated', () => {
    expect(key({ servers: ['b', 'a', 'b'] })).toBe(
      key({ servers: ['a', 'b'] }),
    );
  });

  it.each([
    ['route', { route: 'tool-latency' }],
    ['installation', { installation: 'garm' }],
    ['window', { hours: 168 }],
    ['servers', { servers: ['kagi'] }],
    ['tool', { tool: 'x_kagi_search' }],
    ['user', { userEntityRef: 'user:default/grace' }],
  ])('tells reads apart by %s', (_name, overrides) => {
    expect(key(overrides)).not.toBe(key());
  });
});
