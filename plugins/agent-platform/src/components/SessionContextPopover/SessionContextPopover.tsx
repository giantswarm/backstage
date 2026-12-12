import { ReactNode } from 'react';
import { Button, DialogTrigger, Popover, Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import { useSignedInConfig } from '@giantswarm/backstage-plugin-gs-react';
import type {
  ContextReading,
  TokenUsage,
} from '@giantswarm/backstage-plugin-agent-platform-common';

import { contextWindowFor, contextUsage } from '../../lib/contextWindows';
import {
  formatCount,
  usePhoneLayout,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  formatMoney,
  formatPercent,
  formatTokens,
  isConvertedCurrency,
  useCurrency,
} from '../../lib/formatNumbers';
import { describeSessionCost, type SessionCost } from '../../lib/sessionCost';

const useStyles = makeStyles(theme => ({
  // The cost (where there is one), a divider and the context ring with its
  // figure — one quiet bui button that opens the details, on the neutral
  // ground of a chip rather than a tertiary button's bare one.
  trigger: {
    background: `var(--bui-bg-neutral-2, ${theme.palette.action.hover})`,
    color: `var(--bui-fg-secondary, ${theme.palette.text.secondary})`,
    whiteSpace: 'nowrap',
    // A quiet figure, not a call to action: bui sets its buttons' text bold.
    fontWeight: 'normal',
    '& > span': {
      gap: theme.spacing(1.25),
    },
    '&[data-hovered]': {
      color: `var(--bui-fg-primary, ${theme.palette.text.primary})`,
    },
  },
  divider: {
    width: 1,
    height: 12,
    background: `var(--bui-border-2, ${theme.palette.divider})`,
  },
  context: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.75),
    fontWeight: 'normal',
  },
  content: {
    // Narrow enough for a 375px viewport with the pane's own padding.
    width: 'min(300px, calc(100vw - 48px))',
    display: 'flex',
    flexDirection: 'column',
    padding: theme.spacing(0.5, 0.5),
  },
  row: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: theme.spacing(2),
    fontSize: '0.8125rem',
    padding: theme.spacing(0.75, 0),
    color: `var(--bui-fg-secondary, ${theme.palette.text.secondary})`,
  },
  rowValue: {
    fontWeight: 500,
    color: `var(--bui-fg-primary, ${theme.palette.text.primary})`,
    textAlign: 'right',
  },
  bar: {
    height: 6,
    borderRadius: 3,
    background: `var(--bui-bg-neutral-2, ${theme.palette.action.hover})`,
    overflow: 'hidden',
    margin: theme.spacing(0.5, 0, 1),
  },
  barFill: {
    height: '100%',
    background: `var(--bui-accent-bg, ${theme.palette.primary.main})`,
  },
  hint: {
    marginBottom: theme.spacing(0.75),
  },
}));

