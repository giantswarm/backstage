import { FocusEvent, ReactNode, UIEvent } from 'react';
import { Button } from '@backstage/ui';
import { makeStyles } from '@material-ui/core/styles';
import ChevronRightIcon from '@material-ui/icons/ChevronRight';
import type { CollapsibleState } from '../../hooks';

const useStyles = makeStyles({
  // `hidden`, which only a script, focus or find in page can scroll: any of
  // them scrolling the cut is how the viewport learns that something inside
  // it was asked for, and shows everything.
  viewport: {
    position: 'relative',
    overflow: 'hidden',
  },
  // Out of scroll anchoring, so the browser does not hold the page on a line
  // that moves inside the cut while it opens or closes; the hook places it.
  content: {
    overflowAnchor: 'none',
  },
  limit: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 0,
    visibility: 'hidden',
    pointerEvents: 'none',
    overflowAnchor: 'none',
  },
  // The same fade bui's own scroll areas use: from the surface the content
  // sits on to transparent, so it matches any card or page background. A
  // surface bui does not paint sets `--bui-bg-inherit` to its own fill.
  fade: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 80,
    background:
      'linear-gradient(to top, var(--bui-bg-inherit), rgb(from var(--bui-bg-inherit) r g b / 0))',
    pointerEvents: 'none',
  },
  // On a filled surface (a chat bubble in the primary colour): the fill's own
  // foreground for the label and the focus ring, and a wash of it on hover,
  // where the tertiary button's neutral hover and ring would vanish into the
  // fill. Unlayered, so it wins over bui's `components` layer.
  onSolid: {
    color: 'inherit',
    '&:hover': {
      backgroundColor: 'color-mix(in srgb, currentColor 12%, transparent)',
    },
    '&:active': {
      backgroundColor: 'color-mix(in srgb, currentColor 20%, transparent)',
    },
    '&[data-focus-visible]': {
      boxShadow: 'inset 0 0 0 2px currentColor',
    },
  },
  // A disclosure: the label in the text's own weight, a caret before it that
  // points right while closed and down while open.
  disclosure: {
    fontWeight: 'var(--bui-font-weight-regular)' as 'normal',
  },
  caret: {
    width: '1.25em',
    height: '1.25em',
    flexShrink: 0,
  },
  caretOpen: {
    transform: 'rotate(90deg)',
  },
});

export type CollapsibleViewportProps = {
  state: CollapsibleState;
  children: ReactNode;
};

/** The box the content is cut in, with a fade over the cut while it is. */
export function CollapsibleViewport({
  state,
  children,
}: CollapsibleViewportProps) {
  const classes = useStyles();
  const {
    collapsed,
    collapsedHeight,
    collapsedPixels,
    reveal,
    viewportId,
    viewportRef,
    limitRef,
    contentRef,
  } = state;

  // Focus past the cut, from the keyboard or a `#heading` link, would land on
  // something hidden under the fade; show everything instead.
  const revealFocused = (event: FocusEvent<HTMLDivElement>) => {
    if (!collapsed) {
      return;
    }
    const viewport = event.currentTarget;
    const offset =
      event.target.getBoundingClientRect().bottom -
      viewport.getBoundingClientRect().top;
    if (offset > collapsedPixels || viewport.scrollTop > 0) {
      reveal(viewport.scrollTop);
    }
  };

  // Find in page scrolls a match under the cut into the box; nothing else
  // scrolls a box a person cannot scroll.
  const revealScrolled = (event: UIEvent<HTMLDivElement>) => {
    if (collapsed && event.currentTarget.scrollTop > 0) {
      reveal(event.currentTarget.scrollTop);
    }
  };

  return (
    <div
      ref={viewportRef}
      id={viewportId}
      className={classes.viewport}
      style={collapsed ? { maxHeight: collapsedHeight } : undefined}
      onFocus={revealFocused}
      onScroll={revealScrolled}
    >
      <div
        ref={limitRef}
        aria-hidden
        className={classes.limit}
        style={{ height: collapsedHeight }}
        data-collapsible-limit=""
      />
      <div
        ref={contentRef}
        className={classes.content}
        data-collapsible-content=""
      >
        {children}
      </div>
      {collapsed && <div className={classes.fade} />}
    </div>
  );
}

/**
 * What the toggle needs of the region it shows: `useCollapsible`'s state, or
 * a plain shown/hidden pair for a region that is hidden whole, such as a
 * *Show details* section. Without `overflows` there is always something to
 * show.
 */
export type CollapsibleToggleState = Pick<
  CollapsibleState,
  'expanded' | 'toggle' | 'viewportId'
> & { overflows?: boolean };

export type CollapsibleToggleProps = {
  state: CollapsibleToggleState;
  labels: { expand: string; collapse: string };
  /**
   * The toggle sits on a filled surface, such as a chat bubble in the primary
   * colour, rather than on a page or card: it takes the surface's foreground.
   */
  onSolid?: boolean;
  /**
   * `disclosure`: a caret before the label, pointing right while the region
   * is hidden and down while it shows, and the label in regular weight — for
   * a section shown or hidden whole (*Show details*). `button`, the default,
   * is the plain *Show more* under a cut.
   */
  variant?: 'button' | 'disclosure';
};

/** Shows or cuts the content again; nothing when the content fits. */
export function CollapsibleToggle({
  state,
  labels,
  onSolid = false,
  variant = 'button',
}: CollapsibleToggleProps) {
  const classes = useStyles();
  if (state.overflows === false) {
    return null;
  }
  const disclosure = variant === 'disclosure';
  const classNames = [
    onSolid ? classes.onSolid : undefined,
    disclosure ? classes.disclosure : undefined,
  ].filter(Boolean);
  return (
    <Button
      variant="tertiary"
      size="small"
      className={classNames.length > 0 ? classNames.join(' ') : undefined}
      aria-expanded={state.expanded}
      aria-controls={state.viewportId}
      onPress={state.toggle}
      iconStart={
        disclosure ? (
          <ChevronRightIcon
            aria-hidden
            data-testid="collapsible-caret"
            className={`${classes.caret} ${
              state.expanded ? classes.caretOpen : ''
            }`}
          />
        ) : undefined
      }
    >
      {state.expanded ? labels.collapse : labels.expand}
    </Button>
  );
}
