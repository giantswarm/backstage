import { ButtonIcon, VisuallyHidden } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import ArrowDownwardIcon from '@material-ui/icons/ArrowDownward';
import { DOCK_HEIGHT_VAR } from '../useDockedComposerLayout';
import { END_CHROME_ATTRIBUTE } from '../hooks/useJumpToBottom';

// The knobs. Everything a design iteration is likely to touch is here.

/** The button's accessible name: it shows an arrow only. */
export const JUMP_TO_BOTTOM_LABEL = 'Jump to bottom';

/** What a screen reader hears, politely, when the button appears. */
export const NEW_CONTENT_ANNOUNCEMENT =
  'New content below. Jump to bottom shows it.';

/** The round button's diameter (px): a full touch target. */
const SIZE = 44;

/** The new-content dot's diameter (px), on the button's top-right edge. */
const DOT_SIZE = 12;

/** How far above the composer's top edge the button floats. */
const GAP_ABOVE_COMPOSER = 'var(--bui-space-3)';

/** Where on the line it sits: `flex-end` keeps it out of the text's way. */
const ALIGN = 'flex-end';

/** How long it takes to fade in (ms); none under reduced motion. */
const FADE_IN_MS = 150;

/**
 * The conversation column's gap (its `Flex gap`), which the zero-height
 * anchor gives back. The page's column uses this, so the two cannot drift.
 */
export const COLUMN_GAP = '4';

/** What takes the focus in the dock when the button goes from under it. */
const DOCK_FOCUS_TARGETS = [
  // The composer's box.
  'textarea:not(:disabled)',
  // Else the first control: a question card's answers, a notice's button.
  'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
];

/**
 * Move the focus on into the dock: its box, its first control, or the dock
 * itself where it has neither — never the document's body, back at the top.
 */
function focusDock(dock: HTMLElement) {
  for (const selector of DOCK_FOCUS_TARGETS) {
    const target = dock.querySelector<HTMLElement>(selector);
    if (target) {
      target.focus({ preventScroll: true });
      return;
    }
  }
  if (!dock.hasAttribute('tabindex')) {
    dock.setAttribute('tabindex', '-1');
  }
  dock.focus({ preventScroll: true });
}

const useStyles = makeStyles({
  // A zero-height strip right above the docked composer, sticky like it: the
  // button floats over the conversation's bottom edge without taking room in
  // the flow, so showing it never moves the content or resizes the dock.
  anchor: {
    position: 'sticky',
    bottom: `calc(var(${DOCK_HEIGHT_VAR}, 0px) + var(--agent-shell-mobile-bar-height, 0px))`,
    zIndex: 2,
    height: 0,
    marginTop: `calc(-1 * var(--bui-space-${COLUMN_GAP}))`,
    display: 'flex',
    justifyContent: ALIGN,
    // Never the browser's scroll anchor: it moves with the view.
    overflowAnchor: 'none',
  },
  // One small round arrow in the primary colour of Send, at the column's
  // end edge: seen on the white page at a glance, out of the text's way.
  button: {
    position: 'absolute',
    bottom: GAP_ABOVE_COMPOSER,
    width: SIZE,
    height: SIZE,
    borderRadius: '50%',
    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.24)',
    '& svg': { width: 24, height: 24 },
    animation: `$fadeIn ${FADE_IN_MS}ms ease-out`,
    '@media (prefers-reduced-motion: reduce)': {
      animation: 'none',
    },
  },
  // Something new is below: a dot on the arrow, ringed in the page's
  // background so it reads against the button.
  dot: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: '50%',
    // The shell's accent blue: news, not a warning.
    background: 'var(--bui-accent-bg)',
    border: '2px solid var(--bui-bg-app)',
    pointerEvents: 'none',
  },
  // The dot's box: the button's own box, which the dot hangs off.
  holder: {
    position: 'absolute',
    bottom: GAP_ABOVE_COMPOSER,
    width: SIZE,
    height: SIZE,
    '& > button': { position: 'static' },
  },
  '@keyframes fadeIn': {
    from: { opacity: 0, transform: 'translateY(4px)' },
  },
});

/**
 * The session page's way down to the end of the conversation: one small round
 * arrow in the shell's primary colour, floating at the column's end edge just
 * above the docked composer, the way chat apps offer "back to the latest".
 *
 * It is there while something new arrived below the visible part (see
 * `useJumpToBottom`), with a dot that says so and a polite live region that
 * announces it, or while the reader scrolls steadily back down a long
 * conversation (`useHeadingDown`), plain and unannounced: the reader is
 * already on the way.
 *
 * Rendered as the column's child right before the dock, so it is the tab stop
 * before the composer. Pressed from the keyboard, the focus moves on into the
 * dock — the composer's box, or what the dock offers instead — as the button
 * goes away under it.
 */
export function JumpToBottom({
  isShown,
  quiet = false,
  onJump,
  dock,
}: {
  /** Something new arrived below: the arrow, with its dot. */
  isShown: boolean;
  /** The reader is heading back down (`useHeadingDown`): the plain arrow. */
  quiet?: boolean;
  onJump: () => void;
  /** The docked composer, which takes the focus after a key press. */
  dock: HTMLElement | null;
}) {
  const classes = useStyles();
  const chrome = { [END_CHROME_ATTRIBUTE]: '' };
  return (
    <div className={classes.anchor} data-testid="jump-to-bottom" {...chrome}>
      <VisuallyHidden aria-live="polite">
        {isShown ? NEW_CONTENT_ANNOUNCEMENT : ''}
      </VisuallyHidden>
      {(isShown || quiet) && (
        <div className={classes.holder}>
          <ButtonIcon
            aria-label={JUMP_TO_BOTTOM_LABEL}
            variant="primary"
            size="medium"
            className={classes.button}
            icon={<ArrowDownwardIcon />}
            onPress={event => {
              onJump();
              if (
                dock &&
                (event.pointerType === 'keyboard' ||
                  event.pointerType === 'virtual')
              ) {
                focusDock(dock);
              }
            }}
          />
          {isShown && (
            <span className={classes.dot} data-testid="jump-to-bottom-new" />
          )}
        </div>
      )}
    </div>
  );
}