/** The ring in the trigger: how full the context window is, at a glance. */
function ContextRing({ percent }: { percent: number }) {
  const circumference = 2 * Math.PI * 7.5;
  const filled = (Math.min(100, Math.max(0, percent)) / 100) * circumference;
  return (
    <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
      <circle
        cx="10"
        cy="10"
        r="7.5"
        fill="none"
        stroke="var(--bui-border-1, #dfe7ec)"
        strokeWidth="3"
      />
      <circle
        cx="10"
        cy="10"
        r="7.5"
        fill="none"
        stroke="var(--bui-accent-bg, #009fff)"
        strokeWidth="3"
        strokeDasharray={`${filled} ${circumference}`}
        strokeLinecap="round"
        transform="rotate(-90 10 10)"
      />
    </svg>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  const classes = useStyles();
  return (
    <div className={classes.row}>
      <span>{label}</span>
      <span className={classes.rowValue}>{value}</span>
    </div>
  );
}

export type SessionContextPopoverProps = {
  /**
   * The model as the provider names it, for the context-window lookup —
   * the agent's ModelConfig `spec.model`, when it could be resolved.
   */
  model?: string;
  /** Session totals from the timeline. */
  tokens: TokenUsage;
  /** The newest usage reading — the context numerator; see `SessionTimeline.context`. */
  context?: ContextReading;
  /** The session's turn count. */
  taskCount: number;
  /** The installation the session runs on: the cost's currency and basis. */
  installation: string;
  /**
   * What the session costs, only where that is known (`sessionCostOf`):
   * without it the chip and the popover show no cost at all.
   */
  cost?: SessionCost;
};

/**
 * How full the session's context window is, behind one chip in the
 * composer's controls — always on screen, rather than scrolled away with the
 * page header. The popover, which opens upward for the same reason, adds the
 * session's model, token totals and turns.
 *
 * **Context used** is the newest turn's largest model call (prompt plus
 * output; see `SessionTimeline.context`) against the model's context window
 * from app-config (`agentPlatform.models.contextWindows`). A model the table
 * does not name shows the raw token count instead of a share — claiming a
 * percentage of an unknown window would be invented precision — and so does a
 * count above the configured window; a line under the row says which.
 *
 * Without a reading — no turn yet, or a runtime that reports only turn totals
 * (the claude Harness) — the chip never shows the model in its place: it is
 * the cost alone where one is known (the popover's row then reads "Not
 * reported"), and there is no chip otherwise.
 *
 * **Cost** shows only where it is real (`sessionCostOf`): the runtime's
 * reported figure, or the session's tokens at its own model's observed
 * price. The chip then leads with it, before a divider, and the popover has
 * a row for it with a one-line basis. A session on a subscription, or one
 * whose model has no price of its own, shows no cost and no placeholder: the
 * chip is the context alone. At phone width the chip has room for one
 * figure: the cost where there is one, the context otherwise. Costs show in the installation's configured
 * currency (`gs.installations.<name>.currency`), USD otherwise.
 */
export function SessionContextPopover({
  model,
  tokens,
  context: contextReading,
  taskCount,
  installation,
  cost,
}: SessionContextPopoverProps) {
  const classes = useStyles();
  const currency = useCurrency(installation);
  // The chip rounds to cents, a price tag's format, for either kind; the
  // popover keeps the finer figure.
  const chipCost = cost && formatMoney(cost.usd, currency, { cents: true });
  // A phone's composer has room for one figure: the cost where there is
  // one, the context otherwise. Beside a cost, a configured window still
  // shows as its ring alone, so how full it is stays in view. The popover
  // still has both figures.
  const isPhone = usePhoneLayout();
  const costText = cost && formatMoney(cost.usd, currency);

  const { config } = useSignedInConfig();
  const windows = config?.getOptional<Record<string, unknown>>(
    'agentPlatform.models.contextWindows',
  );
  const context = contextUsage(
    contextReading,
    contextWindowFor(model, windows),
  );

  let chip: ReactNode;
  // The ring alone, for a phone's priced chip; only where there is a share.
  let ring: ReactNode = null;
  let contextValue: string;
  // What the chip shows, said for a screen reader.
  let chipLabel: string;
  // The same, after the cost on a priced chip's name.
  let pricedLabel: string;
  // Why no share shows beside a raw count.
  let windowHint: string | undefined;
  if (context.kind === 'share') {
    ring = <ContextRing percent={context.percent} />;
    chip = (
      <>
        <ContextRing percent={context.percent} />
        {formatPercent(context.percent)}
      </>
    );
    contextValue = `${formatTokens(context.usedTokens)} of ${formatTokens(
      context.windowTokens,
    )} · ${formatPercent(context.percent)}`;
    chipLabel = `${formatPercent(context.percent)} used`;
    pricedLabel = `context window ${chipLabel}`;
  } else if (context.kind === 'tokens' || context.kind === 'over-window') {
    // Above the configured window the count stands, without a share of a
    // window it contradicts.
    chip = `${formatTokens(context.usedTokens)} ctx`;
    contextValue = `${formatTokens(context.usedTokens)} tokens`;
    chipLabel = `${formatTokens(context.usedTokens)} tokens of context`;
    pricedLabel = chipLabel;
    // No catch-all window: a model the table does not name (a release newer
    // than the table, say) shows its count and says why there is no share,
    // rather than a share of a window it may not have.
    windowHint =
      context.kind === 'over-window'
        ? `Above the ${formatTokens(
            context.windowTokens,
          )} context window configured for this model: the setting may be too small, or the turn ran on another model.`
        : 'No context window is configured for this model, so no share is shown.';
  } else {
    // No reading: the chip never names the model in its place (the model is
    // the agent's business, not the box's). A known cost still stands alone;
    // without one there is no chip on a phone. A desktop keeps a neutral
    // "Details" chip once the session has usage, so its model, tokens and
    // turns stay in reach without the model's name on the composer.
    if (!chipCost && (isPhone || tokens.total === 0)) {
      return null;
    }
    chip = chipCost ? null : 'Details';
    contextValue = 'Not reported';
    chipLabel = 'not reported';
    pricedLabel = `context ${chipLabel}`;
    // A turn total says why; before any turn there is nothing to explain.
    if (context.kind === 'unmeasured') {
      windowHint =
        'This runtime reports usage per turn, not per model call, so the context in use is not known.';
    }
  }

  let triggerLabel = 'Session details';
  if (chipCost) {
    triggerLabel = `Session cost and context: ${chipCost}, ${pricedLabel}`;
  } else if (context.kind !== 'none' && context.kind !== 'unmeasured') {
    triggerLabel = `Context window: ${chipLabel}`;
  }

  return (
    <DialogTrigger>
      <Button
        variant="tertiary"
        size="small"
        className={classes.trigger}
        aria-label={triggerLabel}
      >
        {chipCost && <span>{chipCost}</span>}
        {chipCost && chip && !isPhone && (
          <span className={classes.divider} aria-hidden="true" />
        )}
        {chip && !(isPhone && chipCost) && (
          <span className={classes.context}>{chip}</span>
        )}
        {isPhone && chipCost && ring && (
          <span className={classes.context} data-testid="context-ring-only">
            {ring}
          </span>
        )}
      </Button>
      {/* bui's Popover does not pass a name on, so the content is the named
          dialog; react-aria then leaves the popover itself unroled. */}
      <Popover placement="top end">
        <div
          className={classes.content}
          role="dialog"
          aria-label={cost ? 'Session cost and context' : 'Context window'}
        >
          <Text variant="body-small" weight="bold">
            This session
          </Text>
          {model && <Row label="Model" value={model} />}
          {cost && (
            <>
              <Row
                label={cost.kind === 'reported' ? 'Reported cost' : 'Est. cost'}
                value={costText}
              />
              <Text
                as="p"
                variant="body-x-small"
                color="secondary"
                className={classes.hint}
              >
                {describeSessionCost(
                  cost,
                  installation,
                  isConvertedCurrency(currency),
                )}
              </Text>
            </>
          )}
          <Row label="Context used" value={contextValue} />
          {windowHint && (
            <Text
              as="p"
              variant="body-x-small"
              color="secondary"
              className={classes.hint}
            >
              {windowHint}
            </Text>
          )}
          {context.kind === 'share' && (
            <div
              className={classes.bar}
              role="img"
              aria-label={`Context ${formatPercent(context.percent)} full`}
            >
              <div
                className={classes.barFill}
                style={{ width: `${context.percent}%` }}
              />
            </div>
          )}
          <Row
            label="Tokens in / out"
            value={`${formatTokens(tokens.prompt)} / ${formatTokens(
              tokens.completion,
            )}`}
          />
          <Row label="Turns" value={formatCount(taskCount)} />
        </div>
      </Popover>
    </DialogTrigger>
  );
}
