import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { makeStyles } from '@material-ui/core/styles';
import { TOUCH_MEDIA } from '@giantswarm/backstage-plugin-ui-react';
import { useSidePanelWidth } from './useSidePanelWidth';

/** How far one arrow key press moves the edge; with Shift, four times as far. */
export const SIDE_PANEL_RESIZE_STEP = 16;

/** The grab area's width for a pointer, centred on the panel's border. */
const HIT_WIDTH = 8;
/** Under touch, wider for a finger, reaching into the page beside it. */
const TOUCH_HIT_WIDTH = 12;

// As the rail's edge (`RailResizeHandle` in the app): invisible at rest, so
// the panel's border is the only line there; a marker over the border while
// hovered, held or focused.
const useStyles = makeStyles({
  handle: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: -HIT_WIDTH / 2,
    zIndex: 1,
    width: HIT_WIDTH,
    cursor: 'col-resize',
    touchAction: 'none',
    outline: 'none',
    '&::after': {
      content: '""',
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: '50%',
      width: 2,
      marginLeft: -1,
      background: 'var(--agent-shell-rail-item-active-bar, var(--bui-ring))',
      opacity: 0,
      transition: 'opacity 100ms ease-out',
    },
    // The delay keeps a pointer passing over the edge from flashing it.
    '&:hover::after': {
      opacity: 1,
      transitionDelay: '200ms',
    },
    '&:focus-visible::after': {
      opacity: 1,
    },
    [TOUCH_MEDIA]: {
      width: TOUCH_HIT_WIDTH,
      left: -TOUCH_HIT_WIDTH + 1,
      '&::after': {
        left: 'auto',
        right: 0,
        marginLeft: 0,
      },
    },
  },
  dragging: {
    '&::after, &:hover::after': {
      opacity: 1,
      transitionDelay: '0ms',
    },
  },
});

/**
 * The docked side panel's left edge as a window splitter (WAI-ARIA's
 * separator pattern): drag it, or focus it and press the arrow keys (Left
 * widens), Home (narrowest) or End (widest). A double click returns the
 * default width. A drag previews the width at most once a frame, so the page
 * beside it follows live, and remembers it on release.
 */
export function PanelResizeHandle({
  controls,
  width,
  maxWidth,
  label = 'Resize panel',
}: {
  /** The panel's id. */
  controls: string;
  /** The panel's width as shown, where the page clamps the shared one. */
  width?: number;
  /** The widest the page lets it go, where that is less than the window's. */
  maxWidth?: number;
  label?: string;
}) {
  const classes = useStyles();
  const shared = useSidePanelWidth();
  const { minWidth, previewWidth, setWidth, resetWidth } = shared;
  const shown = width ?? shared.width;
  const max = maxWidth ?? shared.maxWidth;
  const clampToPage = (next: number) => Math.min(next, max);
  const drag = useRef<{
    startX: number;
    startWidth: number;
    /** The width the latest move asks for; none until the pointer moves. */
    next?: number;
    frame?: number;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  // A panel closed, undocked or unmounted mid-drag must not leave its preview
  // behind.
  useEffect(
    () => () => {
      if (drag.current?.frame !== undefined) {
        cancelAnimationFrame(drag.current.frame);
      }
      if (drag.current) {
        previewWidth(undefined);
      }
    },
    [previewWidth],
  );

  // Text under the pointer must not get selected while the edge moves.
  useEffect(() => {
    if (!dragging) {
      return undefined;
    }
    const userSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    return () => {
      document.body.style.userSelect = userSelect;
    };
  }, [dragging]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { startX: event.clientX, startWidth: shown };
    setDragging(true);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current) {
      return;
    }
    // The edge is on the panel's left: moving it left widens the panel.
    current.next = current.startWidth - (event.clientX - current.startX);
    if (current.frame === undefined) {
      current.frame = requestAnimationFrame(() => {
        current.frame = undefined;
        previewWidth(
          current.next === undefined ? undefined : clampToPage(current.next),
        );
      });
    }
  };
  // Up, cancel and lost capture all end it; the first one to arrive sets the
  // width, the rest find no drag.
  const endDrag = () => {
    const current = drag.current;
    if (!current) {
      return;
    }
    drag.current = null;
    if (current.frame !== undefined) {
      cancelAnimationFrame(current.frame);
    }
    setDragging(false);
    if (current.next === undefined) {
      previewWidth(undefined);
    } else {
<<<<<<< HEAD
      setWidth(clampToPage(current.next), current.startWidth);
=======
      setWidth(clampToPage(current.next));
>>>>>>> origin/main
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey
      ? SIDE_PANEL_RESIZE_STEP * 4
      : SIDE_PANEL_RESIZE_STEP;
    const next: Record<string, number> = {
      ArrowLeft: clampToPage(shown + step),
      ArrowRight: shown - step,
      Home: minWidth,
      End: max,
    };
    if (event.key in next) {
      event.preventDefault();
<<<<<<< HEAD
      setWidth(next[event.key], shown);
=======
      setWidth(next[event.key]);
>>>>>>> origin/main
    }
  };

  // A focusable separator is a widget in WAI-ARIA (the window splitter),
  // which jsx-a11y's role tables do not know.
  /* eslint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-controls={controls}
      aria-valuenow={shown}
      aria-valuemin={minWidth}
      aria-valuemax={max}
      tabIndex={0}
      className={`${classes.handle} ${dragging ? classes.dragging : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onKeyDown={onKeyDown}
      onDoubleClick={resetWidth}
    />
  );
  /* eslint-enable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */
}
