import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Button, ButtonIcon, Text } from '@backstage/ui';
import { makeStyles, Portal } from '@material-ui/core';
import CloseIcon from '@material-ui/icons/Close';

import { AgentAvatar } from '../AgentAvatar';
import { PanelResizeHandle } from './PanelResizeHandle';
import {
  SIDE_PANEL_DEFAULT_WIDTH,
  SIDE_PANEL_MIN_WIDTH,
  useSidePanelWidth,
} from './useSidePanelWidth';

/**
 * The docked panel's default width. People change it by dragging the panel's
 * edge: a page that keeps room beside it reads the width from
 * `useSidePanelWidth`.
 */
export const SESSION_SIDE_PANEL_WIDTH = SIDE_PANEL_DEFAULT_WIDTH;

const DOCKED_Z_INDEX = 990;

/** On `<body>` while a modal side panel is open. */
const MODAL_OPEN_ATTRIBUTE = 'data-session-side-panel-modal';

const useStyles = makeStyles(theme => ({
  // While the panel covers the screen as a modal, the rest of the page is
  // inert, so a bui dialog that opens is the panel's own (the public-agent
  // notice): it shows over the panel, focus with it, instead of under it.
  '@global': {
    [`body[${MODAL_OPEN_ATTRIBUTE}] .bui-DialogOverlay`]: {
      zIndex: theme.zIndex.modal,
    },
  },
  // A side panel over the page's right edge, so the page stays in reach
  // beside the chat. The page keeps its content clear of it where it can.
  panel: {
    position: 'fixed',
    top: 0,
    right: 0,
    bottom: 0,
    width: SESSION_SIDE_PANEL_WIDTH,
    maxWidth: '100vw',
    // Docked, under bui's dialog overlay (1000), so a dialog opened from the
    // page or the panel shows over it; the repo has no z-index tokens.
    // React-aria's popovers position themselves far above both.
    zIndex: DOCKED_Z_INDEX,
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: `var(--bui-bg-surface-1, ${theme.palette.background.paper})`,
    borderLeft: `1px solid ${theme.palette.divider}`,
    boxShadow: theme.shadows[8],
    '&:focus': { outline: 'none' },
  },
  // Where the page cannot keep room beside the panel — a phone, or a frame
  // narrower than the panel and a usable page — it is the screen, as a modal:
  // a drawer over a 375px page helps nobody. Over the shell's bottom bar too.
  covering: {
    // Over the shell's bottom bar (the rail, at 1000) on a phone.
    zIndex: theme.zIndex.drawer,
    left: 0,
    width: 'auto',
    maxWidth: 'none',
    maxHeight: '100dvh',
    borderLeft: 'none',
    boxShadow: 'none',
    // A long draft must not take the screen: four lines, then it scrolls
    // (C13). The composers grow to 12 rows by themselves; this caps them here
    // only. `!important` beats the autosize's inline overflow.
    '& textarea': {
      maxHeight: '7.5em',
      overflowY: 'auto !important',
    },
  },
  hidden: {
    display: 'none',
  },
  header: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: theme.spacing(1.5),
    padding: theme.spacing(2),
    borderBottom: `1px solid ${theme.palette.divider}`,
  },
  // One line on a phone: every pixel of the header is taken from the chat.
  headerCompact: {
    alignItems: 'center',
    padding: theme.spacing(1, 1.5),
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
}));

function boundedWidth(width: number, maxWidth: number | undefined): number {
  return maxWidth === undefined
    ? width
    : Math.max(SIDE_PANEL_MIN_WIDTH, Math.min(width, maxWidth));
}

/**
 * Makes everything but `panel` unreachable while a modal panel is open: the
 * other children of `<body>` (the app, and whatever else sits there) get
 * `inert`, and the page stops scrolling behind it. Undone when the panel
 * closes or unmounts; elements that were inert already are left so.
 */
function useModalBackground(panel: HTMLElement | null, active: boolean) {
  useEffect(() => {
    if (!active || !panel) {
      return undefined;
    }
    const others = Array.from(document.body.children).filter(
      element => element !== panel && !element.hasAttribute('inert'),
    );
    others.forEach(element => element.setAttribute('inert', ''));
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.setAttribute(MODAL_OPEN_ATTRIBUTE, '');
    return () => {
      others.forEach(element => element.removeAttribute('inert'));
      document.body.style.overflow = overflow;
      document.body.removeAttribute(MODAL_OPEN_ATTRIBUTE);
    };
  }, [panel, active]);
}

