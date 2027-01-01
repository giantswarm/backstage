import { makeStyles, useTheme, Theme } from '@material-ui/core';
import { Box, Text } from '@backstage/ui';
import {
  countNoun,
  InfoCard,
  formatDayTick,
  formatDayTooltip,
  StackedBarChart,
  isAwaitingData,
  formatMilliseconds,
} from '@giantswarm/backstage-plugin-ui-react';
import { Progress } from '@backstage/core-components';
import { useApi } from '@backstage/frontend-plugin-api';
import { useQuery } from '@tanstack/react-query';
import {
  musterApiRef,
  type WorkflowStatsPerDay,
} from '@giantswarm/backstage-plugin-muster-react';
import { workflowRunKeys } from '../../lib/workflowRunKeys';
import { Stat } from '../shared';

/** Minimum number of days the runs-per-day chart always spans. */
const MIN_CHART_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Parse a `YYYY-MM-DD` date to a UTC-midnight epoch (timezone-stable). */
function parseDay(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Format a UTC-midnight epoch back to `YYYY-MM-DD`. */
function formatDay(epoch: number): string {
  return new Date(epoch).toISOString().slice(0, 10);
}

/** Today's UTC-midnight epoch, matching the backend's `YYYY-MM-DD` days. */
function todayEpoch(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/**
 * Expand the backend's sparse per-day series into a contiguous range that spans
 * at least `MIN_CHART_DAYS` days, filling absent days with zero-run entries so
 * the chart always reads as a full window even when only a single day has data.
 * Days that already carry data are preserved; the window always ends today so
 * the chart's right edge reads as "now" even when the most recent run was days
 * ago.
 */
function padPerDay(perDay: WorkflowStatsPerDay[]): WorkflowStatsPerDay[] {
  if (perDay.length === 0) {
    return perDay;
  }

  const byDate = new Map(perDay.map(day => [day.date, day]));
  // Drop any unparseable dates so a single malformed key can't turn `end`/`start`
  // into NaN and collapse the whole chart to an empty range.
  const epochs = perDay
    .map(day => parseDay(day.date))
    .filter(epoch => !Number.isNaN(epoch));
  if (epochs.length === 0) {
    return perDay;
  }
  // Anchor the right edge to today, but never truncate data that (somehow)
  // carries a later date.
  const end = Math.max(...epochs, todayEpoch());
  const earliest = Math.min(...epochs);
  // Reach back far enough to cover MIN_CHART_DAYS, or further if data already
  // spans a longer window.
  const start = Math.min(earliest, end - (MIN_CHART_DAYS - 1) * DAY_MS);

  const result: WorkflowStatsPerDay[] = [];
  for (let epoch = start; epoch <= end; epoch += DAY_MS) {
    const date = formatDay(epoch);
    result.push(byDate.get(date) ?? { date, completed: 0, failed: 0 });
  }
  return result;
}

const useStyles = makeStyles((theme: Theme) => ({
  statRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(2, 5),
  },
  breakdown: {
    marginTop: theme.spacing(2),
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.spacing(1, 2.5),
    color: theme.palette.text.secondary,
  },
  outcome: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.75),
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: '50%',
    flexShrink: 0,
  },
  outcomeValue: {
    fontVariantNumeric: 'tabular-nums',
    color: theme.palette.text.primary,
  },
  chartCard: {
    marginTop: theme.spacing(3),
    padding: theme.spacing(2),
    borderRadius: theme.shape.borderRadius * 2,
  },
  chartTitle: {
    marginBottom: theme.spacing(1.5),
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    // 11px: a short uppercase heading, which caps make read as large as 12px.
    fontSize: 11,
    fontWeight: 500,
    color: theme.palette.text.secondary,
  },
  note: {
    display: 'block',
    marginTop: theme.spacing(1.5),
    color: theme.palette.text.secondary,
  },
}));

export interface WorkflowStatsPanelProps {
  name: string;
  installation?: string;
  /**
   * muster's own per-status totals. When given, the completed/failed
   * breakdown counts every recorded run instead of the stats sample.
   */
  totals?: { completed: number; failed: number };
}

/**
 * Run statistics for a workflow, sourced from the muster-backend's derived
 * `/workflows/:name/stats` (computed over a bounded execution sample). Renders
 * the mockup's Statistics block: a Stat row, a completed/failed outcome
 * breakdown, and a recharts stacked bar of runs per day (via the shared
 * `StackedBarChart` from ui-react).
 *
 * ponytail: the breakdown is two-way (completed/failed) -- muster's execution
 * summaries do not carry the mockup's tolerated-step-failure dimension. Upgrade
 * path: a richer summary from the backend to add that third dimension.
 */
