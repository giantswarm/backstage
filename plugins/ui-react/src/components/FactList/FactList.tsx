import { createContext, Fragment, type ReactNode, useContext } from 'react';
import { Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import { PHONE_MEDIA } from '../../utils/breakpoints';
import { useShellScope } from '../ShellScope';

/**
 * Where a side-by-side list stacks each label above its value. Classic pages
 * keep their long-standing 520px; inside the agent-platform shell it is the
 * shell's phone breakpoint, where two columns of 343px leave a value ~160px.
 */
const CLASSIC_NARROW_MEDIA = '@media (max-width: 520px)';
const SHELL_NARROW_MEDIA = PHONE_MEDIA;

type StyleProps = {
  labelWidth: number;
  maxWidth: number | undefined;
};

/** The bui text variant a fact list's labels and values are set in. */
export type FactTextVariant = 'body-small' | 'body-medium';

const FactTextVariantContext = createContext<FactTextVariant | undefined>(
  undefined,
);

/**
 * The text variant of the fact list this renders in, for a custom value that
 * sets its own text (`Mono`, a `Text` or a `Link`) to match its label rather
 * than stepping down to a smaller size. Outside any fact list it is
 * `fallback`.
 */
export function useFactTextVariant(
  fallback: FactTextVariant = 'body-small',
): FactTextVariant {
  return useContext(FactTextVariantContext) ?? fallback;
}

/** The font size of each variant, for the plain text a custom value holds. */
const FONT_SIZE: Record<FactTextVariant, string> = {
  'body-small': 'var(--bui-font-size-2)',
  'body-medium': 'var(--bui-font-size-3)',
};

const listRule = (narrowMedia: string) => ({
  display: 'grid',
  // The label column is capped rather than proportional: a percentage track
  // pushes values far from their labels once the container is wide, which is
  // what makes a label/value list stop reading as pairs.
  gridTemplateColumns: ({ labelWidth }: StyleProps) =>
    `minmax(120px, ${labelWidth}px) minmax(0, 1fr)`,
  maxWidth: ({ maxWidth }: StyleProps) => maxWidth ?? 'none',
  // No column gap: the gutter is padding on the label cell instead, so each
  // row's rule runs unbroken across both columns. No row gap either — rows
  // are separated by the cells' own bottom rules.
  //
  // Cells must STRETCH to the row height (the grid default) so both bottom
  // rules land on the row's bottom edge. `align-items: baseline` sizes each
  // cell to its own content, which steps the rule wherever a value runs to
  // more lines than its label. Content top-aligns instead, which puts a
  // label level with the first line of its value anyway.
  // <dl> carries a default block margin.
  margin: 0,
  // Rules separate items, so the final row closes against whatever contains
  // the list rather than leaving a dangling hairline.
  '& > dt:last-of-type, & > dd:last-of-type': {
    borderBottom: 'none',
  },
  // A function value, as the columns above are: JSS puts function values in
  // a sheet of their own after the static one, where a static `1fr` here
  // would lose to them and the list would never stack.
  [narrowMedia]: {
    gridTemplateColumns: () => '1fr',
  },
});

// Stacked, a label and its value are one row, so only the value closes it.
const narrowStackedRule = (narrowMedia: string) => ({
  [narrowMedia]: {
    borderBottom: 'none',
    paddingBottom: 0,
  },
});

const useStyles = makeStyles({
  list: listRule(CLASSIC_NARROW_MEDIA),
  shellList: listRule(SHELL_NARROW_MEDIA),
  cell: {
    margin: 0,
    minWidth: 0,
    paddingTop: 'var(--bui-space-2)',
    paddingBottom: 'var(--bui-space-2)',
    borderBottom: '1px solid var(--bui-border-1)',
  },
  label: {
    paddingRight: 'var(--bui-space-6)',
  },
  value: {
    overflowWrap: 'anywhere',
  },
  // Values shown as sent: line breaks and repeated spaces kept.
  preserved: {
    whiteSpace: 'pre-wrap',
  },
  // Plain text in a custom value (a fragment of text and `Mono`) follows the
  // list's size instead of the page's.
  smallValue: { fontSize: FONT_SIZE['body-small'] },
  mediumValue: { fontSize: FONT_SIZE['body-medium'] },
  narrowStacked: narrowStackedRule(CLASSIC_NARROW_MEDIA),
  shellNarrowStacked: narrowStackedRule(SHELL_NARROW_MEDIA),
  stackedList: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    maxWidth: ({ maxWidth }: StyleProps) => maxWidth ?? 'none',
    margin: 0,
    '& > dd:last-of-type': {
      borderBottom: 'none',
    },
  },
  stackedLabel: {
    margin: 0,
    paddingTop: 'var(--bui-space-3)',
  },
  stackedValue: {
    margin: 0,
    minWidth: 0,
    paddingTop: 'var(--bui-space-1)',
    paddingBottom: 'var(--bui-space-3)',
    borderBottom: '1px solid var(--bui-border-1)',
    overflowWrap: 'anywhere',
  },
});

