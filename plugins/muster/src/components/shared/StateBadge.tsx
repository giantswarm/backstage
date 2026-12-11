import { useTheme, makeStyles, Theme } from '@material-ui/core';
import { type Tone, toneColors } from '@giantswarm/backstage-plugin-ui-react';

const useStyles = makeStyles((theme: Theme) => ({
  badge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.75),
    height: 20,
    paddingLeft: theme.spacing(0.75),
    paddingRight: theme.spacing(0.75),
    borderRadius: theme.shape.borderRadius,
    border: `1px solid ${theme.palette.divider}`,
    fontSize: 'var(--bui-font-size-2)',
    lineHeight: 1,
    whiteSpace: 'nowrap',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: '50%',
    flexShrink: 0,
  },
}));

export interface StateBadgeProps {
  tone: Tone;
  label: string;
  /**
   * The sentence behind the label, shown as a native `title` (as the shell's
   * other hover hints are) -- for a server state
   * the muster `Ready` condition's message, which says what `Awaiting Session`
   * or a `Failed` token exchange means without leaving the row.
   */
  title?: string;
}

/**
 * Colored dot + label in an outlined pill -- the mockups' state indicator
 * (emerald = ok, amber = warning, red = error, violet = info, grey = neutral).
 * Deliberately not a bare MUI `Chip`: the dot + outline is the mockup look.
 */
export function StateBadge({ tone, label, title }: StateBadgeProps) {
  const classes = useStyles();
  const theme = useTheme();
  const colors = toneColors(theme, tone);
  return (
    <span
      className={classes.badge}
      style={{ color: colors.text }}
      title={title || undefined}
    >
      <span className={classes.dot} style={{ backgroundColor: colors.main }} />
      {label}
    </span>
  );
}
