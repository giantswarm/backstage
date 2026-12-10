import {
  forgetRecordedStarts,
  getMcpToolLatency,
  readMcpUsage,
  usageWindow,
  pickPrometheusServer,
  quantileFromBuckets,
  usageSelector,
} from './mcpUsage';
import {
  MusterInstallationConfig,
  MusterMcpClient,
} from '@giantswarm/backstage-plugin-gs-node';

const INSTALLATION: MusterInstallationConfig = {
  name: 'gazelle',
  url: 'https://muster.example/mcp',
};

/**
 * Answers the read of where muster's recorded usage series start; none by
 * default, so every other read is of the raw series.
 */
let recordedCounts: (args: Record<string, unknown>) => string = () =>
  'Result Type: matrix\nResult:';

beforeEach(() => {
  forgetRecordedStarts();
  recordedCounts = () => 'Result Type: matrix\nResult:';
});

/**
 * A muster client answering from `handler`. The read of where the recorded
 * series start answers from `recordedCounts`. The week-before-the-window read
 * (a range query ending before now) answers empty unless `beforeWindow`
 * answers it.
 */
function fakeClient(
  handler: (tool: string, args: Record<string, unknown>) => unknown,
  beforeWindow?: (args: Record<string, unknown>) => unknown,
  groupedCounts?: (args: Record<string, unknown>) => string,
): MusterMcpClient {
  return {
    callTool: async (tool: string, args: Record<string, unknown>) => {
      if (String(args.query).startsWith('count(count_over_time(muster:')) {
        return recordedCounts(args);
      }
      if (
        String(args.query).includes('sum by (mcpserver_name, tool, outcome)')
      ) {
        if (groupedCounts) return groupedCounts(args);
        throw new Error('grouped query unavailable');
      }
      if (
        tool.endsWith('execute_range_query') &&
        Date.parse(String(args.end)) < Date.now()
      ) {
        return beforeWindow?.(args) ?? 'Result Type: matrix\nResult:';
      }
      return handler(tool, args);
    },
  } as unknown as MusterMcpClient;
}

const SERVER_LIST = {
  mcpServers: [
    { name: 'gazelle-mcp-kubernetes', state: 'Connected' },
    { name: 'gazelle-mcp-prometheus', state: 'Connected' },
    { name: 'graveler-mcp-prometheus', state: 'Connected' },
  ],
};

describe('pickPrometheusServer', () => {
  it('prefers the explicit config override', () => {
    expect(
      pickPrometheusServer(SERVER_LIST.mcpServers, {
        ...INSTALLATION,
        prometheusServer: 'custom-prom',
      }),
    ).toBe('custom-prom');
  });

  it('prefers the <installation>-mcp-prometheus convention', () => {
    expect(pickPrometheusServer(SERVER_LIST.mcpServers, INSTALLATION)).toBe(
      'gazelle-mcp-prometheus',
    );
  });

  it('falls back to the only prometheus-ish server', () => {
    expect(
      pickPrometheusServer(
        [{ name: 'kubernetes' }, { name: 'my-prometheus' }],
        INSTALLATION,
      ),
    ).toBe('my-prometheus');
  });

  it('returns undefined when nothing matches', () => {
    expect(
      pickPrometheusServer([{ name: 'kubernetes' }], INSTALLATION),
    ).toBeUndefined();
  });
});

describe('quantileFromBuckets', () => {
  it('interpolates within the bucket containing the rank', () => {
    const buckets = new Map<number, number>([
      [1, 60],
      [5, 95],
      [Infinity, 100],
    ]);
    expect(quantileFromBuckets(0.95, buckets)).toBe(5);
    expect(quantileFromBuckets(0.5, buckets)).toBeCloseTo(50 / 60);
  });

  it('caps at the highest finite bound when the quantile is in +Inf', () => {
    const buckets = new Map<number, number>([
      [1, 10],
      [Infinity, 100],
    ]);
    expect(quantileFromBuckets(0.95, buckets)).toBe(1);
  });

  it('returns null for empty or zero-count histograms', () => {
    expect(quantileFromBuckets(0.95, new Map())).toBeNull();
    expect(
      quantileFromBuckets(
        0.95,
        new Map([
          [1, 0],
          [Infinity, 0],
        ]),
      ),
    ).toBeNull();
  });
});

describe('usageSelector', () => {
  it('is empty without servers', () => {
    expect(usageSelector()).toBe('');
    expect(usageSelector([])).toBe('');
  });

  it('matches one server exactly', () => {
    expect(usageSelector(['kagi'])).toBe('{mcpserver_name="kagi"}');
  });

  it('matches several as one alternation, each name literally', () => {
    expect(usageSelector(['graveler.mcp', 'gazelle-mcp', 'graveler.mcp'])).toBe(
      '{mcpserver_name=~"gazelle-mcp|graveler\\\\.mcp"}',
    );
  });

  it('escapes what would end the string or the expression', () => {
    expect(usageSelector(['a"b'])).toBe('{mcpserver_name="a\\"b"}');
    expect(usageSelector(['a|b', 'c'])).toBe('{mcpserver_name=~"a\\\\|b|c"}');
  });

  it('narrows to one tool, alone or beside the servers', () => {
    expect(usageSelector([], 'x_kagi_search')).toBe('{tool="x_kagi_search"}');
    expect(usageSelector(['kagi'], 'x_kagi_search')).toBe(
      '{mcpserver_name="kagi",tool="x_kagi_search"}',
    );
    expect(usageSelector(['b', 'a'], 'x_k_list')).toBe(
      '{mcpserver_name=~"a|b",tool="x_k_list"}',
    );
  });

  it("escapes what would end the tool's string", () => {
    expect(usageSelector([], 'a"}b\\')).toBe('{tool="a\\"}b\\\\"}');
  });
});

