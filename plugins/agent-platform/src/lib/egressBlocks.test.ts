import {
  allowanceOf,
  blockRange,
  destinationIdOf,
  destinationName,
  destinationParams,
  destinationsOf,
  readEgressBlocks,
  sessionIdOfActor,
} from './egressBlocks';

const labels = (extra: Record<string, string>) => ({
  ate_atespace: 'team-a',
  ate_actor_name: 'session-abc',
  scheme: 'https',
  host: 'registry.npmjs.org',
  port: '443',
  pod: 'egress-1',
  ...extra,
});

describe('blockRange', () => {
  it('snaps to its step and starts a step before the window', () => {
    const range = blockRange('24h', 1_000_000_000_500);
    expect(range.step).toBe(180);
    expect(range.end % range.step).toBe(0);
    expect(range.end - range.from).toBe(24 * 3600);
    expect(range.from - range.start).toBe(range.step);
  });
});

describe('readEgressBlocks', () => {
  const from = 1000;

  it('counts only what a series added in the window', () => {
    const [attempts] = readEgressBlocks(
      [
        {
          metric: labels({}),
          // 4 before the window, then 2 more in it.
          values: [
            [900, '4'],
            [1000, '4'],
            [1100, '6'],
          ],
        },
      ],
      from,
    );
    expect(attempts).toMatchObject({ count: 2, lastAt: 1_100_000 });
  });

  it('counts a series born in the window whole', () => {
    const [attempts] = readEgressBlocks(
      [{ metric: labels({}), values: [[1060, '3']] }],
      from,
    );
    expect(attempts.count).toBe(3);
  });

  it('adds the pods, each read on its own, so a restart is no fall of the sum', () => {
    const [attempts] = readEgressBlocks(
      [
        {
          metric: labels({ pod: 'egress-1' }),
          values: [
            [900, '5'],
            [1000, '5'],
            [1100, '7'],
          ],
        },
        {
          // Restarted: counts from zero again.
          metric: labels({ pod: 'egress-2' }),
          values: [
            [900, '9'],
            [1000, '1'],
            [1100, '2'],
          ],
        },
      ],
      from,
    );
    // 2 on the first pod; 1 after the restart and 1 more on the second.
    expect(attempts.count).toBe(4);
  });

  it('keeps a folded host and a folded actor', () => {
    const attempts = readEgressBlocks(
      [
        { metric: labels({ host: 'other' }), values: [[1100, '1']] },
        { metric: labels({ ate_actor_name: 'other' }), values: [[1100, '2']] },
      ],
      from,
    );
    expect(attempts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ host: undefined, port: undefined }),
        expect.objectContaining({ actor: 'other', count: 2 }),
      ]),
    );
  });
});

describe('destinationsOf', () => {
  it('groups actors by destination, most attempts first', () => {
    const destinations = destinationsOf('lab', [
      {
        atespace: 'a',
        actor: 'session-1',
        scheme: 'https',
        host: 'x.example.com',
        port: 443,
        count: 1,
        lastAt: 5,
      },
      {
        atespace: 'a',
        actor: 'session-2',
        scheme: 'https',
        host: 'y.example.com',
        port: 443,
        count: 2,
        lastAt: 3,
      },
      {
        atespace: 'b',
        actor: 'session-3',
        scheme: 'https',
        host: 'x.example.com',
        port: 443,
        count: 4,
        lastAt: 9,
      },
    ]);
    expect(
      destinations.map(d => [d.host, d.attempts, d.lastAt, d.actors.length]),
    ).toEqual([
      ['x.example.com', 5, 9, 2],
      ['y.example.com', 2, 3, 1],
    ]);
  });
});

describe('naming and addressing a destination', () => {
  it('names an origin, another scheme with its port, and nothing folded', () => {
    expect(
      destinationName({ scheme: 'https', host: 'a.example.com', port: 443 }),
    ).toBe('https://a.example.com');
    expect(
      destinationName({ scheme: 'https', host: 'a.example.com', port: 8443 }),
    ).toBe('https://a.example.com:8443');
    expect(
      destinationName({ scheme: 'tcp', host: 'db.example.com', port: 5432 }),
    ).toBe('tcp://db.example.com:5432');
    expect(destinationName({ scheme: 'https' })).toBeUndefined();
  });

  it('says what could allow it', () => {
    expect(allowanceOf({ scheme: 'https', host: 'a' })).toBe('origin');
    expect(allowanceOf({ scheme: 'tcp', host: 'a' })).toBe('not-http');
    expect(allowanceOf({ scheme: 'https' })).toBe('unnamed');
  });

  it('round-trips its address to its id', () => {
    const [folded, named] = destinationsOf('lab', [
      {
        atespace: 'a',
        actor: 'other',
        scheme: 'https',
        count: 3,
        lastAt: 1,
      },
      {
        atespace: 'a',
        actor: 'session-1',
        scheme: 'http',
        host: 'h.example.com',
        port: 80,
        count: 1,
        lastAt: 1,
      },
    ]);
    expect(destinationIdOf(destinationParams(folded))).toBe(folded.id);
    expect(destinationIdOf(destinationParams(named))).toBe(named.id);
    expect(destinationParams(folded)).toMatchObject({ host: '-', port: '-' });
  });

  it('reads a session actor only', () => {
    expect(sessionIdOfActor('session-0a1b')).toBe('0a1b');
    expect(sessionIdOfActor('other')).toBeUndefined();
    expect(sessionIdOfActor('session-')).toBeUndefined();
  });
});
