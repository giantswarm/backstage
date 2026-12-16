import {
  addTokenUsage,
  isAgentToolName,
  isFunctionCallPart,
  isInternalToolName,
  MUSTER_PROXY_LABEL,
  musterToolserversOf,
  readUsageReport,
  readNestedTokenUsage,
  readMusterMetaCall,
  readProposedCall,
  readTaskUsage,
  readTokenUsage,
  unwrapProxiedCall,
  USAGE_EXTENSION_URI,
} from './kagentParts';

// The toolservers of an agent named meadow-agent: its carrier and muster.
const TOOLSERVERS = musterToolserversOf('meadow-agent');

describe('musterToolserversOf', () => {
  it('names muster and the agent carrier', () => {
    expect(musterToolserversOf('meadow-agent')).toEqual([
      'muster',
      'meadow-agent',
    ]);
    expect(musterToolserversOf()).toEqual(['muster']);
  });
});

describe('unwrapProxiedCall', () => {
  it('looks through the wrapper to the tool actually invoked', () => {
    const unwrapped = unwrapProxiedCall({
      id: 'c1',
      name: 'call_tool',
      args: { name: 'x_kubernetes_get', arguments: { namespace: 'kagent' } },
    });

    expect(unwrapped).toEqual({
      id: 'c1',
      name: 'x_kubernetes_get',
      args: { namespace: 'kagent' },
      via: MUSTER_PROXY_LABEL,
      muster: { tool: 'call_tool', identifier: 'call_tool' },
    });
  });

  it('looks through a toolserver prefix and its extra arguments wrapper', () => {
    expect(
      unwrapProxiedCall(
        {
          id: 'c2',
          name: 'meadow-agent.call_tool',
          args: {
            arguments: {
              name: 'x_kubernetes_logs',
              arguments: { namespace: 'kagent', tailLines: 1000 },
            },
          },
        },
        TOOLSERVERS,
      ),
    ).toEqual({
      id: 'c2',
      name: 'x_kubernetes_logs',
      args: { namespace: 'kagent', tailLines: 1000 },
      via: MUSTER_PROXY_LABEL,
      muster: { tool: 'call_tool', identifier: 'meadow-agent.call_tool' },
    });
  });

  it('gives any other meta tool its own arguments, keeping its name', () => {
    expect(
      unwrapProxiedCall(
        {
          id: 'c3',
          name: 'meadow-agent.filter_tools',
          args: { arguments: { pattern: 'x_kubernetes_*' } },
        },
        TOOLSERVERS,
      ),
    ).toEqual({
      id: 'c3',
      name: 'meadow-agent.filter_tools',
      args: { pattern: 'x_kubernetes_*' },
      muster: { tool: 'filter_tools', identifier: 'meadow-agent.filter_tools' },
    });
  });

  it('leaves a namespaced call_tool without a tool name as it came', () => {
    const call = {
      name: 'meadow-agent.call_tool',
      args: { arguments: { arguments: { namespace: 'kagent' } } },
    };

    expect(unwrapProxiedCall(call, TOOLSERVERS)).toBe(call);
  });

  it.each([
    ['another server', 'wiki.call_tool'],
    ['the agent carrier when not told of it', 'meadow-agent.call_tool'],
  ])('leaves a call_tool of %s alone', (_, name) => {
    const call = {
      name,
      args: { arguments: { name: 'x_kubernetes_logs', arguments: {} } },
    };

    expect(unwrapProxiedCall(call)).toBe(call);
  });

  it('unwraps a proxied call that genuinely has no arguments', () => {
    // `{ name }` alone is the wrapper and nothing else, so there is no payload
    // to lose by unwrapping.
    expect(
      unwrapProxiedCall({ name: 'call_tool', args: { name: 'x_core_ping' } }),
    ).toEqual({
      id: undefined,
      name: 'x_core_ping',
      args: undefined,
      via: MUSTER_PROXY_LABEL,
      muster: { tool: 'call_tool', identifier: 'call_tool' },
    });
  });

  it('leaves the wrapper untouched when it carries an unexpected key', () => {
    // The promise this test exists for: if muster ever moves the inner payload,
    // showing the real tool name beside a silently-empty `args` would render a
    // row with nothing to expand. Degrading to the wrapper keeps the call whole.
    const call = {
      name: 'call_tool',
      args: { name: 'x_kubernetes_get', input: { namespace: 'kagent' } },
    };

    expect(unwrapProxiedCall(call)).toBe(call);
  });

  it('leaves a call that is not proxied alone', () => {
    const call = { name: 'x_prometheus_execute_query', args: { query: 'up' } };

    expect(unwrapProxiedCall(call)).toBe(call);
  });
});

