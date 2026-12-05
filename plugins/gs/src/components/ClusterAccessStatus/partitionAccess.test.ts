import { partitionAccess } from './partitionAccess';

const installations = ['alpha', 'beta', 'gamma'];

describe('partitionAccess', () => {
  it.each([
    ['off', { server: [], browser: installations }],
    ['failed', { server: [], browser: installations }],
    ['pending', { server: [], browser: [] }],
    ['signed-out', { server: [], browser: [] }],
  ] as const)('with the answer %s', (kind, sources) => {
    expect(partitionAccess(installations, { kind })).toEqual(sources);
  });

  it('leaves to the browser what the answer leaves out', () => {
    expect(
      partitionAccess(installations, {
        kind: 'answered',
        response: {
          installations: {
            alpha: { state: 'healthy' },
            gamma: { state: 'connecting' },
          },
          readInBrowser: ['beta'],
        },
      }),
    ).toEqual({ server: ['alpha', 'gamma'], browser: ['beta'] });
  });
});
