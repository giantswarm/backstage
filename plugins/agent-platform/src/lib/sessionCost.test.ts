import {
  describeSessionCost,
  sessionCostOf,
  type SessionCostInput,
} from './sessionCost';

const priced: SessionCostInput = {
  subscription: false,
  model: 'claude-sonnet-4-5',
  tokens: { total: 1_200_000, prompt: 1_000_000, completion: 200_000 },
  rates: { blended: 0.000002 },
  tier: 'model',
  windowDays: 7,
};
const withReported = {
  ...priced,
  tokens: { ...priced.tokens, costUsd: 0.5 },
};

describe('sessionCostOf', () => {
  it("estimates from the price of the session's own model", () => {
    expect(sessionCostOf(priced)).toEqual({
      kind: 'estimated',
      usd: 2.4,
      model: 'claude-sonnet-4-5',
      windowDays: 7,
      unpricedTokens: 0,
    });
  });

  it('counts the tokens beyond input and output, which it does not price', () => {
    expect(
      sessionCostOf({
        ...priced,
        tokens: { ...priced.tokens, total: 1_250_000 },
      }),
    ).toMatchObject({ kind: 'estimated', usd: 2.4, unpricedTokens: 50_000 });
  });

  it('shows no cost before any token was counted', () => {
    const none = { total: 0, prompt: 0, completion: 0 };
    expect(sessionCostOf({ ...priced, tokens: none })).toBeUndefined();
    expect(
      sessionCostOf({ ...priced, tokens: { ...none, costUsd: 0 } }),
    ).toBeUndefined();
  });

  it("prefers the runtime's reported cost", () => {
    expect(sessionCostOf(withReported)).toEqual({
      kind: 'reported',
      usd: 0.5,
    });
  });

  it('shows a reported cost without a price for the model', () => {
    expect(
      sessionCostOf({
        ...withReported,
        model: undefined,
        rates: {},
        tier: 'none',
      }),
    ).toEqual({ kind: 'reported', usd: 0.5 });
  });

  it('takes a reported 0 as not reported, and estimates', () => {
    expect(
      sessionCostOf({ ...priced, tokens: { ...priced.tokens, costUsd: 0 } }),
    ).toMatchObject({ kind: 'estimated', usd: 2.4 });
  });

  it('takes a cost only some reports carried as not reported, and estimates', () => {
    expect(
      sessionCostOf({
        ...priced,
        tokens: { ...priced.tokens, costUsd: 0.5, costPartial: true },
      }),
    ).toMatchObject({ kind: 'estimated', usd: 2.4 });
  });

  it('shows only a reported cost when the model could not be read', () => {
    expect(
      sessionCostOf({ ...withReported, subscription: 'unreadable' }),
    ).toEqual({ kind: 'reported', usd: 0.5 });
    expect(
      sessionCostOf({ ...priced, subscription: 'unreadable' }),
    ).toBeUndefined();
  });

  it.each(['agent', 'installation'] as const)(
    'estimates nothing from the %s blend',
    tier => {
      expect(
        sessionCostOf({ ...priced, model: undefined, tier }),
      ).toBeUndefined();
    },
  );

  it.each(['none', 'loading', 'unavailable', 'error'] as const)(
    'estimates nothing when the tier is %s',
    tier => {
      expect(sessionCostOf({ ...priced, rates: {}, tier })).toBeUndefined();
    },
  );

  it.each([true, 'unknown'] as const)(
    'shows no cost on a subscription (%s), reported or priced',
    subscription => {
      expect(sessionCostOf({ ...withReported, subscription })).toBeUndefined();
    },
  );
});

describe('describeSessionCost', () => {
  it('says where a reported cost comes from, converted or not', () => {
    const cost = { kind: 'reported', usd: 0.5 } as const;
    expect(describeSessionCost(cost, 'gazelle')).toBe(
      "As the agent's runtime reported it for the session's turns.",
    );
    expect(describeSessionCost(cost, 'gazelle', true)).toBe(
      "As the agent's runtime reported it for the session's turns. Converted from USD at the configured rate.",
    );
  });
});