describe('readMusterMetaCall', () => {
  it.each([
    ['call_tool', { name: 'x_a_b' }, 'call_tool'],
    ['meadow-agent.call_tool', { arguments: { name: 'x_a_b' } }, 'call_tool'],
    ['muster.list_core_tools', { arguments: {} }, 'list_core_tools'],
    ['meadow-agent.get_prompt', { arguments: { name: 'p' } }, 'get_prompt'],
    ['get_resource', { uri: 'file:///a' }, 'get_resource'],
    ['list_tools', { limit: 5, offset: 10 }, 'list_tools'],
  ])('reads %s as %s', (name, args, tool) => {
    expect(readMusterMetaCall({ name, args }, TOOLSERVERS)?.tool).toBe(tool);
  });

  it('reads a call with no arguments', () => {
    expect(
      readMusterMetaCall({ name: 'meadow-agent.list_tools' }, TOOLSERVERS),
    ).toEqual({
      tool: 'list_tools',
      identifier: 'meadow-agent.list_tools',
    });
  });

  it('keeps the arguments of a call with no prefix as they are', () => {
    expect(
      readMusterMetaCall({
        name: 'get_prompt',
        args: { name: 'p', arguments: { topic: 'a' } },
      })?.args,
    ).toEqual({ name: 'p', arguments: { topic: 'a' } });
  });

  it.each([
    ['a tool that is no meta tool', { name: 'x_kubernetes_logs', args: {} }],
    ['a prefix and nothing else', { name: 'meadow-agent.', args: {} }],
    ['a name that only ends like one', { name: 'my_call_tool', args: {} }],
    ['a payload that is no object', { name: 'filter_tools', args: 'pods' }],
    ['a payload that is a list', { name: 'filter_tools', args: ['pods'] }],
    [
      'describe_tool without the tool',
      { name: 'meadow-agent.describe_tool', args: { arguments: {} } },
    ],
    [
      'get_resource without the uri',
      { name: 'get_resource', args: { uri: '' } },
    ],
    [
      'a list_tools with keys muster does not know',
      { name: 'list_tools', args: { server: 'github' } },
    ],
    [
      'a bare call still in a wrapper',
      { name: 'list_tools', args: { arguments: {} } },
    ],
    [
      'a limit that is no number',
      { name: 'list_tools', args: { limit: 'all' } },
    ],
    [
      'a call_tool whose arguments are no object',
      { name: 'call_tool', args: { name: 'x_a_b', arguments: 'pods' } },
    ],
    [
      "another server's meta-named tool",
      { name: 'wiki.list_resources', args: { arguments: {} } },
    ],
    [
      'a server name with a dot in it',
      { name: 'muster.v2.list_core_tools', args: { arguments: {} } },
    ],
  ])('reads nothing for %s', (_, call) => {
    expect(readMusterMetaCall(call, TOOLSERVERS)).toBeUndefined();
  });
});

