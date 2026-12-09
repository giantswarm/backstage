import { makeStyles, Theme } from '@material-ui/core';
import {
  Stat,
  type Tone,
  formatCount,
  formatSeconds,
} from '@giantswarm/backstage-plugin-ui-react';
import { lastDaysNoun } from '@giantswarm/backstage-plugin-gs-react';
import type { LlmReliability } from '../../../lib/llmUsage';
import {
  formatPercent,
  formatTokensPerSecond,
} from '../../../lib/formatNumbers';

const useStyles = makeStyles((theme: Theme) => ({
  strip: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(2, 5),
  },
}));

/**
 * How well the gateway's model calls are going: latency, speed, errors, rate
 * limits.
 *
 * Latency is the whole model call, first byte of the request to last byte of
 * the response, so a long answer reads as a slow one. Tokens per second is
 * what separates the two: the median streamed call's generation speed. It
 * covers only the calls that streamed, which is why it sits beside the
 * quantiles rather than replacing them.
 *
 * Both an error rate and a 429 count, because they call for different actions:
 * a general error rate points at the provider or the gateway, while 429s are a
 * quota to raise or a concurrency to lower.
 *
 * `windowDays` is the window the figures were queried over (the selected time
 * range), which every hint names.
 *
 * `narrowedTo` is the organization the view is narrowed to, in a sentence
 * (`the acme organization`), when it is. The durations and the speed follow
 * the scope; the error rate and the 429 count cannot, because the request
 * metric carries no organization, so they say they are every organization's.
 */
export function ReliabilityStrip({
  reliability,
  windowDays,
  windowLabel,
  narrowedTo,
}: {
  reliability: LlmReliability;
  windowDays: number;
  /** The window as a noun (`October 2026`); `the last N days` otherwise. */
  windowLabel?: string;
  narrowedTo?: string;
}) {
  const classes = useStyles();
  const over = windowLabel ?? lastDaysNoun(windowDays);

  const everyOrganization = narrowedTo
    ? ` Counted across every organization, not only ${narrowedTo}: the request metric carries no organization.`
    : '';
  const listenerWide = narrowedTo ? 'all organizations' : undefined;

  // A tone only once there is enough traffic for a rate to mean anything: one
  // failure out of three calls is 33% and not yet a signal.
  function errorTone(): Tone | undefined {
    const { errorRatePct, totalRequests } = reliability;
    if (totalRequests < 20 || errorRatePct === undefined) {
      return undefined;
    }
    if (errorRatePct >= 5) {
      return 'error';
    }
    return errorRatePct > 0 ? 'warning' : 'ok';
  }

  const duration = (quantile: string) =>
    `Shows the ${quantile} model call duration over ${over}, from first request byte to last response byte, so a long answer reads as slow.`;

  return (
    <div className={classes.strip}>
      <Stat
        label="Call duration p50"
        value={formatSeconds(reliability.p50Seconds)}
        hint={duration('median')}
      />
      <Stat
        label="Call duration p95"
        value={formatSeconds(reliability.p95Seconds)}
        hint={duration('95th-percentile')}
      />
      <Stat
        label="Tokens per second"
        value={formatTokensPerSecond(reliability.outputTokensPerSecond)}
        hint={`Shows the median output speed of streamed calls over ${over}, from the gateway's coarse seconds-per-token buckets, so it is a rough rate. Unstreamed calls and idle time are not counted.`}
      />
      <Stat
        label="Error rate"
        value={formatPercent(reliability.errorRatePct)}
        tone={errorTone()}
        sub={listenerWide}
        hint={`Shows the share of LLM requests answered with anything but 2xx or 3xx over ${over}.${everyOrganization}`}
      />
      <Stat
        label="Rate limited"
        value={formatCount(reliability.rateLimited)}
        tone={reliability.rateLimited > 0 ? 'warning' : undefined}
        sub={listenerWide}
        hint={`Counts requests answered 429 over ${over} by the provider or the gateway's rate limit, a sign to raise the quota or lower the concurrency. They also count in the error rate.${everyOrganization}`}
      />
    </div>
  );
}
