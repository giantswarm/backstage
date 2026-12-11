import type { TokenUsage } from '@giantswarm/backstage-plugin-agent-platform-common';
import { lastDaysNoun } from '@giantswarm/backstage-plugin-gs-react';
import type { TokenRateTier } from '../hooks/useTokenRates';
import { AVERAGE_RATE_CAVEAT } from './costBasis';
import {
  estimateCost,
  pricedTokenCount,
  type TokenRates,
} from './costEstimate';
import { formatTokens } from './formatNumbers';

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
      /**
       * Tokens the session counted beyond its input and output (thinking,
       * say), which the estimate does not price.
       */
      unpricedTokens: number;
    };

/**
 * Whether the session's model runs on a subscription, as far as the page
 * knows: `true` or `false` once its ModelConfig was read (or the agent names
 * none); `'unknown'` while the agent or its ModelConfig is still being read;
 * `'unreadable'` when the ModelConfig could not be read.
 */
export type SubscriptionState = boolean | 'unknown' | 'unreadable';

export type SessionCostInput = {
  subscription: SubscriptionState;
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
 * - **Nothing counted, nothing to price.** Before the first usage report there
 *   is no cost, not `$0.00`.
 * - **A subscription costs no per-token price.** A session on a ChatGPT
 *   login shows no cost, whatever a gateway price for its model or the
 *   runtime says: an API-equivalent figure is one the person does not pay.
 *   While the agent or its ModelConfig is still being read, nothing shows
 *   either, so the chip does not change twice.
 * - **The runtime's reported cost** (the claude Harness, omp) wins when every
 *   usage report carried one: those runtimes run on an API key, and the
 *   figure is theirs for this session's calls. A cost only some reports
 *   carried (a delegated agent on another runtime) is no cost of the whole,
 *   and a reported 0 is a model the runtime's price table does not know; both
 *   count as not reported.
 * - **An estimate** needs the price of the session's own model itself
 *   (`model` tier), and a ModelConfig that was read: an unreadable one leaves
 *   the reported cost only. An agent's or the installation's blended rate
 *   (`agent`, `installation`) is another mix of models, and the other tiers
 *   measured nothing.
 */
export function sessionCostOf(
  input: SessionCostInput,
): SessionCost | undefined {
  const { subscription, tokens } = input;
  if (subscription === true || subscription === 'unknown') {
    return undefined;
  }
  if (
    pricedTokenCount(tokens.prompt) + pricedTokenCount(tokens.completion) <=
    0
  ) {
    return undefined;
  }
  const reported = tokens.costUsd;
  if (
    reported !== undefined &&
    Number.isFinite(reported) &&
    reported > 0 &&
    !tokens.costPartial
  ) {
    return { kind: 'reported', usd: reported };
  }
  if (subscription === 'unreadable' || input.tier !== 'model' || !input.model) {
    return undefined;
  }
  const usd = estimateCost(tokens.prompt, tokens.completion, input.rates);
  if (usd === undefined) {
    return undefined;
  }
  return {
    kind: 'estimated',
    usd,
    model: input.model,
    windowDays: input.windowDays,
    unpricedTokens: pricedTokenCount(
      tokens.total - tokens.prompt - tokens.completion,
    ),
  };
}

/**
 * The short note under the cost in the popover: where the figure comes from,
 * and, in a converted currency, that it was converted from USD.
 */
export function describeSessionCost(
  cost: SessionCost,
  installation: string,
  converted = false,
): string {
  const conversion = converted
    ? ' Converted from USD at the configured rate.'
    : '';
  if (cost.kind === 'reported') {
    return `As the agent's runtime reported it for the session's turns.${conversion}`;
  }
  const unpriced =
    cost.unpricedTokens > 0
      ? ` The ${formatTokens(
          cost.unpricedTokens,
        )} other tokens, such as thinking, are not priced.`
      : '';
  return `${cost.model}'s average cost per token on ${installation} over ${lastDaysNoun(
    cost.windowDays,
  )}, applied to this session's tokens in and out.${unpriced} ${AVERAGE_RATE_CAVEAT}${conversion}`;
}
