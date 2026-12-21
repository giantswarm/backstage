import { useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';

/** The query parameter a paged list keeps its page in. */
export const PAGE_PARAM = 'page';

/** A page number read from the address: a whole number from 1, else 1. */
export function parsePageParam(value: string | null): number {
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

export type UsePageParamOptions = {
  /**
   * What the list is narrowed and ordered by (its search, filters and sort):
   * when it changes, the list goes back to its first page. The value it has
   * as the page loads leaves the page in the address alone, so a reload or a
   * shared link opens the page it names.
   */
  resetKey: string;
  /** The parameter's name, where a page shows more than one paged list. */
  param?: string;
};

/**
 * A paged list's page, kept in the address as `?page=<n>` (dropped on the
 * first page): a view of the list, as a filter is, never what the page
 * shows (the `urls` skill, rule 3). Turning a page adds a history entry, so
 * Back turns it back; going back to the first page on a new search, filter
 * or sort replaces the entry. The page is not clamped here: the list does
 * that once it knows how many rows it has (`clampPage`, `Pager`).
 */
export function usePageParam({
  resetKey,
  param = PAGE_PARAM,
}: UsePageParamOptions): [number, (page: number) => void] {
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parsePageParam(searchParams.get(param));

  const write = useCallback(
    (next: number, replace: boolean) => {
      setSearchParams(
        current => {
          const params = new URLSearchParams(current);
          if (next <= 1) {
            params.delete(param);
          } else {
            params.set(param, String(next));
          }
          return params;
        },
        { replace },
      );
    },
    [param, setSearchParams],
  );

  const setPage = useCallback((next: number) => write(next, false), [write]);

  const lastKey = useRef(resetKey);
  useEffect(() => {
    if (lastKey.current === resetKey) {
      return;
    }
    lastKey.current = resetKey;
    if (page !== 1) {
      write(1, true);
    }
  }, [resetKey, page, write]);

  return [page, setPage];
}