describe('readMcpUsage', () => {
  it('reports unavailable when no prometheus server is registered', async () => {
    const client = fakeClient(tool => {
      if (tool === 'core_mcpserver_list') {
        return { mcpServers: [{ name: 'kubernetes' }] };
      }
      throw new Error(`unexpected tool ${tool}`);
    });

    const { usage } = await readMcpUsage(client, INSTALLATION, {}, 24);
    expect(usage.available).toBe(false);
    expect(usage.reason).toMatch(/no prometheus mcp server/i);
    expect(usage.totals.calls).toBe(0);
  });

  it('reports unavailable, naming the tool, where prometheus answers structured data instead of text', async () => {
    const client = fakeClient(tool =>
      tool === 'core_mcpserver_list' ? SERVER_LIST : { data: { result: [] } },
    );
    const { usage } = await readMcpUsage(client, INSTALLATION, {}, 24);
    expect(usage.available).toBe(false);
    expect(usage.reason).toMatch(
      /answered structured data, not the text the usage query parses/,
    );
  });

  it('aggregates buckets, tools and servers from step-split range queries', async () => {
    const calls: Array<{ tool: string; args: Record<string, unknown> }> = [];
    const client = fakeClient((tool, args) => {
      calls.push({ tool, args });
      if (tool === 'core_mcpserver_list') {
        return SERVER_LIST;
      }
      // start/end are RFC3339 strings; samples come back in Unix seconds.
      const end = Date.parse(String(args.end)) / 1000;
      const query = String(args.query);
      if (query.includes('sum by (outcome)')) {
        return [
          'Result Type: matrix',
          'Result: {outcome="ok"} =>',
          `10 @[${end - 3600}]`,
          `20 @[${end}]`,
          '{outcome="error"} =>',
          `1 @[${end}]`,
        ].join('\n');
      }
      if (query.includes('sum by (tool, outcome)')) {
        return [
          'Result Type: matrix',
          'Result: {outcome="ok", tool="x_kubernetes_list_pods"} =>',
          `10 @[${end - 3600}]`,
          `15 @[${end}]`,
          '{outcome="error", tool="x_kubernetes_list_pods"} =>',
          `1 @[${end}]`,
          '{outcome="ok", tool="x_prometheus_execute_query"} =>',
          `5 @[${end}]`,
        ].join('\n');
      }
      if (query.includes('sum by (mcpserver_name, outcome)')) {
        return [
          'Result Type: matrix',
          'Result: {mcpserver_name="gazelle-mcp-kubernetes", outcome="ok"} =>',
          `10 @[${end - 3600}]`,
          `15 @[${end}]`,
          '{mcpserver_name="gazelle-mcp-kubernetes", outcome="error"} =>',
          `1 @[${end}]`,
          '{mcpserver_name="gazelle-mcp-prometheus", outcome="ok"} =>',
          `5 @[${end}]`,
        ].join('\n');
      }
      if (query.includes('sum by (le)')) {
        return [
          'Result Type: matrix',
          `Result: {le="1"} =>`,
          `30 @[${end - 3600}]`,
          `30 @[${end}]`,
          '{le="5"} =>',
          `45 @[${end - 3600}]`,
          `50 @[${end}]`,
          '{le="+Inf"} =>',
          `50 @[${end - 3600}]`,
          `50 @[${end}]`,
        ].join('\n');
      }
      if (query.includes('sum by (tool, le)')) {
        return [
          'Result Type: matrix',
          'Result: {le="1", tool="x_kubernetes_list_pods"} =>',
          `50 @[${end}]`,
          '{le="5", tool="x_kubernetes_list_pods"} =>',
          `100 @[${end}]`,
          '{le="+Inf", tool="x_kubernetes_list_pods"} =>',
          `100 @[${end}]`,
        ].join('\n');
      }
      throw new Error(`unexpected query ${query}`);
    });

    const { usage, complete } = await readMcpUsage(
      client,
      INSTALLATION,
      {},
      24,
    );

    // The per-tool latency, the slowest query, is not part of this read.
    expect(
      calls.some(call => String(call.args.query).includes('sum by (tool, le)')),
    ).toBe(false);
    expect(complete).toBe(true);

    // Every prometheus query is routed to the installation's own server via
    // the family routing parameter.
    const promCalls = calls.filter(call =>
      call.tool.startsWith('x_prometheus_'),
    );
    expect(promCalls.length).toBeGreaterThan(0);
    expect(
      promCalls.every(
        call => call.args.management_cluster === 'gazelle-mcp-prometheus',
      ),
    ).toBe(true);

    // The range query sends RFC3339 timestamps — deployed mcp-prometheus
    // versions do not parse Unix seconds despite documenting them.
    const rangeCall = calls.find(
      call => call.tool === 'x_prometheus_execute_range_query',
    );
    expect(String(rangeCall?.args.start)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(String(rangeCall?.args.end)).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    expect(usage.available).toBe(true);
    expect(usage.source).toEqual({
      server: 'gazelle-mcp-prometheus',
      tool: 'x_prometheus_execute_query',
    });
    expect(usage.range_hours).toBe(24);
    expect(usage.step_hours).toBe(1);
    expect(usage.buckets).toHaveLength(24);
    const nonEmpty = usage.buckets.filter(
      bucket => bucket.ok + bucket.error + bucket.error_result > 0,
    );
    expect(nonEmpty).toHaveLength(2);
    expect(nonEmpty[1]).toMatchObject({ ok: 20, error: 1 });
    // The first sampled step's bucket, by its start.
    expect(usage.data_start).toBe(nonEmpty[0].start);

    expect(usage.totals).toEqual({
      calls: 31,
      errors: 1,
      error_ratio: 1 / 31,
      // Client-side histogram_quantile over the summed buckets:
      // le1=60, le5=95, +Inf=100 → rank 95 lands exactly on le=5.
      p95_seconds: 5,
      distinct_tools: 2,
    });

    expect(usage.top_tools).toEqual([
      {
        tool: 'x_kubernetes_list_pods',
        calls: 26,
        errors: 1,
        // Every tool's p95 is getMcpToolLatency's.
        p95_seconds: null,
      },
      {
        tool: 'x_prometheus_execute_query',
        calls: 5,
        errors: 0,
        p95_seconds: null,
      },
    ]);

    expect(usage.servers).toEqual([
      {
        server: 'gazelle-mcp-kubernetes',
        calls: 26,
        errors: 1,
        p95_seconds: null,
      },
      {
        server: 'gazelle-mcp-prometheus',
        calls: 5,
        errors: 0,
        p95_seconds: null,
      },
    ]);
  });

  describe('narrowed to some connectors', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    /** Twenty tools, each called `index + 1` times on the window's last day. */
    const TOOLS = Array.from(
      { length: 20 },
      (_, index) => `x_kubernetes_tool_${String(index).padStart(2, '0')}`,
    );

    function narrowedClient(seen: Array<Record<string, unknown>>) {
      return fakeClient(
        (tool, args) => {
          if (tool === 'core_mcpserver_list') {
            return SERVER_LIST;
          }
          seen.push(args);
          const end = Date.parse(String(args.end)) / 1000;
          const query = String(args.query);
          if (query.startsWith('sum by (outcome)') && !query.includes('{')) {
            // The installation's records: a first sample three days before
            // the window ends, nothing in the week before the window.
            return [
              'Result Type: matrix',
              'Result: {outcome="ok"} =>',
              `500 @[${end - 2 * 86400}]`,
              `700 @[${end}]`,
            ].join('\n');
          }
          if (query.startsWith('sum by (outcome)')) {
            return [
              'Result Type: matrix',
              'Result: {outcome="ok"} =>',
              `4 @[${end}]`,
              '{outcome="error_result"} =>',
              `1 @[${end}]`,
            ].join('\n');
          }
          if (query.startsWith('sum by (tool, outcome)')) {
            return [
              'Result Type: matrix',
              'Result:',
              ...TOOLS.flatMap((name, index) => [
                `{outcome="ok", tool="${name}"} =>`,
                `${index + 1} @[${end}]`,
              ]),
            ].join('\n');
          }
          if (query.startsWith('sum by (mcpserver_name, outcome)')) {
            return [
              'Result Type: matrix',
              'Result: {mcpserver_name="gazelle-mcp-kubernetes", outcome="ok"} =>',
              `3 @[${end}]`,
              '{mcpserver_name="graveler-mcp-kubernetes", outcome="ok"} =>',
              `2 @[${end}]`,
            ].join('\n');
          }
          if (query.startsWith('sum by (mcpserver_name, le)')) {
            return [
              'Result Type: matrix',
              'Result: {le="1", mcpserver_name="gazelle-mcp-kubernetes"} =>',
              `50 @[${end}]`,
              '{le="5", mcpserver_name="gazelle-mcp-kubernetes"} =>',
              `100 @[${end}]`,
              '{le="+Inf", mcpserver_name="gazelle-mcp-kubernetes"} =>',
              `100 @[${end}]`,
            ].join('\n');
          }
          return 'Result Type: matrix\nResult:';
        },
        args => {
          seen.push(args);
          return undefined;
        },
      );
    }

    it('narrows every figure to the connectors, but not where the records start', async () => {
      jest.useFakeTimers({ now: new Date('2026-10-14T10:30:00Z') });
      const seen: Array<Record<string, unknown>> = [];

      const { usage } = await readMcpUsage(
        narrowedClient(seen),
        INSTALLATION,
        {},
        24 * 30,
        ['graveler-mcp-kubernetes', 'gazelle-mcp-kubernetes'],
      );

      const selector =
        '{mcpserver_name=~"gazelle-mcp-kubernetes|graveler-mcp-kubernetes"}';
      const queries = seen.map(args => String(args.query));
      // The installation's records, over the window and the week before it.
      const coverage = seen.filter(
        args =>
          String(args.query) ===
          'sum by (outcome) (increase(muster_downstream_tool_calls_total[24h]))',
      );
      expect(coverage.map(args => [args.start, args.end])).toEqual(
        expect.arrayContaining([
          ['2026-09-16T00:00:00.000Z', '2026-10-15T00:00:00.000Z'],
          // A step after the week before the window starts, to its start.
          ['2026-09-09T00:00:00.000Z', '2026-09-15T00:00:00.000Z'],
        ]),
      );
      // Every other query, narrowed and over the window alone.
      const narrowed = seen.filter(args => !coverage.includes(args));
      expect(narrowed).toHaveLength(5);
      for (const args of narrowed) {
        expect(String(args.query)).toContain(selector);
        expect(args.start).toBe('2026-09-16T00:00:00.000Z');
      }
      expect(queries).toContain(
        `sum by (mcpserver_name, le) (increase(muster_downstream_tool_call_duration_seconds_bucket${selector}[24h]))`,
      );

      expect(usage.totals).toMatchObject({ calls: 5, errors: 1 });
      // The records start on the 12th, whatever the connectors' own first
      // call was.
      expect(usage.data_start).toBe('2026-10-12T00:00:00.000Z');
    });

    it('narrows every figure to one tool of the connectors, its row the totals', async () => {
      const seen: Array<Record<string, unknown>> = [];

      const { usage } = await readMcpUsage(
        narrowedClient(seen),
        INSTALLATION,
        {},
        24 * 30,
        ['graveler-mcp-kubernetes', 'gazelle-mcp-kubernetes'],
        'x_kubernetes_list',
      );

      const selector =
        '{mcpserver_name=~"gazelle-mcp-kubernetes|graveler-mcp-kubernetes",tool="x_kubernetes_list"}';
      const coverage = seen.filter(
        args =>
          String(args.query) ===
          'sum by (outcome) (increase(muster_downstream_tool_calls_total[24h]))',
      );
      expect(coverage).toHaveLength(2);
      // The outcomes, the latency and the per-instance rollups; no per-tool
      // ones, which would only repeat the totals.
      const narrowed = seen.filter(args => !coverage.includes(args));
      expect(narrowed).toHaveLength(4);
      for (const args of narrowed) {
        expect(String(args.query)).toContain(selector);
        expect(String(args.query)).not.toMatch(/^sum by \(tool,/);
      }
      expect(usage.top_tools).toEqual([
        {
          tool: 'x_kubernetes_list',
          calls: usage.totals.calls,
          errors: usage.totals.errors,
          p95_seconds: usage.totals.p95_seconds,
        },
      ]);
      expect(usage.totals.distinct_tools).toBe(1);
    });

    it('lists every tool the connectors were called with, busiest first', async () => {
      const { usage } = await readMcpUsage(
        narrowedClient([]),
        INSTALLATION,
        {},
        24 * 30,
        ['gazelle-mcp-kubernetes'],
      );

      expect(usage.top_tools).toHaveLength(20);
      expect(usage.top_tools[0]).toMatchObject({
        tool: 'x_kubernetes_tool_19',
        calls: 20,
      });
      expect(usage.totals.distinct_tools).toBe(20);
    });

    it('reads one connector without the per-server queries, its row the totals', async () => {
      const seen: Array<Record<string, unknown>> = [];
      const { usage } = await readMcpUsage(
        narrowedClient(seen),
        INSTALLATION,
        {},
        24 * 30,
        ['gazelle-mcp-kubernetes'],
      );

      expect(
        seen.filter(args => String(args.query).includes('mcpserver_name,')),
      ).toEqual([]);
      expect(usage.servers).toEqual([
        {
          server: 'gazelle-mcp-kubernetes',
          calls: usage.totals.calls,
          errors: usage.totals.errors,
          p95_seconds: usage.totals.p95_seconds,
        },
      ]);
    });

    it('reads no per-server latency without a filter, which nothing shows', async () => {
      const seen: Array<Record<string, unknown>> = [];
      const { usage } = await readMcpUsage(
        narrowedClient(seen),
        INSTALLATION,
        {},
        24 * 30,
      );

      const queries = seen.map(args => String(args.query));
      expect(
        queries.some(query => query.startsWith('sum by (mcpserver_name, le)')),
      ).toBe(false);
      expect(
        queries.some(query =>
          query.startsWith('sum by (mcpserver_name, outcome)'),
        ),
      ).toBe(true);
      expect(usage.servers.every(row => row.p95_seconds === null)).toBe(true);
    });

    it('keeps the busiest fifteen tools without a filter', async () => {
      const { usage } = await readMcpUsage(
        narrowedClient([]),
        INSTALLATION,
        {},
        24 * 30,
      );

      expect(usage.top_tools).toHaveLength(15);
      expect(usage.totals.distinct_tools).toBe(20);
    });

    it('gives each connector its p95 latency', async () => {
      const { usage } = await readMcpUsage(
        narrowedClient([]),
        INSTALLATION,
        {},
        24 * 30,
        ['gazelle-mcp-kubernetes', 'graveler-mcp-kubernetes'],
      );

      expect(usage.servers).toEqual([
        {
          server: 'gazelle-mcp-kubernetes',
          calls: 3,
          errors: 0,
          // le1=50, le5=100 → rank 95 → 1 + 4 * (45/50).
          p95_seconds: 4.6,
        },
        {
          server: 'graveler-mcp-kubernetes',
          calls: 2,
          errors: 0,
          p95_seconds: null,
        },
      ]);
    });
  });

  describe('where the data starts', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    function clientWithDays(days: number) {
      return fakeClient((tool, args) => {
        if (tool === 'core_mcpserver_list') {
          return SERVER_LIST;
        }
        const end = Date.parse(String(args.end)) / 1000;
        const lines = ['Result Type: matrix', 'Result: {outcome="ok"} =>'];
        for (let day = days - 1; day >= 0; day--) {
          lines.push(`${day === days - 1 ? 0 : 2} @[${end - day * 86400}]`);
        }
        return days > 0 ? lines.join('\n') : 'Result Type: matrix\nResult:';
      });
    }

    it('is the first daily bucket with a sample, a zero included', async () => {
      jest.useFakeTimers({ now: new Date('2026-10-14T10:30:00Z') });

      const { usage } = await readMcpUsage(
        clientWithDays(3),
        INSTALLATION,
        {},
        168,
      );

      expect(usage.buckets).toHaveLength(7);
      expect(usage.data_start).toBe('2026-10-12T00:00:00.000Z');
    });

    it('is absent when muster recorded calls in the week before the window', async () => {
      // The window's first days were quiet, not unrecorded.
      jest.useFakeTimers({ now: new Date('2026-10-14T10:30:00Z') });
      const client = fakeClient(
        (tool, args) => {
          if (tool === 'core_mcpserver_list') {
            return SERVER_LIST;
          }
          const end = Date.parse(String(args.end)) / 1000;
          return [
            'Result Type: matrix',
            'Result: {outcome="ok"} =>',
            `2 @[${end}]`,
          ].join('\n');
        },
        args => {
          const end = Date.parse(String(args.end)) / 1000;
          return [
            'Result Type: matrix',
            'Result: {outcome="ok"} =>',
            `4 @[${end - 2 * 86400}]`,
          ].join('\n');
        },
      );

      const { usage, complete } = await readMcpUsage(
        client,
        INSTALLATION,
        {},
        168,
      );

      expect(usage.totals.calls).toBe(2);
      expect(usage).not.toHaveProperty('data_start');
      expect(complete).toBe(true);
    });

    it('is absent, and the answer not one to reuse, when the week before the window cannot be read', async () => {
      jest.useFakeTimers({ now: new Date('2026-10-14T10:30:00Z') });
      const client = fakeClient(
        (tool, args) => {
          if (tool === 'core_mcpserver_list') {
            return SERVER_LIST;
          }
          const end = Date.parse(String(args.end)) / 1000;
          return [
            'Result Type: matrix',
            'Result: {outcome="ok"} =>',
            `2 @[${end}]`,
          ].join('\n');
        },
        () => {
          throw new Error('mimir 504');
        },
      );

      const { usage, complete } = await readMcpUsage(
        client,
        INSTALLATION,
        {},
        168,
      );

      expect(usage.totals.calls).toBe(2);
      expect(usage).not.toHaveProperty('data_start');
      expect(complete).toBe(false);
    });

    it('counts only the outcomes the chart draws, as the chart does', async () => {
      jest.useFakeTimers({ now: new Date('2026-10-14T10:30:00Z') });
      const client = fakeClient((tool, args) => {
        if (tool === 'core_mcpserver_list') {
          return SERVER_LIST;
        }
        const end = Date.parse(String(args.end)) / 1000;
        return [
          'Result Type: matrix',
          'Result: {outcome="unknown"} =>',
          `4 @[${end - 5 * 86400}]`,
          '{outcome="ok"} =>',
          `2 @[${end}]`,
        ].join('\n');
      });

      const { usage } = await readMcpUsage(client, INSTALLATION, {}, 168);

      expect(usage.data_start).toBe('2026-10-14T00:00:00.000Z');
    });

    it('is absent when no bucket has a sample', async () => {
      jest.useFakeTimers({ now: new Date('2026-10-14T10:30:00Z') });

      const { usage } = await readMcpUsage(
        clientWithDays(0),
        INSTALLATION,
        {},
        168,
      );

      expect(usage.available).toBe(true);
      expect(usage).not.toHaveProperty('data_start');
    });
  });

  describe('usageWindow', () => {
    const at = (iso: string) => Date.parse(iso) / 1000;
    const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

    it('ends a daily window after today, also at exactly midnight', () => {
      const window = usageWindow(72, at('2026-10-09T00:00:00Z'));

      expect(iso(window.endSeconds)).toBe('2026-10-10T00:00:00.000Z');
      expect(iso(window.startSeconds)).toBe('2026-10-07T00:00:00.000Z');
      expect(window.stepSeconds).toBe(86400);
    });

    it('ends an hourly window at the next whole hour', () => {
      const window = usageWindow(24, at('2026-10-09T10:30:00Z'));

      expect(iso(window.endSeconds)).toBe('2026-10-09T11:00:00.000Z');
      expect(iso(window.startSeconds)).toBe('2026-10-08T11:00:00.000Z');
      expect(window.stepSeconds).toBe(3600);
    });
  });

  it('falls back to the x_<server>_ tool names when the family tool is missing', async () => {
    const fallbackCalls: Array<{
      tool: string;
      args: Record<string, unknown>;
    }> = [];
    const client = fakeClient((tool, args) => {
      if (tool === 'core_mcpserver_list') {
        return { mcpServers: [{ name: 'my-prometheus' }] };
      }
      if (tool.startsWith('x_prometheus_')) {
        throw new Error('tool not found: x_prometheus_execute_query');
      }
      fallbackCalls.push({ tool, args });
      return 'Result Type: vector\nResult: {} => 0 @[1]';
    });

    const { usage } = await readMcpUsage(client, INSTALLATION, {}, 24);
    expect(usage.available).toBe(true);
    expect(usage.totals.calls).toBe(0);
    expect(fallbackCalls.length).toBeGreaterThan(0);
    expect(
      fallbackCalls.every(
        call =>
          /^x_my-prometheus_execute_/.test(call.tool) &&
          call.args.management_cluster === undefined,
      ),
    ).toBe(true);
  });

  it('degrades to empty rollups when only the secondary queries fail', async () => {
    const client = fakeClient((tool, args) => {
      if (tool === 'core_mcpserver_list') {
        return SERVER_LIST;
      }
      const query = String(args.query);
      if (query.includes('sum by (outcome)')) {
        const end = Date.parse(String(args.end)) / 1000;
        return [
          'Result Type: matrix',
          'Result: {outcome="ok"} =>',
          `7 @[${end}]`,
        ].join('\n');
      }
      throw new Error('server_error: server error: 500');
    });

    const { usage, complete } = await readMcpUsage(
      client,
      INSTALLATION,
      {},
      24,
    );
    expect(usage.available).toBe(true);
    expect(usage.totals).toEqual({
      calls: 7,
      errors: 0,
      error_ratio: 0,
      p95_seconds: null,
      distinct_tools: 0,
    });
    expect(usage.top_tools).toEqual([]);
    expect(usage.servers).toEqual([]);
    // A later read may fill them in: not an answer to reuse.
    expect(complete).toBe(false);
  });

  it('reports unavailable with the failure reason when queries error', async () => {
    const client = fakeClient(tool => {
      if (tool === 'core_mcpserver_list') {
        return SERVER_LIST;
      }
      throw new Error('upstream exploded');
    });

    const { usage } = await readMcpUsage(client, INSTALLATION, {}, 24);
    expect(usage.available).toBe(false);
    expect(usage.reason).toMatch(/upstream exploded/);
  });
});

