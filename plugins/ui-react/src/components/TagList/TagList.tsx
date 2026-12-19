import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Badge, VisuallyHidden } from '@backstage/ui';
import { makeStyles } from '@material-ui/core/styles';

/**
 * The widest one tag grows. Past it the tag is cut to one line with an
 * ellipsis: a 63-character tag would otherwise push a row's other facts out.
 */
const TAG_MAX_WIDTH = '12rem';

/**
 * The tags a list row or card shows before "+N", alike on every catalog tab;
 * the rest are on the resource's page.
 */
export const ROW_TAGS_MAX = 3;

/**
 * A table's Tags column floor: room for a few short tags on one line. Its
 * share of a narrow table alone left ~70-100px, so each tag took its own line.
 */
export const TAGS_COLUMN_MIN_WIDTH = 184;

const useStyles = makeStyles({
  list: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 'var(--bui-space-2)',
    listStyle: 'none',
    margin: 0,
    padding: 0,
    minWidth: 0,
  },
  item: {
    display: 'flex',
    minWidth: 0,
    maxWidth: '100%',
  },
  badge: {
    maxWidth: TAG_MAX_WIDTH,
    minWidth: 0,
  },
  // bui's pressable `Tag`: a deeper tint on hover and its focus ring, on a
  // badge that otherwise reads the same as a plain one.
  link: {
    display: 'flex',
    minWidth: 0,
    maxWidth: '100%',
    color: 'inherit',
    textDecoration: 'none',
    borderRadius: 'var(--bui-radius-2)',
    '&:hover $badge': {
      backgroundColor: 'var(--bui-bg-neutral-3)',
      cursor: 'pointer',
    },
    '&:focus-visible': {
      outline: '2px solid var(--bui-ring)',
      outlineOffset: 1,
    },
  },
  // One line: what does not fit goes into "+N" rather than onto a second
  // line, so a table row keeps its height whatever its tags.
  wrapper: {
    position: 'relative',
    minWidth: 0,
    width: '100%',
  },
  oneLine: {
    flexWrap: 'nowrap',
    overflow: 'hidden',
  },
  shrinks: {
    flexShrink: 1,
  },
  // On one line the cell bounds a tag, not the 12rem cap: a long tag uses a
  // wide column's room, and is cut only where the column ends.
  uncapped: {
    maxWidth: '100%',
  },
  keeps: {
    flexShrink: 0,
  },
  // Lays every tag out at its own width, unseen, for the count that fits.
  measure: {
    position: 'absolute',
    insetInlineStart: 0,
    top: 0,
    visibility: 'hidden',
    pointerEvents: 'none',
    flexWrap: 'nowrap',
    width: 'max-content',
  },
  text: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
});

export type TagListProps = {
  tags: readonly string[];
  /** Shows the first `max`, then "+N" for the rest; all when unset. */
  max?: number;
  /**
   * Makes each tag a link to this address (a detail page's tags open the
   * catalog filtered by them). Unset, the tags take no press, so a row they
   * sit in stays one link.
   */
  getHref?: (tag: string) => string | undefined;
  /**
   * Keeps the tags on one line: as many as fit the width (at most `max`),
   * then "+N", the rest named in its tooltip. For a table
   * cell, whose row keeps its height.
   */
  oneLine?: boolean;
  id?: string;
  className?: string;
};

/**
 * How many of the tags fit the wrapper's width on one line, with "+N" after
 * them when some are left: measured off the unseen copy, again whenever the
 * wrapper resizes. All of them where nothing can be measured.
 */