describe('readProposedCall', () => {
  it('names the tool behind call_tool, its own arguments and the hint', () => {
    expect(
      readProposedCall({
        originalFunctionCall: {
          id: 'c1',
          name: 'call_tool',
          args: {
            name: 'x_site-control_schedule_rollback',
            arguments: { release: 'v1.2.3', window: 'tonight' },
          },
        },
        toolConfirmation: { hint: 'Please approve.' },
      }),
    ).toEqual({
      name: 'x_site-control_schedule_rollback',
      args: { release: 'v1.2.3', window: 'tonight' },
      via: MUSTER_PROXY_LABEL,
      muster: { tool: 'call_tool', identifier: 'call_tool' },
      hint: 'Please approve.',
    });
  });

  it('gives a prefixed meta call the arguments Allow sends and the read ones apart', () => {
    expect(
      readProposedCall(
        {
          originalFunctionCall: {
            id: 'c2',
            name: 'meadow-agent.filter_tools',
            args: { arguments: { pattern: 'x_github_*' } },
          },
        },
        TOOLSERVERS,
      ),
    ).toEqual({
      name: 'meadow-agent.filter_tools',
      args: { arguments: { pattern: 'x_github_*' } },
      muster: {
        tool: 'filter_tools',
        identifier: 'meadow-agent.filter_tools',
        args: { pattern: 'x_github_*' },
      },
    });
  });

  it('reads a direct call as it is', () => {
    expect(
      readProposedCall({
        originalFunctionCall: { name: 'flux_reconcile', args: { a: 1 } },
      }),
    ).toEqual({ name: 'flux_reconcile', args: { a: 1 } });
  });

  it('reads nothing without a proposed call', () => {
    expect(readProposedCall({})).toBeUndefined();
    expect(readProposedCall(undefined)).toBeUndefined();
  });
});

describe('readUsageReport', () => {
  const report = (bag: Record<string, unknown>) =>
    readUsageReport({ 'kagent.dev/a2a/usage': bag })?.context;

  it("reads an ADK bag as one call's prompt plus output", () => {
    expect(
      report({ promptTokenCount: 2_900, candidatesTokenCount: 58 }),
    ).toEqual({ tokens: 2_958, perCall: true });
  });

  it('reads a legacy-prefixed bag', () => {
    expect(
      readUsageReport({ adk_usage_metadata: { promptTokenCount: 760 } }),
    ).toEqual({
      usage: { total: 760, prompt: 760, completion: 0 },
      context: { tokens: 760, perCall: true },
    });
  });

  it('reads a bag that counts only a total', () => {
    expect(report({ totalTokenCount: 6_000 })).toEqual({
      tokens: 6_000,
      perCall: true,
    });
  });

  it('reads a claude Harness turn total over several calls as not per call', () => {
    expect(
      report({
        promptTokenCount: 70_958,
        candidatesTokenCount: 380,
        totalTokenCount: 71_338,
        costUsd: 0.13,
        numTurns: 4,
      }),
    ).toEqual({ tokens: 71_338, perCall: false });
  });

  it('reads a claude Harness turn of exactly one call as per call', () => {
    expect(
      report({ promptTokenCount: 900, costUsd: 0.01, numTurns: 1 }),
    ).toEqual({ tokens: 900, perCall: true });
  });

  it.each([
    ['a missing', { costUsd: 0.13 }],
    ['a fractional', { costUsd: 0.13, numTurns: 2.5 }],
    ['a string', { numTurns: '1' }],
  ])(
    'does not trust a Harness bag with %s call count as one call',
    (_, extra) => {
      // Failing closed: a sum over calls must not pass for a context.
      expect(report({ promptTokenCount: 70_958, ...extra })?.perCall).toBe(
        false,
      );
    },
  );

  it('reads nothing from a bag that counts no tokens', () => {
    expect(readUsageReport({ 'kagent.dev/a2a/usage': {} })).toBeUndefined();
    expect(readUsageReport(undefined)).toBeUndefined();
  });
});

describe('readTaskUsage', () => {
  it('reads the usage extension payload kagent stores on a task', () => {
    expect(USAGE_EXTENSION_URI).toBe('https://kagent.dev/extensions/usage/v1');
    expect(
      readTaskUsage({
        [USAGE_EXTENSION_URI]: {
          inputTokens: 1_300,
          outputTokens: 210,
          reasoningTokens: 40,
          cachedInputTokens: 800,
          totalTokens: 1_550,
          models: [{ model: 'gpt-4o', inputTokens: 1_300, totalTokens: 1_550 }],
        },
      }),
    ).toEqual({ total: 1_550, prompt: 1_300, completion: 210 });
  });

  it('derives a missing total from the parts, reasoning included', () => {
    expect(
      readTaskUsage({
        [USAGE_EXTENSION_URI]: {
          inputTokens: 100,
          outputTokens: 20,
          reasoningTokens: 5,
        },
      }),
    ).toEqual({ total: 125, prompt: 100, completion: 20 });
  });

  it.each([
    ['no metadata', undefined],
    ['no payload', { 'kagent.dev/a2a/usage': { promptTokenCount: 10 } }],
    ['a payload that is not an object', { [USAGE_EXTENSION_URI]: 'n/a' }],
    ['a payload counting nothing', { [USAGE_EXTENSION_URI]: {} }],
  ])('reads nothing from %s', (_, metadata) => {
    expect(readTaskUsage(metadata)).toBeUndefined();
  });
});