describe('grouped usage counts', () => {
  it.each([24, 49, 168, 720, 2160])(
    'reuses count rows for %s hours',
    async hours => {
      const reads: Record<string, unknown>[] = [];
      const client = fakeClient(
        (tool, args) => {
          if (tool === 'core_mcpserver_list') return SERVER_LIST;
          reads.push(args);
          return 'Result Type: matrix\nResult:';
        },
        undefined,
        args => {
          reads.push(args);
          const step = hours > 48 ? 86400 : 3600;
          const last =
            Date.parse(String(args.end)) / 1000 - ((hours * 3600) % step);
          const first = last - step;
          return [
            'Result Type: matrix',
            'Result: {mcpserver_name="a", tool="read", outcome="ok"} =>',
            `4 @[${first}]`,
            `6 @[${last}]`,
            '{mcpserver_name="b", tool="read", outcome="ok"} =>',
            `3 @[${last}]`,
            '{mcpserver_name="a", tool="write", outcome="error"} =>',
            `2 @[${last}]`,
            '{mcpserver_name="old", tool="old", outcome="ok"} =>',
            `5 @[${Date.parse(String(args.start)) / 1000}]`,
          ].join('\n');
        },
      );
      const { usage, complete } = await readMcpUsage(
        client,
        INSTALLATION,
        {},
        hours,
      );
      await getMcpToolLatency(client, INSTALLATION, {}, hours);
      expect(reads).toHaveLength(3);
      expect(reads.every(args => args.unlimited === 'true')).toBe(true);
      expect(usage.totals).toMatchObject({
        calls: 15,
        errors: 2,
        distinct_tools: 2,
      });
      expect(usage.top_tools).toEqual([
        { tool: 'read', calls: 13, errors: 0, p95_seconds: null },
        { tool: 'write', calls: 2, errors: 2, p95_seconds: null },
      ]);
      expect(usage.servers).toEqual([
        { server: 'a', calls: 12, errors: 2, p95_seconds: null },
        { server: 'b', calls: 3, errors: 0, p95_seconds: null },
      ]);
      expect(
        usage.buckets.reduce(
          (sum, bucket) => sum + bucket.ok + bucket.error,
          0,
        ),
      ).toBe(15);
      expect(usage.data_start).toBeUndefined();
      expect(complete).toBe(true);
    },
  );

  it('reads installation coverage separately from filtered counts', async () => {
    const queries: string[] = [];
    const client = fakeClient(
      (tool, args) => {
        if (tool === 'core_mcpserver_list') return SERVER_LIST;
        queries.push(String(args.query));
        const end = Date.parse(String(args.end)) / 1000;
        return String(args.query).includes('sum by (outcome)')
          ? `Result Type: matrix\nResult: {outcome="ok"} =>\n1 @[${end}]`
          : 'Result Type: matrix\nResult:';
      },
      undefined,
      args => {
        queries.push(String(args.query));
        return 'Result Type: matrix\nResult:';
      },
    );
    const { usage, complete } = await readMcpUsage(
      client,
      INSTALLATION,
      {},
      720,
      ['a'],
    );
    expect(queries[0]).toContain('mcpserver_name="a"');
    expect(queries).toContain(
      'sum by (outcome) (increase(muster_downstream_tool_calls_total[24h]))',
    );
    expect(usage.totals.calls).toBe(0);
    expect(usage.data_start).toBeDefined();
    expect(complete).toBe(true);
  });
});

