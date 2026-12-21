import { Text } from '@backstage/ui';
import { makeStyles, Theme, useTheme } from '@material-ui/core';
import { categoricalColors } from '../../utils/chartPalette';

const BAR_HEIGHT = 8;

const useStyles = makeStyles((theme: Theme) => ({
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: 'var(--bui-space-1)',
    minWidth: 0,
  },
  label: {
    // Tabular figures, so two meters' numbers line up.
    fontVariantNumeric: 'tabular-nums',
  },
  track: {
    position: 'relative',
    width: '100%',
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    // The whole scale, in the track colour of the Usage pages' bars
    // (`DataBar`): bui's neutral backgrounds are the card's own colour
    // inside a card, which hid where the scale ends.
    backgroundColor:
      theme.palette.type === 'dark'
        ? 'rgba(255, 255, 255, 0.08)'
        : 'rgba(0, 0, 0, 0.06)',
  },
  fill: {
    position: 'absolute',
    insetBlock: 0,
    left: 0,
    borderRadius: BAR_HEIGHT / 2,
  },
  // The request, a tick across the track where the bar runs past it or the
  // limit is further on.
  request: {
    position: 'absolute',
    top: -2,
    bottom: -2,
    width: 2,
    marginLeft: -1,
    backgroundColor: 'var(--bui-fg-primary)',
  },
}));

export type UsageMeterProps = {
  /** What is measured, the meter's accessible name: "CPU", "Memory". */
  label: string;
  /** What is used. */
  used: number;
  /** What is requested; none set where undefined or 0. */
  requested?: number;
  /** The limit, where one is set. */
  limit?: number;
  /** A value as the meter writes it: "120m", "1.2 GiB". */
  format: (value: number) => string;
};

/** The text beside the bar: "120m of 500m requested (24%) · limit 1". */
export function usageMeterText({
  used,
  requested,
  limit,
  format,
}: Omit<UsageMeterProps, 'label'>): string {
  const usage = requested
    ? `${format(used)} of ${format(requested)} requested (${Math.round(
        (used / requested) * 100,
      )}%)`
    : `${format(used)}, no request set`;
  return limit ? `${usage} · limit ${format(limit)}` : usage;
}

/**
 * What is used of a resource against what is requested and the limit: the
 * numbers, and under them a bar to the scale of the limit (else the request,
 * or the usage where it is more), with a tick at the request. The bar turns
 * to the warning colour past the request and to the danger colour at the
 * limit. Without a request or a limit there is nothing to measure against,
 * and only the numbers show. A `meter` with its values, for assistive
 * technology.
 */
export function UsageMeter({
  label,
  used,
  requested,
  limit,
  format,
}: UsageMeterProps) {
  const classes = useStyles();
  const text = usageMeterText({ used, requested, limit, format });
  const scale = Math.max(limit ?? 0, requested ?? 0, used);
  const hasBar = Boolean(requested || limit) && scale > 0;

  const theme = useTheme();
  // Within the request, the first colour of the Usage pages' bars.
  let color = categoricalColors(theme)[0];
  if (limit && used >= limit) {
    color = 'var(--bui-fg-negative)';
  } else if (requested && used > requested) {
    color = 'var(--bui-fg-warning)';
  }

  return (
    <div
      className={classes.root}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={hasBar ? scale : used}
      aria-valuenow={used}
      aria-valuetext={text}
    >
      <Text
        variant="body-medium"
        color="primary"
        className={classes.label}
        aria-hidden
      >
        {text}
      </Text>
      {hasBar && (
        <div className={classes.track} aria-hidden>
          <div
            className={classes.fill}
            style={{
              width: `${Math.min(used / scale, 1) * 100}%`,
              backgroundColor: color,
            }}
          />
          {requested && requested < scale ? (
            <div
              className={classes.request}
              style={{ left: `${(requested / scale) * 100}%` }}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
