import { ButtonIcon, Flex, Text } from '@backstage/ui';
import FirstPageIcon from '@material-ui/icons/FirstPage';
import LastPageIcon from '@material-ui/icons/LastPage';
import ChevronLeftIcon from '@material-ui/icons/ChevronLeft';
import ChevronRightIcon from '@material-ui/icons/ChevronRight';

/**
 * How many rows a paged list shows on one page: a fleet lists hundreds of
 * apps, and fifty rows are a screenful or two to scan before turning over.
 */
export const LIST_PAGE_SIZE = 50;

/** How many pages `total` rows fill, one at least, so an empty list has a page. */
export function pageCountOf(total: number, pageSize = LIST_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** `page` (from 1) within the pages `total` rows fill: past the last is the last. */
export function clampPage(
  page: number,
  total: number,
  pageSize = LIST_PAGE_SIZE,
): number {
  return Math.min(
    Math.max(1, Math.floor(page) || 1),
    pageCountOf(total, pageSize),
  );
}

/** The rows of `page` (from 1, clamped to the pages there are). */
export function pageOf<T>(
  items: readonly T[],
  page: number,
  pageSize = LIST_PAGE_SIZE,
): T[] {
  const current = clampPage(page, items.length, pageSize);
  return items.slice((current - 1) * pageSize, current * pageSize);
}

export type PagerProps = {
  /** The page shown, from 1; past the last reads as the last. */
  page: number;
  /** How many rows the list has, after its search and filters. */
  total: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
};

/**
 * The pages of a long list, under it: the range shown and the total
 * ("51–100 of 412"), the current page of how many, and first, previous, next
 * and last page buttons, each off where it would go nowhere. Renders nothing
 * while the list fits one page. The list owns the page: keep it in the
 * address with `usePageParam`, and take its rows with `pageOf`.
 *
 * bui's `TablePagination` has no first or last page, and only pages a bui
 * Table; this pages any list, a phone's stacked rows too.
 */
export function Pager({
  page,
  total,
  pageSize = LIST_PAGE_SIZE,
  onPageChange,
}: PagerProps) {
  const pageCount = pageCountOf(total, pageSize);
  if (pageCount <= 1) {
    return null;
  }
  const current = clampPage(page, total, pageSize);
  const first = (current - 1) * pageSize + 1;
  const last = Math.min(current * pageSize, total);
  const atStart = current === 1;
  const atEnd = current === pageCount;
  return (
    <nav aria-label="Pages">
      <Flex
        align="center"
        justify="between"
        gap="3"
        style={{ flexWrap: 'wrap' }}
      >
        <Text variant="body-small" color="secondary" aria-live="polite">
          {first}–{last} of {total}
        </Text>
        <Flex align="center" gap="1">
          <ButtonIcon
            icon={<FirstPageIcon />}
            aria-label="First page"
            variant="tertiary"
            size="small"
            isDisabled={atStart}
            onPress={() => onPageChange(1)}
          />
          <ButtonIcon
            icon={<ChevronLeftIcon />}
            aria-label="Previous page"
            variant="tertiary"
            size="small"
            isDisabled={atStart}
            onPress={() => onPageChange(current - 1)}
          />
          <Text
            variant="body-small"
            aria-current="page"
            style={{ padding: '0 var(--bui-space-2)', whiteSpace: 'nowrap' }}
          >
            Page {current} of {pageCount}
          </Text>
          <ButtonIcon
            icon={<ChevronRightIcon />}
            aria-label="Next page"
            variant="tertiary"
            size="small"
            isDisabled={atEnd}
            onPress={() => onPageChange(current + 1)}
          />
          <ButtonIcon
            icon={<LastPageIcon />}
            aria-label="Last page"
            variant="tertiary"
            size="small"
            isDisabled={atEnd}
            onPress={() => onPageChange(pageCount)}
          />
        </Flex>
      </Flex>
    </nav>
  );
}