export interface Fact {
  label: string;
  /**
   * A string or a number is wrapped in text of the list's size; anything else
   * renders as given, and reads that size from `useFactTextVariant`.
   */
  value: ReactNode;
}

export interface FactListProps {
  facts: Fact[];
  /** Upper bound of the label column, in px. Defaults to 180. */
  labelWidth?: number;
  /**
   * Upper bound of the whole list, in px, to hold a readable measure in a wide
   * container. Pass `null` to fill the container. Defaults to 720.
   */
  maxWidth?: number | null;
  /**
   * Each label above its value, a muted caption over the value, for a narrow
   * column such as a detail page's facts column. `labelWidth` does not apply.
   * Defaults to false: label and value side by side.
   */
  stacked?: boolean;
  /**
   * The text size of the labels and values beside them. Inside the
   * agent-platform shell it defaults to the shell's body size, `medium`
   * (14px), so a list reads at the size of the text around it; classic pages
   * keep their long-standing `small` (12px). A stacked list keeps `small`: its
   * labels are captions over the value, in a narrow column.
   */
  size?: 'small' | 'medium';
  /**
   * Keep each value's line breaks and repeated spaces as they are
   * (`white-space: pre-wrap`), for values that must read exactly as sent,
   * such as what a person approves. Defaults to false: whitespace collapses.
   */
  preserveWhitespace?: boolean;
}

/**
 * Numbers are wrapped as well as strings: a caller pushing a count would
 * otherwise get the surrounding typography for that one row, a size and family
 * apart from its neighbours.
 */
function FactValue({ value }: { value: ReactNode }) {
  const variant = useFactTextVariant();
  return typeof value === 'string' || typeof value === 'number' ? (
    <Text variant={variant}>{value}</Text>
  ) : (
    <>{value}</>
  );
}

/**
 * A compact list of label/value pairs laid out as horizontal rows, separated
 * by hairline rules.
 *
 * Rendered as a definition list, so the pairing is conveyed to assistive
 * technology rather than only visually. Use `ContentRow` instead where a label
 * stacked *above* its value suits the surrounding layout better.
 */
export const FactList = ({
  facts,
  labelWidth = 180,
  maxWidth = 720,
  stacked = false,
  size,
  preserveWhitespace = false,
}: FactListProps) => {
  const classes = useStyles({
    labelWidth,
    maxWidth: maxWidth ?? undefined,
  });
  const inShell = useShellScope();
  const preserved = preserveWhitespace ? ` ${classes.preserved}` : '';

  if (stacked) {
    return (
      <FactTextVariantContext.Provider value="body-small">
        <dl className={classes.stackedList}>
          {facts.map(fact => (
            <Fragment key={fact.label}>
              <dt className={classes.stackedLabel}>
                <Text variant="body-small" color="secondary">
                  {fact.label}
                </Text>
              </dt>
              <dd
                className={`${classes.stackedValue} ${classes.smallValue}${preserved}`}
              >
                <FactValue value={fact.value} />
              </dd>
            </Fragment>
          ))}
        </dl>
      </FactTextVariantContext.Provider>
    );
  }

  const variant: FactTextVariant =
    (size ?? (inShell ? 'medium' : 'small')) === 'medium'
      ? 'body-medium'
      : 'body-small';

  return (
    <FactTextVariantContext.Provider value={variant}>
      <dl className={inShell ? classes.shellList : classes.list}>
        {facts.map(fact => (
          <Fragment key={fact.label}>
            <dt
              className={`${classes.cell} ${classes.label} ${
                inShell ? classes.shellNarrowStacked : classes.narrowStacked
              }`}
            >
              <Text variant={variant} weight="bold">
                {fact.label}
              </Text>
            </dt>
            <dd
              className={`${classes.cell} ${classes.value} ${
                variant === 'body-medium'
                  ? classes.mediumValue
                  : classes.smallValue
              }${preserved}`}
            >
              <FactValue value={fact.value} />
            </dd>
          </Fragment>
        ))}
      </dl>
    </FactTextVariantContext.Provider>
  );
};