describe('recorded usage series', () => {
  const NOW = new Date('2026-10-14T10:30:00Z');
  const ts = (iso: string) => Date.parse(iso) / 1000;
  const outcomes = (value: number, at: number) =>
    `Result Type: matrix\nResult: {outcome="ok"} =>\n${value} @[${at}]`;

  afterEach(() => {
    jest.useRealTimers();
  });

  it('reads every aggregate from the recorded series once they cover the window', async () => {
    jest.useFakeTimers({ now: NOW });
    // Recorded since before the week ahead of the 30-day window.
    recordedCounts = () =>
      `Result Type: matrix\nResult: {} =>\n3 @[${ts('2026-09-10T00:00:00Z')}]`;
    const queries: string[] = [];
    const client = fakeClient((tool, args) => {
      if (tool === 'core_mcpserver_list') return SERVER_LIST;
      queries.push(String(args.query));
      const end = Date.parse(String(args.end)) / 1000;
      return String(args.query).includes('sum by (outcome)')
        ? outcomes(7, end)
        : 'Result Type: matrix\nResult:';
    });

    const { usage } = await readMcpUsage(client, INSTALLATION, {}, 24 * 30);

    expect(queries.length).toBeGreaterThan(0);
    for (const query of queries) {
      expect(query).toContain('(sum_over_time(muster:downstream_tool_call');
      expect(query).not.toContain('increase(');
    }
    expect(queries).toContain(
      'sum by (outcome) (sum_over_time(muster:downstream_tool_calls:increase5m[24h]))',
    );
    expect(usage.totals.calls).toBe(7);
  });

  it('reads the raw series up to the first recorded step and the recorded ones after it', async () => {
    jest.useFakeTimers({ now: NOW });
    // The rule started during the day ending 2026-10-01: that day is read
    // raw, the days after it recorded.
    const cut = ts('2026-10-01T00:00:00Z');
    recordedCounts = () =>
      `Result Type: matrix\nResult: {} =>\n1 @[${cut}]\n3 @[${cut + 86400}]`;
    const seen: Array<Record<string, unknown>> = [];
    const client = fakeClient(
      (tool, args) => {
        if (tool === 'core_mcpserver_list') return SERVER_LIST;
        seen.push(args);
        const end = Date.parse(String(args.end)) / 1000;
        return String(args.query).includes('sum by (outcome)')
          ? outcomes(7, end)
          : 'Result Type: matrix\nResult:';
      },
      args => {
        // Ranges ending before now: the raw part and the week before.
        seen.push(args);
        return args.end === '2026-10-01T00:00:00.000Z' &&
          String(args.query).includes('sum by (outcome)')
          ? outcomes(5, cut)
          : 'Result Type: matrix\nResult:';
      },
    );

    const { usage } = await readMcpUsage(client, INSTALLATION, {}, 24 * 30);

    const coverage = seen.filter(args =>
      String(args.query).startsWith('sum by (outcome)'),
    );
    expect(
      coverage.map(args => [String(args.query), args.start, args.end]),
    ).toEqual(
      expect.arrayContaining([
        [
          'sum by (outcome) (increase(muster_downstream_tool_calls_total[24h]))',
          '2026-09-16T00:00:00.000Z',
          '2026-10-01T00:00:00.000Z',
        ],
        [
          'sum by (outcome) (sum_over_time(muster:downstream_tool_calls:increase5m[24h]))',
          '2026-10-02T00:00:00.000Z',
          '2026-10-15T00:00:00.000Z',
        ],
      ]),
    );
    // Both parts in one series: 5 raw calls and 7 recorded ones.
    expect(usage.totals.calls).toBe(12);
  });

  it('remembers where the recorded series start', async () => {
    jest.useFakeTimers({ now: NOW });
    let reads = 0;
    recordedCounts = () => {
      reads += 1;
      return 'Result Type: matrix\nResult:';
    };
    const client = fakeClient(tool =>
      tool === 'core_mcpserver_list'
        ? SERVER_LIST
        : 'Result Type: matrix\nResult:',
    );

    await readMcpUsage(client, INSTALLATION, {}, 24 * 30);
    await getMcpToolLatency(client, INSTALLATION, {}, 24 * 30);
    expect(reads).toBe(1);

    jest.setSystemTime(NOW.getTime() + 60 * 60_000);
    await getMcpToolLatency(client, INSTALLATION, {}, 24 * 30);
    expect(reads).toBe(2);
  });

  it('reads the raw series when it cannot tell where the recorded ones start, and asks again next time', async () => {
    jest.useFakeTimers({ now: NOW });
    let reads = 0;
    recordedCounts = () => {
      reads += 1;
      throw new Error('prometheus unavailable');
    };
    const queries: string[] = [];
    const client = fakeClient((tool, args) => {
      if (tool === 'core_mcpserver_list') return SERVER_LIST;
      queries.push(String(args.query));
      return 'Result Type: matrix\nResult:';
    });

    const latency = await getMcpToolLatency(client, INSTALLATION, {}, 24 * 30);
    const firstReads = reads;
    await getMcpToolLatency(client, INSTALLATION, {}, 24 * 30);

    expect(latency.available).toBe(true);
    expect(queries).toContain(
      'sum by (tool, le) (increase(muster_downstream_tool_call_duration_seconds_bucket[24h]))',
    );
    expect(firstReads).toBeGreaterThan(0);
    expect(reads).toBe(2 * firstReads);
  });
});

