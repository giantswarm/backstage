import { MouseEvent, ReactNode, useRef } from 'react';
import { Box } from '@backstage/ui';
import { makeStyles } from '@material-ui/core/styles';
import classNames from 'classnames';
import { useAutosizeTextarea } from '../../hooks/useAutosizeTextarea';

// The controls keep bui's field radius rather than a strictly concentric one
// (the frame's minus its padding): at 32px, 4px corners read as square.
// Text and the leading control share one left edge: the frame's padding plus
// `--bui-space-1` of inset each.
const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: 'var(--bui-space-2)',
    padding: 'var(--bui-space-2)',
    border: '1px solid var(--bui-border-1)',
    borderRadius: 'var(--bui-radius-4)',
    cursor: 'text',
    transition: 'border-color 0.2s ease-in-out',
    // Only the text field lights up the frame: a focused picker or button draws
    // its own ring, and a second one around the whole box would compete with it.
    '&:has(textarea[data-focused])': {
      borderColor: 'var(--bui-ring)',
    },

    // The frame is the field's visible box, so the textarea's own goes.
    '& .bui-TextArea': {
      boxSizing: 'border-box',
      padding: 'var(--bui-space-1)',
      borderRadius: 0,
      backgroundColor: 'transparent',
      boxShadow: 'none',
      resize: 'none',
      '&[data-focused]': {
        boxShadow: 'none',
      },
      // The frame dims the whole box; dimming the text again would take it
      // below readable contrast.
      '&[data-disabled]': {
        opacity: 1,
      },
    },

    // A picker in the controls row reads as part of the box rather than a field
    // of its own: it takes the fill it would have as a field only when hovered.
    '& .bui-SelectTrigger': {
      paddingInlineStart: 'var(--bui-space-1)',
      backgroundColor: 'transparent',
      // Bare text (the placeholder, or a picker without an icon) needs more
      // room from the edge than an avatar does.
      '&:has(> .bui-SelectValue:first-child)': {
        paddingInlineStart: 'var(--bui-space-2)',
      },
      '&[data-on-bg="neutral-1"]:hover': {
        backgroundColor: 'var(--bui-bg-neutral-2)',
      },
      '&[data-on-bg="neutral-2"]:hover': {
        backgroundColor: 'var(--bui-bg-neutral-3)',
      },
      '&[data-on-bg="neutral-3"]:hover': {
        backgroundColor: 'var(--bui-bg-neutral-4)',
      },
      '&[disabled]:hover': {
        backgroundColor: 'transparent',
      },
    },

    '& .bui-ButtonIcon': {
      borderRadius: 'var(--bui-radius-3)',
    },
  },
  disabled: {
    opacity: 0.7,
    cursor: 'not-allowed',
  },
  // Something droppable is over the box: a dashed accent edge, and the label
  // over the field, which says what letting go does.
  dropTarget: {
    position: 'relative',
    borderStyle: 'dashed',
    borderColor: 'var(--bui-ring)',
    '&&': {
      borderColor: 'var(--bui-ring)',
    },
  },
  dropLabel: {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 'var(--bui-space-2)',
    borderRadius: 'inherit',
    backgroundColor: 'var(--bui-bg-neutral-1)',
    opacity: 0.94,
    color: 'var(--bui-fg-primary)',
    fontWeight: 500,
    textAlign: 'center',
    pointerEvents: 'none',
  },
  controls: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 'var(--bui-space-2)',
  },
  leading: {
    display: 'flex',
    alignItems: 'center',
    minWidth: 0,
  },
  // Not a box of its own outside `inline`: the field is laid out as before.
  contents: {
    display: 'contents',
  },
  // `inline`: the field and the controls share one row, the controls at the
  // field's last line, so a one-line box is one line tall.
  inlineRow: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: 'var(--bui-space-1)',
    '& > :first-child': {
      flex: '1 1 auto',
      minWidth: 0,
    },
  },
  trailing: {
    display: 'flex',
    alignItems: 'center',
    gap: 'var(--bui-space-1)',
    flexShrink: 0,
    marginInlineStart: 'auto',
  },
});

export interface ComposerFrameProps {
  /** The text field — a bui `TextAreaField`, whose own chrome the frame removes. */
  input: ReactNode;
  /**
   * Above the text field, inside the box: what the message carries besides
   * its text, e.g. a `ComposerAttachmentList`.
   */
  attachments?: ReactNode;
  /**
   * Something the caller accepts is being dragged over the box: the edge turns
   * dashed and {@link dropLabel} covers the field. The caller owns the drag
   * events; this is how the box shows them.
   */
  isDropTarget?: boolean;
  /** What letting go does, shown while {@link isDropTarget}. */
  dropLabel?: string;
  /** Bottom-left of the box, e.g. a picker for where the message goes. */
  leading?: ReactNode;
  /** Bottom-right of the box: the submit button, or what replaces it. */
  trailing?: ReactNode;
  /**
   * The controls beside the text field instead of under it, in one row with
   * its last line: the compact box of a phone's docked composer. `leading`
   * is not drawn in this layout.
   */
  inline?: boolean;
  /** Lines the text field shows when empty. */
  minRows?: number;
  /** Lines the text field grows to before it scrolls. */
  maxRows?: number;
  isDisabled?: boolean;
  className?: string;
  'data-testid'?: string;
}

/**
 * The box of a chat-style composer: a text field that grows with its content,
 * with a row of controls inside the same border underneath it.
 *
 * Presentation only — the caller owns the value, the submit and the controls.
 */
export function ComposerFrame({
  input,
  attachments,
  isDropTarget = false,
  dropLabel,
  leading,
  trailing,
  inline = false,
  minRows = 2,
  maxRows = 12,
  isDisabled = false,
  className,
  'data-testid': testId,
}: ComposerFrameProps) {
  const classes = useStyles();
  const ref = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  useAutosizeTextarea(ref, { minRows, maxRows });

  // A press on the frame's own padding goes to the text field, as it would in
  // any chat box; presses on the controls are theirs.
  const focusInput = (event: MouseEvent) => {
    if (
      event.target !== event.currentTarget &&
      event.target !== controlsRef.current
    ) {
      return;
    }
    event.preventDefault();
    ref.current?.querySelector('textarea')?.focus();
  };

  return (
    // Pointer convenience only; keyboard users reach the field by Tab.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <Box
      ref={ref}
      bg="neutral"
      className={classNames(
        classes.root,
        isDisabled && classes.disabled,
        isDropTarget && classes.dropTarget,
        className,
      )}
      onMouseDown={focusInput}
      data-testid={testId}
      data-drop-target={isDropTarget || undefined}
      data-inline={inline || undefined}
    >
      {attachments}
      {/* One wrapper in both layouts, so the field keeps its element (and
          its focus) when the layout switches across the phone breakpoint. */}
      <div
        ref={inline ? controlsRef : undefined}
        className={inline ? classes.inlineRow : classes.contents}
      >
        {input}
        {inline && <div className={classes.trailing}>{trailing}</div>}
      </div>
      {!inline && (
        <div ref={controlsRef} className={classes.controls}>
          {leading && <div className={classes.leading}>{leading}</div>}
          <div className={classes.trailing}>{trailing}</div>
        </div>
      )}
      {isDropTarget && dropLabel && (
        // Shown, not announced: a drag is a pointer act, and what was dropped
        // is announced by whatever the caller does with it.
        <div className={classes.dropLabel} aria-hidden="true">
          {dropLabel}
        </div>
      )}
    </Box>
  );
}
