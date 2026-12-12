import {
  counterIncrease,
  promqlString,
  usageIncrease,
  usageReachSeconds,
  usageRecordingCoverageQuery,
  usageRecordingCoverageSeconds,
} from './promql';

describe('counterIncrease', () => {
  it('adds the first value of a series born inside the window to its increase()', () => {
    // Verified against Prometheus 3.12 (promtool) with a series older than the
    // window, one born in it holding 0.02 then 0.05, and one scraped once at
    // 0.03: bare increase() said 0.6303, this 0.6803, and the counters really
    // grew by 0.68.
    expect(counterIncrease('c{a="b"}', '30d')).toBe(
      '(increase(c{a="b"}[30d]) or label_replace(min_over_time(c{a="b"}[30d]) unless last_over_time(c{a="b"}[1h] offset 30d), "first_sample", "true", "__name__", ".*"))',
    );
  });

  it('judges a series newborn at the start of an offset window', () => {
    expect(counterIncrease('c', '7d', '7d')).toContain(
      'min_over_time(c[7d] offset 7d) unless last_over_time(c[1h] offset 14d)',
    );
    expect(counterIncrease('c', '7d', '7d')).toContain(
      'increase(c[7d] offset 7d)',
    );
  });

  it('adds seconds-based ranges up in seconds', () => {
    expect(counterIncrease('c', '600s')).toContain(
      'last_over_time(c[1h] offset 600s)',
    );
    expect(counterIncrease('c', '600s', '1d')).toContain('offset 87000s');
  });

  it('pins the window to a time with the @ modifier, offsets relative to it', () => {
    // A past calendar month: 31 days ending at the next month's midnight.
    expect(counterIncrease('c', '31d', undefined, 1761955200)).toBe(
      '(increase(c[31d] @ 1761955200) or label_replace(min_over_time(c[31d] @ 1761955200) unless last_over_time(c[1h] offset 31d @ 1761955200), "first_sample", "true", "__name__", ".*"))',
    );
  });

  it('rejects a duration it cannot add up', () => {
    expect(() => counterIncrease('c', '1h30m')).toThrow(
      'Not a simple PromQL duration',
    );
  });
});

describe('promqlString', () => {
  it('escapes what could end a label value or the query', () => {
    expect(promqlString('a"b\\c\nd')).toBe('a\\"b\\\\c\\nd');
  });
});

describe('usageIncrease', () => {
  const now = Date.UTC(2026, 11, 10, 12);
  const DAY = 86400;
  const cost =
    'agentgateway_gen_ai_client_cost_usd_total{agent_namespace="org-a"}';

  it('reads the recorded series when they reach back over the window', () => {
    expect(usageIncrease(cost, '30d', { recordedSeconds: 30 * DAY, now })).toBe(
      '(sum_over_time(agentgateway:gen_ai_client_cost_usd:increase5m{agent_namespace="org-a"}[30d]))',
    );
  });

  it('reads the raw counters while the recorded series reach less far', () => {
    expect(
      usageIncrease(cost, '30d', { recordedSeconds: 30 * DAY - 3600, now }),
    ).toBe(counterIncrease(cost, '30d'));
    expect(usageIncrease(cost, '30d', { now })).toBe(
      counterIncrease(cost, '30d'),
    );
  });

  it('counts an offset into the reach, and keeps it on the recorded series', () => {
    // The previous 30 days reach 60 days back.
    expect(
      usageIncrease(cost, '30d', {
        offset: '30d',
        recordedSeconds: 45 * DAY,
        now,
      }),
    ).toBe(counterIncrease(cost, '30d', '30d'));
    expect(
      usageIncrease(cost, '30d', {
        offset: '30d',
        recordedSeconds: 60 * DAY,
        now,
      }),
    ).toContain('[30d] offset 30d))');
  });

  it('counts a pinned window from its end back, and keeps the pin', () => {
    // A month that ended ten days ago, 31 days long, reaches 41 days back.
    const at = Math.floor(now / 1000) - 10 * DAY;
    expect(
      usageIncrease(cost, '31d', { at, recordedSeconds: 41 * DAY, now }),
    ).toBe(
      `(sum_over_time(agentgateway:gen_ai_client_cost_usd:increase5m{agent_namespace="org-a"}[31d] @ ${at}))`,
    );
    expect(
      usageIncrease(cost, '31d', { at, recordedSeconds: 40 * DAY, now }),
    ).toBe(counterIncrease(cost, '31d', undefined, at));
  });

  it('reads the raw requests of any listener but the inference one', () => {
    const covered = { recordedSeconds: 400 * DAY, now };
    expect(
      usageIncrease(
        'agentgateway_requests_total{listener="llm"}',
        '7d',
        covered,
      ),
    ).toBe(
      '(sum_over_time(agentgateway:llm_requests:increase5m{listener="llm"}[7d]))',
    );
    expect(
      usageIncrease(
        'agentgateway_requests_total{listener="mcp"}',
        '7d',
        covered,
      ),
    ).toBe(
      counterIncrease('agentgateway_requests_total{listener="mcp"}', '7d'),
    );
  });

  it('leaves a counter without a recorded form on the raw series', () => {
    expect(
      usageIncrease('some_other_total', '7d', {
        recordedSeconds: 400 * DAY,
        now,
      }),
    ).toBe(counterIncrease('some_other_total', '7d'));
  });
});

describe('usageReachSeconds', () => {
  it('is the range plus the offset for a window ending now', () => {
    expect(usageReachSeconds('7d', { offset: '1d', now: 0 })).toBe(8 * 86400);
  });
});

describe('usageRecordingCoverageSeconds', () => {
  it('reads the seconds since the last gap, whole hours less one', () => {
    expect(usageRecordingCoverageQuery()).toBe(
      '(time() - max_over_time((vector(time()) unless on() (count_over_time(agentgateway:usage_recording:heartbeat[1h]) >= 12))[400d:1h])) or vector(34560000)',
    );
    // 10h 20m since the last gap: 10h, less the hour the check may lag.
    expect(usageRecordingCoverageSeconds([{ value: [0, '37200'] }])).toBe(
      9 * 3600,
    );
  });

  it('is 0 without rules or without a number', () => {
    expect(usageRecordingCoverageSeconds([{ value: [0, '1800'] }])).toBe(0);
    expect(usageRecordingCoverageSeconds([])).toBe(0);
    expect(usageRecordingCoverageSeconds(undefined)).toBe(0);
    expect(usageRecordingCoverageSeconds([{ value: [0, 'NaN'] }])).toBe(0);
  });
});