export function WorkflowStatsPanel({
  name,
  installation,
  totals,
}: WorkflowStatsPanelProps) {
  const classes = useStyles();
  const theme = useTheme();
  const musterApi = useApi(musterApiRef);

  const { data, error, isPending, fetchStatus } = useQuery({
    queryKey: workflowRunKeys.stats(installation, name),
    queryFn: () => musterApi.getWorkflowStats(name, installation),
    enabled: name !== '',
  });
  const isLoading = isAwaitingData({ isPending, fetchStatus });

  if (isLoading) {
    return <Progress />;
  }
  if (error) {
    return (
      <Text as="p" variant="body-small" color="secondary">
        Statistics unavailable: {(error as Error).message}
      </Text>
    );
  }
  if (!data || data.runs === 0) {
    return (
      <Text as="p" variant="body-small" color="secondary">
        No runs of this workflow recorded yet.
      </Text>
    );
  }

  const successRatePct =
    data.success_rate !== null ? Math.round(data.success_rate * 100) : null;
  const successRate = successRatePct !== null ? `${successRatePct}%` : '—';
  let successTone: 'ok' | 'warning' | undefined;
  if (successRatePct !== null) {
    successTone = successRatePct >= 95 ? 'ok' : 'warning';
  }
  const avg = formatMilliseconds(data.avg_duration_ms);
  const max = formatMilliseconds(data.max_duration_ms);

  const perDay = padPerDay(data.per_day);
  // muster 6 gives no total: past the sample, all that is known is "more".
  const isSample = data.runs === null || data.sampled < data.runs;
  const runs =
    data.runs === null
      ? `${data.sampled.toLocaleString()}+`
      : data.runs.toLocaleString();
  const sampleScope = isSample
    ? `, over the most recent ${data.sampled.toLocaleString()} runs`
    : '';

  const completed = totals?.completed ?? data.completed;
  const failed = totals?.failed ?? data.failed;
  const completedColor = theme.palette.success.main;
  const failedColor = theme.palette.error.main;

  return (
    <Box>
      <Box className={classes.statRow}>
        <Stat
          label="Runs"
          value={runs}
          hint={
            data.runs === null
              ? 'Muster has more runs on record than it lists at once.'
              : 'Counts every recorded run, including those in progress.'
          }
        />
        <Stat
          label="Success rate"
          value={successRate}
          tone={successTone}
          hint={`Shows the completed share of finished runs${sampleScope}. Amber below 95%.`}
        />
        <Stat
          label="Avg duration"
          value={avg}
          hint={`Shows the mean of finished runs, failed ones included${sampleScope}.`}
        />
        <Stat
          label="Max duration"
          value={max}
          hint={`Shows the longest finished run, failed ones included${sampleScope}.`}
        />
      </Box>

      <Box className={classes.breakdown}>
        <span className={classes.outcome}>
          <span
            className={classes.dot}
            style={{ backgroundColor: completedColor }}
          />
          <span className={classes.outcomeValue}>
            {completed.toLocaleString()}
          </span>
          completed
        </span>
        <span className={classes.outcome}>
          <span
            className={classes.dot}
            style={{ backgroundColor: failedColor }}
          />
          <span className={classes.outcomeValue}>
            {failed.toLocaleString()}
          </span>
          failed
        </span>
        {data.cancelled > 0 && (
          <span className={classes.outcome}>
            <span
              className={classes.dot}
              style={{ backgroundColor: theme.palette.text.disabled }}
            />
            <span className={classes.outcomeValue}>
              {data.cancelled.toLocaleString()}
            </span>
            cancelled
          </span>
        )}
        {data.dry_runs > 0 && (
          <span>including {countNoun(data.dry_runs, 'dry run')}</span>
        )}
      </Box>

      {perDay.length > 0 && (
        <InfoCard className={classes.chartCard}>
          <Text as="div" className={classes.chartTitle}>
            Runs per day (UTC)
          </Text>
          <StackedBarChart
            data={perDay}
            xAxisKey="date"
            series={[
              {
                dataKey: 'completed',
                name: 'completed',
                color: completedColor,
              },
              { dataKey: 'failed', name: 'failed', color: failedColor },
            ]}
            // UTC days, labelled like the Usage screen's charts.
            formatXAxisTick={formatDayTick}
            formatTooltipLabel={formatDayTooltip}
          />
        </InfoCard>
      )}

      {isSample && (
        <Text variant="body-x-small" className={classes.note}>
          Rates and durations computed over the most recent {data.sampled}
          {data.runs === null ? '' : ` of ${data.runs}`} runs.
        </Text>
      )}
    </Box>
  );
}