function useFittingCount(
  enabled: boolean,
  tags: readonly string[],
  limit: number,
  wrapperRef: RefObject<HTMLDivElement>,
  measureRef: RefObject<HTMLUListElement>,
): number {
  const [count, setCount] = useState(limit);
  const tagsKey = tags.join('\u0000');
  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    const measure = measureRef.current;
    if (!enabled || !wrapper || !measure) {
      setCount(limit);
      return undefined;
    }
    const fit = () => {
      const available = wrapper.clientWidth;
      const children = Array.from(measure.children);
      const widths = children.map(child => child.getBoundingClientRect().width);
      const moreWidth = widths.pop() ?? 0;
      if (available <= 0 || widths.every(width => width === 0)) {
        setCount(limit);
        return;
      }
      const gap = parseFloat(getComputedStyle(measure).columnGap) || 0;
      let shown = 0;
      let used = 0;
      while (shown < limit) {
        const next = used + (shown > 0 ? gap : 0) + widths[shown];
        const rest = shown + 1 < tags.length ? gap + moreWidth : 0;
        if (next + rest > available) {
          break;
        }
        used = next;
        shown += 1;
      }
      // The first tag shows even where it does not fit whole: it is cut.
      setCount(Math.max(1, shown));
    };
    fit();
    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(fit);
    observer.observe(wrapper);
    return () => observer.disconnect();
    // tagsKey stands for tags.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, tagsKey, limit, wrapperRef, measureRef]);
  return Math.min(count, limit);
}

/**
 * A resource's tags, read-only: a list of small badges that look like bui's
 * tags but take no focus and no press, so a row they sit in stays one link;
 * with `getHref`, each is a link instead. A long tag is cut with an ellipsis
 * and read whole on hover. Nothing when there are none.
 */
export function TagList({
  tags,
  max,
  getHref,
  oneLine = false,
  id,
  className,
}: TagListProps) {
  const classes = useStyles();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLUListElement>(null);
  const limit = Math.min(max ?? tags.length, tags.length);
  const fitting = useFittingCount(oneLine, tags, limit, wrapperRef, measureRef);
  if (tags.length === 0) {
    return null;
  }
  const shown = tags.slice(0, oneLine ? fitting : limit);
  const rest = tags.slice(shown.length);
  const badgeClass = [classes.badge, oneLine && classes.uncapped]
    .filter(Boolean)
    .join(' ');
  const badgeOf = (tag: string) => (
    <Badge size="small" title={tag} className={badgeClass}>
      {/* A name, not a status: the layout check holds it to free text. */}
      <span className={classes.text} data-free-text>
        {tag}
      </span>
    </Badge>
  );
  const more = (count: number, names: readonly string[]) => (
    <Badge size="small" title={names.join(', ')} className={classes.badge}>
      <span aria-hidden>{`+${count}`}</span>
      <VisuallyHidden>{`${count} more tags`}</VisuallyHidden>
    </Badge>
  );
  const list = (
    <ul
      id={id}
      aria-label="Tags"
      className={[classes.list, oneLine && classes.oneLine, className]
        .filter(Boolean)
        .join(' ')}
    >
      {shown.map(tag => {
        const href = getHref?.(tag);
        return (
          <li
            key={tag}
            className={[classes.item, oneLine && classes.shrinks]
              .filter(Boolean)
              .join(' ')}
          >
            {href ? (
              <RouterLink to={href} className={classes.link}>
                {badgeOf(tag)}
              </RouterLink>
            ) : (
              badgeOf(tag)
            )}
          </li>
        );
      })}
      {rest.length > 0 && (
        // Not a tag's name, so never a key a tag could take.
        <li key="__more" className={`${classes.item} ${classes.keeps}`}>
          {more(rest.length, rest)}
        </li>
      )}
    </ul>
  );
  if (!oneLine) {
    return list;
  }
  return (
    <div ref={wrapperRef} className={classes.wrapper}>
      {list}
      <ul
        ref={measureRef}
        aria-hidden
        className={`${classes.list} ${classes.measure}`}
      >
        {tags.slice(0, limit).map(tag => (
          <li key={tag} className={`${classes.item} ${classes.keeps}`}>
            {badgeOf(tag)}
          </li>
        ))}
        <li key="__more" className={`${classes.item} ${classes.keeps}`}>
          <Badge size="small" className={classes.badge}>
            <span>{`+${tags.length}`}</span>
          </Badge>
        </li>
      </ul>
    </div>
  );
}
