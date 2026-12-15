import {
  FocusEvent,
  KeyboardEvent,
  PointerEvent,
  ReactNode,
  RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { makeStyles, Theme } from '@material-ui/core';
import CheckBoxIcon from '@material-ui/icons/CheckBox';
import CheckBoxOutlineBlankIcon from '@material-ui/icons/CheckBoxOutlineBlank';
import CheckCircleIcon from '@material-ui/icons/CheckCircle';
import RadioButtonUncheckedIcon from '@material-ui/icons/RadioButtonUnchecked';
import { Link } from '@backstage/core-components';
import { Text, Tooltip, TooltipTrigger } from '@backstage/ui';
import { HintTooltip } from '@giantswarm/backstage-plugin-ui-react';
import { ToolAnnotations, ToolSummary } from '../../apis';
import { hasMarkers, ToolMarkers } from './ToolMarkers';

/**
 * Below this table width the description takes a line of its own instead of a
 * column.
 *
 * Measured against the widest row the table supports: a long name carrying
 * markers, a `meta` badge and a trailing control.
 * There the description gets `tableWidth - 417px`, so it keeps a readable
 * ~200px only above this. A plainer row would survive a narrower table, but a
 * threshold cannot see its own content: erring wide costs a stacked row that
 * had room to be a grid row, erring narrow costs the description entirely.
 */
const NARROW = '@container (max-width: 620px)';

const useStyles = makeStyles((theme: Theme) => ({
  // The table is one grid, so every row's columns line up without a header to
  // set their widths. Each row re-adopts the grid with `subgrid` rather than
  // `display: contents`, which would strip a row's own box — and with it the
  // hover background, the focus ring and the click target of a selectable row.
  list: {
    display: 'grid',
    gridTemplateColumns: 'var(--tool-table-columns)',
    // Rows respond to the width of the table, not of the viewport: a table in
    // a narrow column of a wide page is cramped on the widest screen.
    containerType: 'inline-size',
    border: `1px solid ${theme.palette.divider}`,
    borderRadius: theme.shape.borderRadius,
    overflow: 'hidden',
    background: theme.palette.background.paper,
  },
  row: {
    display: 'grid',
    gridTemplateColumns: 'subgrid',
    gridColumn: '1 / -1',
    // Centred, not baseline-aligned: an icon-only control in the trailing
    // column (a star, say) synthesises its baseline at
    // its bottom edge, so baseline alignment drags every text cell in the row
    // down with it. The description never wraps, so there is no second line
    // for a baseline to serve.
    alignItems: 'center',
    columnGap: theme.spacing(1.5),
    minWidth: 0,
    '&:not(:last-child)': {
      borderBottom: `1px solid ${theme.palette.divider}`,
    },
    // The focus ring belongs to the row, not to the button inside it: the
    // button is a bare grid item with no box of its own to outline.
    '&:focus-within': {
      outline: `2px solid ${theme.palette.primary.main}`,
      outlineOffset: -2,
    },
    // Columns need room to be columns. The name track is `max-content` with a
    // zero floor, so grid grows it before it gives anything to the flexible
    // description track -- and once name + markers exceed the table, the
    // description resolves to nothing at all, not even an ellipsis. Below the
    // threshold the row stops being a grid row and wraps instead, which is
    // what every list this replaces did.
    [NARROW]: {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      columnGap: theme.spacing(1.5),
    },
  },
  // A row with no control of its own pads itself. An interactive row does not:
  // its button carries the padding instead, so the ring around the text is part
  // of the click target rather than a dead border that merely lights up on
  // hover.
  rowStatic: {
    padding: theme.spacing(0.75, 1.5),
  },
  rowInteractive: {
    '&:hover': { background: theme.palette.action.hover },
  },
  rowSelected: {
    background: theme.palette.action.selected,
  },
  // Keyboard-highlighted result in a search list, distinct from `selected`:
  // what ↵ would open, not what is already open.
  rowActive: {
    outline: `2px solid ${theme.palette.primary.main}`,
    outlineOffset: -2,
  },
  // The button carries no styling of its own — the row it sits in draws the
  // background, the border and the focus ring.
  trigger: {
    display: 'grid',
    gridTemplateColumns: 'subgrid',
    alignItems: 'center',
    // The row centres its cells, which would size this button to its text and
    // leave dead strips above and below it. A row that selects a tool has to
    // be clickable over its whole height, so the button stretches and centres
    // its own contents instead.
    alignSelf: 'stretch',
    columnGap: theme.spacing(1.5),
    padding: theme.spacing(0.75, 1.5),
    appearance: 'none',
    background: 'none',
    border: 'none',
    margin: 0,
    font: 'inherit',
    color: 'inherit',
    textAlign: 'left',
    cursor: 'pointer',
    minWidth: 0,
    outline: 'none',
    [NARROW]: {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      flex: '1 1 auto',
    },
  },
  // Standard type, not monospace: a tool name is read as a name here, not
  // quoted as code. It shares the description's type scale so the two columns
  // sit on one baseline, and is told apart by colour — primary against the
  // description's secondary — rather than by face or size.
  name: {
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
  // Holds the markers and whatever `meta` a caller adds beside them (a
  // picker's preset badge, say). The gap only materialises between things that
  // are actually there, so a row with markers and no meta is unaffected.
  markerCell: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    minWidth: 0,
  },
  // Outside the button, so the row's padding does not reach it either.
  trailingCell: {
    display: 'inline-flex',
    alignItems: 'center',
    padding: theme.spacing(0.75, 1.5, 0.75, 0),
  },
  description: {
    minWidth: 0,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    // On its own line there is nothing to compete with, so it wraps in full
    // rather than being clipped.
    [NARROW]: {
      flex: '1 1 100%',
      whiteSpace: 'normal',
      overflow: 'visible',
    },
  },
  indicator: {
    flexShrink: 0,
  },
  indicatorSelected: {
    color: theme.palette.primary.main,
  },
  indicatorUnselected: {
    color: theme.palette.text.secondary,
    opacity: 0.5,
  },
  // A span, unlike bui's `VisuallyHidden` div, may sit in the row's button.
  visuallyHidden: {
    position: 'absolute',
    width: 1,
    height: 1,
    margin: -1,
    padding: 0,
    overflow: 'hidden',
    clip: 'rect(0 0 0 0)',
    whiteSpace: 'nowrap',
    border: 0,
  },
  // On elements inside the tooltip: bui's `Tooltip` drops a `className`.
  tooltipName: {
    display: 'block',
    fontWeight: 'bold',
    overflowWrap: 'anywhere',
  },
  tooltipDescription: {
    display: 'block',
  },
  empty: {
    padding: theme.spacing(2),
    color: theme.palette.text.secondary,
  },
}));

/**
 * How a row behaves. A union rather than a bag of optional props, so the
 * combinations that make no sense — a `selected` row with nothing to select
 * it, a checkbox with no toggle — cannot be written.
 */
export type ToolRowMode =
  /** Shown, not operable. */
  | { kind: 'static' }
  /** The name links somewhere; the row itself is not a control. */
  | { kind: 'link'; href: string }
  /** The whole row selects the tool (a browse list beside a detail panel). */
  | {
      kind: 'action';
      onSelect: () => void;
      /** Currently open. */
      selected?: boolean;
      /** Keyboard-highlighted: what ↵ would open. */
      active?: boolean;
    }
  /** The row is a checkbox or radio (the toolset pickers). */
  | {
      kind: 'select';
      role: 'checkbox' | 'radio';
      checked: boolean;
      onToggle: () => void;
    };

export interface ToolTableItem {
  /** React key, and the row's identity for the caller's selection state. */
  key: string;
  /** Column 1, in standard type. A node so a caller can decorate the name. */
  name: ReactNode;
  /** Column 2. The markers are derived from these; absent means no markers. */
  annotations?: ToolAnnotations;
  /** Column 3. One line, truncated — the full text is the row's tooltip. */
  description?: string;
  mode: ToolRowMode;
  /**
   * The exact name, when `name` shortens it (a connector's tool without its
   * `x_<server>_` prefix): a tooltip on the row's control — its button, its
   * link, or for a static row the name itself — on hover and on keyboard
   * focus, and the control's accessible description.
   */
  nameTooltip?: string;
  /** Announced name. Defaults to `name` when that is a plain string. */
  ariaLabel?: string;
  /** Extra badges beside the markers, e.g. a toolset picker's preset badge. */
  meta?: ReactNode;
  /**
   * A control at the row's trailing edge, outside the row's own hit area —
   * a favourite star, say. Kept out of the row button because a
   * button cannot nest inside a button.
   */
  trailing?: ReactNode;
}

export interface ToolTableProps {
  items: ToolTableItem[];
  /**
   * The container's semantics: `list` for static and link rows, `group` for
   * checkboxes, `radiogroup` for radios.
   */
  role?: 'list' | 'group' | 'radiogroup';
  ariaLabel: string;
  /** What to say when there is nothing to list. */
  emptyText?: string;
}

/** The `grid-template-columns` this set of items needs. */
function columnTemplate(items: ToolTableItem[]): string {
  const columns: string[] = [];
  if (items.some(item => item.mode.kind === 'select')) {
    columns.push('auto');
  }
  columns.push('minmax(0, max-content)');
  // Most tools carry no annotations. A column reserved for markers no row can
  // fill would leave a gap down the middle of the table, so it only exists
  // when something in this list actually has one.
  if (items.some(item => hasMarkers(item.annotations) || item.meta)) {
    columns.push('max-content');
  }
  columns.push('minmax(0, 1fr)');
  if (items.some(item => item.trailing)) {
    columns.push('auto');
  }
  return columns.join(' ');
}

function SelectIndicator({
  role,
  checked,
}: {
  role: 'checkbox' | 'radio';
  checked: boolean;
}) {
  const classes = useStyles();
  const Selected = role === 'radio' ? CheckCircleIcon : CheckBoxIcon;
  const Unselected =
    role === 'radio' ? RadioButtonUncheckedIcon : CheckBoxOutlineBlankIcon;
  const Icon = checked ? Selected : Unselected;
  return (
    <Icon
      fontSize="small"
      aria-hidden
      className={`${classes.indicator} ${
        checked ? classes.indicatorSelected : classes.indicatorUnselected
      }`}
    />
  );
}

/** How long a pointer rests on a row before its tooltip opens. */
const HOVER_DELAY_MS = 400;

/** Whether focus came by keyboard; true where the browser cannot tell. */
function focusVisible(element: Element): boolean {
  try {
    return element.matches(':focus-visible');
  } catch {
    return true;
  }
}

/** What {@link NameTooltip} puts on the element it is anchored on. */
type NameTooltipAnchor<T extends HTMLElement> = {
  ref: RefObject<T>;
  'aria-describedby': string;
  onPointerEnter: (event: PointerEvent<T>) => void;
  onPointerLeave: () => void;
  onFocus: (event: FocusEvent<T>) => void;
  onBlur: () => void;
  onKeyDown: (event: KeyboardEvent<T>) => void;
};

/**
 * A row's exact name in a bui tooltip, anchored on the row's own control —
 * its button or its link — rather than on a trigger of its own, which would
 * nest a control in a control. Opens on a mouse's hover after a moment and
 * at once on keyboard focus, never on a tap, where it would cover the next
 * row with nothing to close it; closes on leave, blur and Escape; the native `title` it stands in for shows
 * on neither focus nor touch. The name, and `description` after it, are the
 * control's accessible description.
 */
function NameTooltip<T extends HTMLElement>({
  name,
  description,
  children,
}: {
  name: string;
  description?: string;
  children: (anchor: NameTooltipAnchor<T>) => ReactNode;
}) {
  const classes = useStyles();
  const anchor = useRef<T>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const [open, setOpen] = useState(false);
  const descriptionId = useId();

  const cancel = () => clearTimeout(timer.current);
  const hide = () => {
    cancel();
    setOpen(false);
  };
  useEffect(() => cancel, []);

  return (
    <TooltipTrigger isOpen={open} onOpenChange={setOpen}>
      {children({
        ref: anchor,
        'aria-describedby': descriptionId,
        // A mouse only: a tap fires pointer and emulated mouse events too,
        // and the tooltip would open over the next row with no leave to
        // close it. Pointer events say which; mouse events do not.
        onPointerEnter: event => {
          if (event.pointerType !== 'mouse') {
            return;
          }
          cancel();
          timer.current = setTimeout(() => setOpen(true), HOVER_DELAY_MS);
        },
        onPointerLeave: hide,
        onFocus: event => {
          if (focusVisible(event.currentTarget)) {
            cancel();
            setOpen(true);
          }
        },
        onBlur: hide,
        onKeyDown: event => {
          if (event.key === 'Escape' && open) {
            event.stopPropagation();
            hide();
          }
        },
      })}
      <span id={descriptionId} className={classes.visuallyHidden}>
        {description ? `${name}. ${description}` : name}
      </span>
      <Tooltip triggerRef={anchor}>
        <span className={classes.tooltipName}>{name}</span>
        {description && (
          <span className={classes.tooltipDescription}>{description}</span>
        )}
      </Tooltip>
    </TooltipTrigger>
  );
}

function ToolTableRow({
  item,
  containerRole,
  showIndicator,
  showMarkers,
  showTrailing,
}: {
  item: ToolTableItem;
  containerRole: 'list' | 'group' | 'radiogroup';
  showIndicator: boolean;
  showMarkers: boolean;
  showTrailing: boolean;
}) {
  const classes = useStyles();
  const { mode } = item;
  const ariaLabel =
    item.ariaLabel ?? (typeof item.name === 'string' ? item.name : undefined);

  const selected = mode.kind === 'action' && mode.selected === true;
  const active = mode.kind === 'action' && mode.active === true;
  const interactive = mode.kind === 'action' || mode.kind === 'select';
  // A row whose name has a tooltip keeps its description's title to the
  // description, so hovering the name does not show both.
  const rowTitled = !interactive && !item.nameTooltip;

  let nameContent: ReactNode = item.name;
  if (mode.kind === 'link' && item.nameTooltip) {
    nameContent = (
      <NameTooltip<HTMLAnchorElement> name={item.nameTooltip}>
        {anchor => (
          <Link to={mode.href} {...anchor}>
            {item.name}
          </Link>
        )}
      </NameTooltip>
    );
  } else if (mode.kind === 'link') {
    nameContent = <Link to={mode.href}>{item.name}</Link>;
  } else if (mode.kind === 'static' && item.nameTooltip) {
    // Nothing in the row takes focus: the hint is the keyboard's way to it.
    nameContent = (
      <HintTooltip hint={item.nameTooltip}>{item.name}</HintTooltip>
    );
  }

  // The cells, in column order. Placeholders keep the columns aligned for a
  // row that has nothing to put in one.
  const cells = (
    <>
      {showIndicator &&
        (mode.kind === 'select' ? (
          <SelectIndicator role={mode.role} checked={mode.checked} />
        ) : (
          <span aria-hidden />
        ))}
      <Text as="span" variant="body-small" className={classes.name}>
        {nameContent}
      </Text>
      {showMarkers && (
        <span className={classes.markerCell}>
          <ToolMarkers annotations={item.annotations} />
          {item.meta}
        </span>
      )}
      <Text
        as="span"
        variant="body-small"
        color="secondary"
        className={classes.description}
        title={!interactive && item.nameTooltip ? item.description : undefined}
      >
        {item.description}
      </Text>
    </>
  );

  const buttonStyle = { gridColumn: showTrailing ? '1 / -2' : '1 / -1' };
  let control: ReactNode = cells;
  if (interactive && item.nameTooltip) {
    control = (
      // The description joins the name in the tooltip: the native `title` it
      // would otherwise be shows on neither focus nor touch.
      <NameTooltip<HTMLButtonElement>
        name={item.nameTooltip}
        description={item.description}
      >
        {anchor => (
          <button
            type="button"
            className={classes.trigger}
            style={buttonStyle}
            role={mode.kind === 'select' ? mode.role : undefined}
            aria-checked={mode.kind === 'select' ? mode.checked : undefined}
            aria-label={ariaLabel}
            onClick={mode.kind === 'select' ? mode.onToggle : mode.onSelect}
            {...anchor}
          >
            {cells}
          </button>
        )}
      </NameTooltip>
    );
  } else if (interactive) {
    control = (
      <button
        type="button"
        className={classes.trigger}
        style={buttonStyle}
        role={mode.kind === 'select' ? mode.role : undefined}
        aria-checked={mode.kind === 'select' ? mode.checked : undefined}
        aria-label={ariaLabel}
        title={item.description}
        onClick={mode.kind === 'select' ? mode.onToggle : mode.onSelect}
      >
        {cells}
      </button>
    );
  }

  const rowClassName = [
    classes.row,
    interactive ? classes.rowInteractive : classes.rowStatic,
    selected || (mode.kind === 'select' && mode.checked)
      ? classes.rowSelected
      : '',
    active ? classes.rowActive : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={rowClassName}
      // A `role="list"` container needs `listitem` children even when the row
      // holds a button; inside a `group`/`radiogroup` the button itself is the
      // control, so the row around it stays generic.
      role={containerRole === 'list' ? 'listitem' : undefined}
      // The truncated description in full, on hover. It belongs to the control
      // when the row has one -- there it is also the control's accessible
      // description, which a title on the wrapper would not be.
      title={rowTitled ? item.description : undefined}
    >
      {control}
      {showTrailing && (
        <span className={classes.trailingCell}>{item.trailing}</span>
      )}
    </div>
  );
}

/**
 * The house list of tools: a borderless table of name, markers and
 * description, without a header row — the columns are self-evident and a
 * header would cost a line on every card that shows a handful of tools.
 *
 * One component behind every surface that lists tools, so a server's Tools
 * tab, an agent's resolved toolset and the toolset pickers cannot drift apart. What
 * changes between them is the row's {@link ToolRowMode} — shown, linked,
 * selectable, or checkable — not its typography.
 *
 * Presentational by design: it renders exactly the `items` it is given, in the
 * order given. Grouping, searching and paging belong to the caller, which
 * knows how its catalogue is shaped; a long list is a `ShowMore` (or an
 * accordion) wrapped around this, not a prop on it.
 */
export function ToolTable({
  items,
  role = 'list',
  ariaLabel,
  emptyText,
}: ToolTableProps) {
  const classes = useStyles();

  if (items.length === 0) {
    return (
      <Text
        as="p"
        variant="body-small"
        color="secondary"
        className={classes.empty}
      >
        {emptyText ?? 'No tools.'}
      </Text>
    );
  }

  const showIndicator = items.some(item => item.mode.kind === 'select');
  const showMarkers = items.some(
    item => hasMarkers(item.annotations) || item.meta,
  );
  const showTrailing = items.some(item => item.trailing);

  return (
    <div
      className={classes.list}
      style={
        {
          '--tool-table-columns': columnTemplate(items),
        } as React.CSSProperties
      }
      role={role}
      aria-label={ariaLabel}
    >
      {items.map(item => (
        <ToolTableRow
          key={item.key}
          item={item}
          containerRole={role}
          showIndicator={showIndicator}
          showMarkers={showMarkers}
          showTrailing={showTrailing}
        />
      ))}
    </div>
  );
}

/**
 * A {@link ToolTableItem} from a muster {@link ToolSummary}, so the mapping
 * from the wire type lives in one place. `overrides` carries the parts only
 * the caller knows — the mode, and a display name that is not the tool's own
 * (a workflow shown without its `workflow_` prefix, say).
 *
 * Takes the full `description` in preference to muster's shortened `summary`:
 * the row truncates to its column with an ellipsis and carries the whole text
 * as its tooltip, so handing it an already-shortened string would cut the
 * description twice and leave the tooltip with nothing more to show. `summary`
 * remains the fallback for a tool that reports only that.
 */
export function toolTableItem(
  tool: ToolSummary,
  overrides: Partial<ToolTableItem> & Pick<ToolTableItem, 'mode'>,
): ToolTableItem {
  return {
    key: tool.name,
    name: tool.name,
    annotations: tool.annotations,
    description: tool.description ?? tool.summary,
    ...overrides,
  };
}
