import {
  allowanceOf,
  blockRange,
  blockRangeKey,
  destinationIdOf,
  destinationName,
  destinationParams,
  destinationsOf,
  egressBaselineQuery,
  egressBlocksQuery,
  fineRanges,
  lastRisePoints,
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
  it.each(['24h', '7d', '30d'] as const)(
    'ends now, its points a step apart back from there, in %s',
    window => {
      const nowMs = 1_000_000_000_500;
      const range = blockRange(window, nowMs);
      // The newest samples are read in every window: the last point is now.
      expect(range.end).toBe(1_000_000_000);
      expect((range.end - range.start) % range.step).toBe(0);
      expect(range.start - range.from).toBe(range.step);
      expect(range.end - range.from).toBeGreaterThanOrEqual(
        { '24h': 24, '7d': 7 * 24, '30d': 30 * 24 }[window] * 3600,
      );
      expect(range.end - range.from).toBeLessThan(
        { '24h': 24, '7d': 7 * 24, '30d': 30 * 24 }[window] * 3600 + range.step,
      );
    },
  );

  it('reads every sample of each step, not only the last five minutes', () => {
    expect(egressBlocksQuery(1260)).toContain(
      'last_over_time(agentgateway_atenet_egress_refusals_total[1260s])',
    );
    expect(egressBaselineQuery(1000)).toContain('[1d] @ 1000');
  });

  it('keys a read by its window and step', () => {
    const nowMs = 1_000_000_000_500;
    expect(blockRangeKey('7d', nowMs)).toBe(blockRangeKey('7d', nowMs + 1000));
    expect(blockRangeKey('7d', nowMs)).not.toBe(
      blockRangeKey('7d', nowMs + 1260_000),
    );
  });
});

describe('fineRanges', () => {
  it('reads the step before each point, joining those that touch', () => {
    expect(fineRanges([5000, 1200, 1300], 100)).toEqual([
      { start: 1100, end: 1300 },
      { start: 4900, end: 5000 },
    ]);
  });
});

describe('readEgressBlocks', () => {
  const range = { from: 1000, end: 1200, step: 100 };

  it('counts only what a series added after its count at the start', () => {
    const [attempts] = readEgressBlocks(
      [
        {
          metric: labels({}),
          values: [
            [1100, '4'],
            [1200, '6'],
          ],
        },
      ],
      range,
      [{ metric: labels({}), value: [1000, '4'] }],
    );
    // No fine read: no later than the coarse point before the rise allows.
    expect(attempts).toMatchObject({ count: 2, lastAt: 1_000_000 });
  });

  it('takes the baseline, not the lifetime total, when the start has no sample', () => {
    // A counter at 1000 from months back, its first sample in the window
    // after a scrape gap: only the 3 it rose by count.
    const attempts = readEgressBlocks(
      [{ metric: labels({}), values: [[1200, '1003']] }],
      range,
      [{ metric: labels({}), value: [1000, '1000'] }],
    );
    expect(attempts[0].count).toBe(3);
    // Unchanged since the baseline: nothing in the window.
    expect(
      readEgressBlocks(
        [{ metric: labels({}), values: [[1200, '1000']] }],
        range,
        [{ metric: labels({}), value: [1000, '1000'] }],
      ),
    ).toEqual([]);
  });

  it('counts a series born in the window whole', () => {
    const [attempts] = readEgressBlocks(
      [{ metric: labels({}), values: [[1100, '3']] }],
      range,
      [{ metric: labels({ pod: 'egress-9' }), value: [1000, '50'] }],
    );
    expect(attempts.count).toBe(3);
  });

  it('dates the newest rise from the fine read, never after the refusal', () => {
    // Coarse points 100s apart saw the rise at 1200; the fine read of the
    // step before it, a minute apart, saw it between 1140 and 1200.
    const coarse = [
      {
        metric: labels({}),
        values: [
          [1100, '4'],
          [1200, '6'],
        ] as [number, string][],
      },
    ];
    const baseline = [
      { metric: labels({}), value: [1000, '4'] as [number, string] },
    ];
    expect(lastRisePoints(coarse, range, baseline)).toEqual([1200]);
    const [attempts] = readEgressBlocks(coarse, range, baseline, [
      {
        metric: labels({}),
        values: [
          [1080, '4'],
          [1140, '4'],
          [1200, '6'],
        ],
      },
    ]);
    // The point before the rise read a sample of the minute before it.
    expect(attempts.lastAt).toBe(1_080_000);
    expect(attempts.lastAt).toBeLessThanOrEqual(1_200_000);
  });

  it('dates a series born in the step by its first fine point', () => {
    const coarse = [
      { metric: labels({}), values: [[1200, '2']] as [number, string][] },
    ];
    const [attempts] = readEgressBlocks(
      coarse,
      range,
      [],
      [
        {
          metric: labels({}),
          values: [
            [1140, '2'],
            [1200, '2'],
          ],
        },
      ],
    );
    expect(attempts.lastAt).toBe(1_020_000);
  });

  it('never dates a refusal after the end of its range', () => {
    const [attempts] = readEgressBlocks(
      [{ metric: labels({}), values: [[1260, '3']] }],
      { ...range, end: 1050 },
    );
    expect(attempts.lastAt).toBeLessThanOrEqual(1_050_000);
  });

  it('adds the pods, each read on its own, so a restart is no fall of the sum', () => {
    const [attempts] = readEgressBlocks(
      [
        {
          metric: labels({ pod: 'egress-1' }),
          values: [[1100, '7']],
        },
        {
          // Restarted: counts from zero again.
          metric: labels({ pod: 'egress-2' }),
          values: [
            [1100, '1'],
            [1200, '2'],
          ],
        },
      ],
      range,
      [
        { metric: labels({ pod: 'egress-1' }), value: [1000, '5'] },
        { metric: labels({ pod: 'egress-2' }), value: [1000, '9'] },
      ],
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
      range,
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
