import { sessionCostOf, type SessionCostInput } from './sessionCost';

const priced: SessionCostInput = {
  subscription: false,
  model: 'claude-sonnet-4-5',
  tokens: { total: 1_200_000, prompt: 1_000_000, completion: 200_000 },
  rates: { blended: 0.000002 },
  tier: 'model',
  windowDays: 7,
};

describe('sessionCostOf', () => {
  it("estimates from the price of the session's own model", () => {
    expect(sessionCostOf(priced)).toEqual({
      kind: 'estimated',
      usd: 2.4,
      model: 'claude-sonnet-4-5',
      windowDays: 7,
    });
  });

  it("prefers the runtime's reported cost", () => {
    expect(
      sessionCostOf({
        ...priced,
        tokens: { ...priced.tokens, costUsd: 0.5 },
      }),
    ).toEqual({ kind: 'reported', usd: 0.5 });
  });

  it('shows a reported cost without a price for the model', () => {
    expect(
      sessionCostOf({
        ...priced,
        model: undefined,
        rates: {},
        tier: 'none',
        tokens: { ...priced.tokens, costUsd: 0.5 },
      }),
    ).toEqual({ kind: 'reported', usd: 0.5 });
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
      expect(
        sessionCostOf({
          ...priced,
          subscription,
          tokens: { ...priced.tokens, costUsd: 0.5 },
        }),
      ).toBeUndefined();
    },
  );
});