describe('getMcpToolLatency', () => {
  it('answers each tool’s p95 from the one per-tool histogram query, narrowed to the connectors', async () => {
    const queries: string[] = [];
    const client = fakeClient((tool, args) => {
      if (tool === 'core_mcpserver_list') {
        return SERVER_LIST;
      }
      queries.push(String(args.query));
      const end = Date.parse(String(args.end)) / 1000;
      return [
        'Result Type: matrix',
        'Result: {le="1", tool="x_kubernetes_list_pods"} =>',
        `50 @[${end}]`,
        '{le="5", tool="x_kubernetes_list_pods"} =>',
        `100 @[${end}]`,
        '{le="+Inf", tool="x_kubernetes_list_pods"} =>',
        `100 @[${end}]`,
        '{le="+Inf", tool="x_kubernetes_idle"} =>',
        `0 @[${end}]`,
      ].join('\n');
    });

    const latency = await getMcpToolLatency(client, INSTALLATION, {}, 24, [
      'gazelle-mcp-kubernetes',
    ]);

    expect(queries).toEqual([
      'sum by (tool, le) (increase(muster_downstream_tool_call_duration_seconds_bucket{mcpserver_name="gazelle-mcp-kubernetes"}[1h]))',
    ]);
    expect(latency).toEqual({
      available: true,
      range_hours: 24,
      tools: [
        // No observations: no quantile, not a confident zero.
        { tool: 'x_kubernetes_idle', p95_seconds: null },
        // le1=50, le5=100 → rank 95 → 1 + 4 * (45/50).
        { tool: 'x_kubernetes_list_pods', p95_seconds: 4.6 },
      ],
    });
  });

  it('reports unavailable when the query fails', async () => {
    const client = fakeClient(tool => {
      if (tool === 'core_mcpserver_list') {
        return SERVER_LIST;
      }
      throw new Error('mimir 504');
    });

    const latency = await getMcpToolLatency(client, INSTALLATION, {}, 720);

    expect(latency).toMatchObject({ available: false, tools: [] });
    expect(latency.reason).toMatch(/gazelle-mcp-prometheus.*mimir 504/);
  });

  it('reads through a set prometheusServer without listing the servers', async () => {
    const tools: string[] = [];
    const client = fakeClient(tool => {
      tools.push(tool);
      return 'Result Type: matrix\nResult:';
    });

    const latency = await getMcpToolLatency(
      client,
      { ...INSTALLATION, prometheusServer: 'custom-prom' },
      {},
      24,
    );

    expect(latency.available).toBe(true);
    expect(tools).not.toContain('core_mcpserver_list');
  });

  it('reports unavailable when no prometheus server is registered', async () => {
    const client = fakeClient(() => ({ mcpServers: [] }));

    const latency = await getMcpToolLatency(client, INSTALLATION, {}, 24);

    expect(latency.available).toBe(false);
    expect(latency.reason).toMatch(/no prometheus mcp server/i);
  });
});