describe('readTokenUsage', () => {
  it('reads usage written under kagent.dev/a2a/usage', () => {
    expect(
      readTokenUsage({
        'kagent.dev/a2a/usage': {
          promptTokenCount: 2_900,
          candidatesTokenCount: 58,
        },
      }),
    ).toEqual({ total: 2_958, prompt: 2_900, completion: 58 });
  });

  it('reads usage written under the kagent_ prefix', () => {
    expect(
      readTokenUsage({
        kagent_usage_metadata: {
          promptTokenCount: 3_854,
          candidatesTokenCount: 211,
          totalTokenCount: 4_065,
        },
      }),
    ).toEqual({ total: 4_065, prompt: 3_854, completion: 211 });
  });

  it('reads usage written under the adk_ prefix', () => {
    // Both prefixes occur on one installation — two gazelle sessions a day apart
    // carried different ones — so reading only one silently zeroes a session.
    expect(
      readTokenUsage({
        adk_usage_metadata: {
          promptTokenCount: 100,
          candidatesTokenCount: 20,
          totalTokenCount: 120,
        },
      }),
    ).toEqual({ total: 120, prompt: 100, completion: 20 });
  });

  it('derives the total when kagent reports none', () => {
    // Real gazelle sessions carry exactly these two fields and no
    // `totalTokenCount`, so summing reported totals gave "Total 0" beside
    // millions of input tokens.
    expect(
      readTokenUsage({
        adk_usage_metadata: {
          promptTokenCount: 1_000,
          candidatesTokenCount: 40,
        },
      }),
    ).toEqual({ total: 1_040, prompt: 1_000, completion: 40 });
  });

  it('prefers a reported total that exceeds the parts', () => {
    // A model billing thinking tokens separately counts them in the total and
    // in neither part, so the reported total is the truer number.
    expect(
      readTokenUsage({
        kagent_usage_metadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 5,
          totalTokenCount: 40,
        },
      }),
    ).toEqual({ total: 40, prompt: 10, completion: 5 });
  });

  it('falls back past a canonical usage that counts nothing', () => {
    expect(
      readTokenUsage({
        'kagent.dev/a2a/usage': {},
        adk_usage_metadata: { promptTokenCount: 7, candidatesTokenCount: 3 },
      }),
    ).toEqual({ total: 10, prompt: 7, completion: 3 });
  });

  it('returns undefined for a bag with no usage at all', () => {
    expect(readTokenUsage({})).toBeUndefined();
    expect(readTokenUsage(undefined)).toBeUndefined();
    expect(
      readTokenUsage({
        kagent_usage_metadata: {
          promptTokenCount: 0,
          candidatesTokenCount: 0,
        },
      }),
    ).toBeUndefined();
  });
});

