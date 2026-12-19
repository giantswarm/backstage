import { Flex, SearchField } from '@backstage/ui';
import { usePhoneLayout } from '../../utils/breakpoints';
import {
  CatalogFilterBar,
  type CatalogFilterBarProps,
} from '../CatalogFilters/CatalogFilterBar';
import { ColumnPicker, type ColumnPickerProps } from '../ColumnPicker';

/**
 * The widest a list's search grows. On a full-width page (`ShellPage`'s
 * `width="full"`) the field grows past the clusters list's 360px with the
 * row, but stops at about 60 characters: a query is a few words, and a field
 * across a wide screen reads as a banner, not a search.
 */
export const LIST_SEARCH_MAX_WIDTH = 480;

export type ListToolbarProps = {
  /** The search, on a row of its own; left out, the list has none. */
  search?: {
    /** "Search apps": the field's placeholder and accessible name. */
    label: string;
    value: string;
    onChange: (value: string) => void;
  };
  /** The dropdowns of the filter bar; left out, the bar has none. */
  filters?: CatalogFilterBarProps;
  /**
   * The column picker at the end of the filter bar. It is left out at phone
   * width, where the list shows stacked rows instead of columns.
   */
  columns?: ColumnPickerProps;
};

/**
 * What sits above a data-heavy list of the shell (the Software section's
 * Apps and Catalog): the search on a row of its own, then the filter bar's
 * dropdowns with the column picker at its end, level with the first row of
 * dropdowns when they wrap. Draws nothing it has nothing for.
 */
export function ListToolbar({ search, filters, columns }: ListToolbarProps) {
  const isPhone = usePhoneLayout();
  const picker = !isPhone && columns;
  return (
    <>
      {search && (
        // The search on a row of its own, as on the clusters list: beside
        // the dropdowns it pushed them onto a second row at laptop width.
        <div style={{ maxWidth: isPhone ? undefined : LIST_SEARCH_MAX_WIDTH }}>
          <SearchField
            aria-label={search.label}
            placeholder={search.label}
            value={search.value}
            onChange={search.onChange}
          />
        </div>
      )}
      {(filters || picker) && (
        <Flex align="start" gap="2">
          {filters && <CatalogFilterBar {...filters} />}
          {picker && (
            <div style={{ marginLeft: 'auto', flex: 'none' }}>
              <ColumnPicker {...picker} />
            </div>
          )}
        </Flex>
      )}
    </>
  );
}
