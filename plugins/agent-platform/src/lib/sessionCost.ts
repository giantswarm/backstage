import type { TokenUsage } from '@giantswarm/backstage-plugin-agent-platform-common';
import { lastDaysNoun } from '@giantswarm/backstage-plugin-gs-react';
import type { TokenRateTier } from '../hooks/useTokenRates';
import { AVERAGE_RATE_CAVEAT } from './costBasis';
import { estimateCost, type TokenRates } from './costEstimate';

/**
 * What a session costs, where that is known: the runtime's own figure, or
 * the session's tokens at its model's observed price.
 */
export type SessionCost =
  | { kind: 'reported'; usd: number }
  | {
      kind: 'estimated';
      usd: number;
      /** The model whose price it is. */
      model: string;
      /** The days that price was averaged over. */
      windowDays: number;
    };

export type SessionCostInput = {
  /**
   * The session's model runs on a subscription (a ChatGPT login), or whether
   * it does is still being read: either way no cost is shown.
   */
  subscription: boolean | 'unknown';
  /** The session's model, as the provider names it, when it resolved. */
  model: string | undefined;
  /** Session totals from the timeline; `costUsd` is the runtime's figure. */
  tokens: TokenUsage;
  /** The observed rates, from `useTokenRates`. */
  rates: TokenRates;
  tier: TokenRateTier;
  windowDays: number;
};

/**
 * The session's cost, only where it is what the session costs, or a credible
 * estimate of it; `undefined` otherwise, and the chip then shows no cost at
 * all, not a placeholder.
 *
 * - **A subscription costs no per-token price.** A session on a ChatGPT
 *   login shows no cost, whatever a gateway price for its model or the
 *   runtime says: an API-equivalent figure is one the person does not pay.
 *   While the model is still being read, nothing shows either.
 * - **The runtime's reported cost** (the claude Harness, omp) wins when there
 *   is one: those runtimes run on an API key, and the figure is theirs for
 *   this session's own calls.
 * - **An estimate** needs the price of the session's model itself (`model`
 *   tier). An agent's or the installation's blended rate (`agent`,
 *   `installation`) is another mix of models, and the other tiers measured
 *   nothing.
 */
export function sessionCostOf(
  input: SessionCostInput,
): SessionCost | undefined {
  if (input.subscription !== false) {
    return undefined;
  }
  const reported = input.tokens.costUsd;
  if (reported !== undefined && Number.isFinite(reported)) {
    return { kind: 'reported', usd: reported };
  }
  if (input.tier !== 'model' || !input.model) {
    return undefined;
  }
  const usd = estimateCost(
    input.tokens.prompt,
    input.tokens.completion,
    input.rates,
  );
  return usd === undefined
    ? undefined
    : {
        kind: 'estimated',
        usd,
        model: input.model,
        windowDays: input.windowDays,
      };
}

/** The short note under the cost in the popover: where the figure comes from. */
export function describeSessionCost(
  cost: SessionCost,
  installation: string,
): string {
  if (cost.kind === 'reported') {
    return "As the agent's runtime reported it for the session's turns.";
  }
  return `${cost.model}'s average cost per token on ${installation} over ${lastDaysNoun(
    cost.windowDays,
  )}, applied to this session's tokens in and out. ${AVERAGE_RATE_CAVEAT}`;
}