describe('reported cost', () => {
  const bag = (usage: Record<string, unknown>) => ({
    'kagent.dev/a2a/usage': {
      promptTokenCount: 10,
      candidatesTokenCount: 2,
      ...usage,
    },
  });

  it('reads the costUsd a runtime reports beside the tokens', () => {
    expect(readTokenUsage(bag({ costUsd: 0.25 }))).toEqual({
      total: 12,
      prompt: 10,
      completion: 2,
      costUsd: 0.25,
    });
  });

  it('leaves the cost out when none, or no usable one, is reported', () => {
    for (const costUsd of [undefined, null, '0.25', -1, Number.NaN]) {
      expect(readTokenUsage(bag({ costUsd }))).not.toHaveProperty('costUsd');
    }
  });

  it('keeps a reported zero', () => {
    expect(readTokenUsage(bag({ costUsd: 0 }))?.costUsd).toBe(0);
  });

  it('sums the costs reported and stays absent when neither side reports one', () => {
    const reported = { total: 1, prompt: 1, completion: 0, costUsd: 0.5 };
    const unreported = { total: 2, prompt: 1, completion: 1 };

    expect(addTokenUsage(reported, reported).costUsd).toBe(1);
    expect(addTokenUsage(unreported, reported).costUsd).toBe(0.5);
    expect(addTokenUsage(reported, unreported).costUsd).toBe(0.5);
    expect(addTokenUsage(unreported, unreported)).not.toHaveProperty('costUsd');
  });
});

describe('readNestedTokenUsage', () => {
  it('falls back past a usage field that counts nothing', () => {
    expect(
      readNestedTokenUsage({
        usage: {},
        kagent_usage_metadata: { promptTokenCount: 5, candidatesTokenCount: 1 },
      }),
    ).toEqual({ total: 6, prompt: 5, completion: 1 });
  });

  it("reads the usage field of a delegated agent's response", () => {
    expect(
      readNestedTokenUsage({
        result: 'done',
        usage: { promptTokenCount: 40, candidatesTokenCount: 2 },
      }),
    ).toEqual({ total: 42, prompt: 40, completion: 2 });
  });

  it('reads the kagent_usage_metadata key older runtimes wrote', () => {
    expect(
      readNestedTokenUsage({
        result: 'done',
        kagent_usage_metadata: {
          promptTokenCount: 40,
          candidatesTokenCount: 2,
        },
      }),
    ).toEqual({ total: 42, prompt: 40, completion: 2 });
  });
});

describe('tool name predicates', () => {
  it('recognises a delegation by its encoded namespace separator', () => {
    expect(isAgentToolName('kagent__NS__sre_agent')).toBe(true);
    expect(isAgentToolName('x_kubernetes_get')).toBe(false);
    expect(isAgentToolName(undefined)).toBe(false);
  });

  it('recognises the ADK plumbing that is never shown as a tool call', () => {
    expect(isInternalToolName('ask_user')).toBe(true);
    expect(isInternalToolName('adk_request_credential')).toBe(true);
    expect(isInternalToolName('x_kubernetes_get')).toBe(false);
    expect(isInternalToolName(undefined)).toBe(false);
  });

  it('recognises a function-call part by its metadata, not its shape', () => {
    expect(
      isFunctionCallPart({
        kind: 'data',
        data: { name: 'x_kubernetes_get' },
        metadata: { adk_type: 'function_call' },
      }),
    ).toBe(true);
    expect(
      isFunctionCallPart({
        kind: 'data',
        data: { name: 'x_kubernetes_get' },
        metadata: { adk_type: 'function_response' },
      }),
    ).toBe(false);
  });
});

describe('addTokenUsage and a cost only some reports carried', () => {
  const none = { total: 0, prompt: 0, completion: 0 };
  const costed = { total: 100, prompt: 80, completion: 20, costUsd: 0.5 };
  const uncosted = { total: 300, prompt: 250, completion: 50 };

  it('keeps a cost every report carried whole', () => {
    const sum = addTokenUsage(addTokenUsage(none, costed), costed);
    expect(sum.costUsd).toBe(1);
    expect(sum.costPartial).toBeUndefined();
  });

  it('marks a cost that a report without one shares the total with', () => {
    expect(
      addTokenUsage(addTokenUsage(none, uncosted), costed).costPartial,
    ).toBe(true);
    expect(
      addTokenUsage(addTokenUsage(none, costed), uncosted).costPartial,
    ).toBe(true);
  });

  it('keeps the mark through later sums', () => {
    const partial = addTokenUsage(addTokenUsage(none, costed), uncosted);
    expect(addTokenUsage(partial, costed).costPartial).toBe(true);
  });

  it('marks nothing without any cost', () => {
    expect(addTokenUsage(uncosted, uncosted).costPartial).toBeUndefined();
  });
});