export type SessionSidePanelProps = {
  /**
   * Whether the panel shows. A closed panel stays mounted, hidden: closing it
   * to look at the page — a phone has no room for both — keeps the draft
   * prompt or the conversation, which carry on when it is opened again.
   */
  isOpen: boolean;
  onClose: () => void;
  /**
   * Beside the page (a `complementary` region), or, where the page has no
   * room for it, a full-screen modal dialog with the background inert,
   * closed by Escape or the header's button.
   */
  docked: boolean;
  /** The panel's accessible name. */
  label: string;
  /** The agent the panel talks to, for the header's avatar and name. */
  agentName: string;
  agentAvatarUrl?: string;
  /** A line under the agent's name, while docked; a modal's header is one line. */
  description?: ReactNode;
  /** The accessible name of the docked panel's close button. */
  closeLabel: string;
  /** The modal's close button, which says where closing goes. */
  modalCloseLabel?: string;
  modalCloseIcon?: ReactElement;
  /**
   * The widest the page lets the docked panel go (a wizard keeping its
   * step's column), below the window's own bound. The shared width people
   * choose by dragging the edge is shown clamped to it, and kept.
   */
  maxWidth?: number;
  /** The panel's body below the header: a start form, or the conversation. */
  children: ReactNode;
};

/**
 * A side chat with an agent beside a page: the frame around a session in a
 * panel, without the session itself. Docked over the page's right edge where
 * the page keeps room for it; elsewhere a full-screen modal dialog. Either
 * way closing only hides it.
 */
export function SessionSidePanel({
  isOpen,
  onClose,
  docked,
  label,
  agentName,
  agentAvatarUrl,
  description,
  closeLabel,
  modalCloseLabel = 'Close',
  modalCloseIcon = <CloseIcon />,
  maxWidth,
  children,
}: SessionSidePanelProps) {
  const classes = useStyles();
  const isModal = !docked;

  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  useModalBackground(panel, isOpen && isModal);
  const panelId = useId();
  const shared = useSidePanelWidth();
  const width = boundedWidth(shared.width, maxWidth);
  const handleMax = boundedWidth(shared.maxWidth, maxWidth);

  // Focus goes into the panel when it opens, unless something in it took it
  // already (a composer's autofocus, on a first opening): the panel itself,
  // without pulling up a phone's keyboard over the conversation the person
  // came to read. Docked, the first opening leaves focus where it is (the
  // page stays usable beside it); a modal always takes it, since the page
  // behind is inert and Escape needs focus inside.
  const openedBefore = useRef(false);
  useEffect(() => {
    if (!isOpen || !panel) {
      return;
    }
    if (
      (openedBefore.current || isModal) &&
      !panel.contains(document.activeElement)
    ) {
      panel.focus();
    }
    openedBefore.current = true;
  }, [isOpen, panel, isModal]);

  // In the capture phase: react-aria fields stop the key events they handle
  // from bubbling, the composer's among them. A key from a popover the panel
  // opened (portalled out of it) is the popover's own to handle.
  const handleKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      isModal &&
      event.key === 'Escape' &&
      panel?.contains(event.target as Node)
    ) {
      event.stopPropagation();
      onClose();
    }
  };

  const className = [
    classes.panel,
    isModal ? classes.covering : '',
    isOpen ? '' : classes.hidden,
  ].join(' ');

  // In <body>, outside the page: a fixed panel is not caught by a transformed
  // ancestor, and the modal can make its siblings inert.
  return (
    <Portal>
      {/* The same element in both presentations, so switching between them (a
          window resized, a tablet rotated) keeps the conversation mounted. */}
      <div
        ref={setPanel}
        id={panelId}
        className={className}
        style={isModal ? undefined : { width }}
        role={isModal ? 'dialog' : 'complementary'}
        aria-modal={isModal ? true : undefined}
        aria-label={label}
        hidden={!isOpen}
        tabIndex={-1}
        onKeyDownCapture={handleKeyDownCapture}
      >
        {!isModal && isOpen && (
          <PanelResizeHandle
            controls={panelId}
            width={width}
            maxWidth={handleMax}
          />
        )}
        <div
          className={`${classes.header} ${isModal ? classes.headerCompact : ''}`}
        >
          <AgentAvatar
            size="small"
            purpose="decoration"
            name={agentName}
            src={agentAvatarUrl ?? ''}
          />
          <div className={classes.headerText}>
            <Text as="div" variant="body-medium" weight="bold" truncate>
              {agentName}
            </Text>
            {!isModal && description && (
              <Text as="div" variant="body-small" color="secondary">
                {description}
              </Text>
            )}
          </div>
          {isModal ? (
            <Button
              variant="secondary"
              size="small"
              iconStart={modalCloseIcon}
              onPress={onClose}
            >
              {modalCloseLabel}
            </Button>
          ) : (
            <ButtonIcon
              variant="tertiary"
              icon={<CloseIcon />}
              aria-label={closeLabel}
              onPress={onClose}
            />
          )}
        </div>
        {children}
      </div>
    </Portal>
  );
}
