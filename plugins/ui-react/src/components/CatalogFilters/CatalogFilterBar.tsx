import { type CSSProperties, useId, useState } from 'react';
import { Button, Flex, Select, SelectItem, Text } from '@backstage/ui';
import FilterListIcon from '@material-ui/icons/FilterList';
import { searchableIf } from '../../utils/searchableIf';
import { usePhoneLayout } from '../../utils/breakpoints';
import type {
  CatalogFilterDimension,
  CatalogFilterOption,
} from './catalogFilters';

/**
 * The widest a dropdown's trigger, and an option's label in its list, grow.
 * Past it a value is cut to one line with an ellipsis and read whole on hover:
 * a 63-character tag would otherwise stretch the list across the page.
 */
const FILTER_VALUE_MAX_WIDTH = '16rem';

/**
 * A dropdown takes its share of the row and wraps to the next one before it
 * gets narrower than 10rem: side by side on a desktop, two to a row on a
 * phone, never wider than a field name and two picks need. bui's Select
 * otherwise stretches to the whole row.
 */
const DROPDOWN_STYLE: CSSProperties = {
  flex: '1 1 10rem',
  width: 'auto',
  minWidth: 0,
  maxWidth: FILTER_VALUE_MAX_WIDTH,
};

/** The field name inside the trigger, before what is picked. */
const FIELD_NAME_STYLE: CSSProperties = {
  flexShrink: 0,
  whiteSpace: 'nowrap',
  color: 'var(--bui-fg-secondary)',
  fontSize: 'var(--bui-font-size-3)',
};

const OPTION_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  gap: 'var(--bui-space-3)',
  minWidth: 0,
};

const OPTION_LABEL_STYLE: CSSProperties = {
  minWidth: 0,
  maxWidth: FILTER_VALUE_MAX_WIDTH,
  overflow: 'hidden',
  whiteSpace: 'nowrap',
  textOverflow: 'ellipsis',
};

const OPTION_COUNT_STYLE: CSSProperties = {
  flexShrink: 0,
  color: 'var(--bui-fg-secondary)',
  fontVariantNumeric: 'tabular-nums',
};

export type CatalogFilterBarProps = {
  dimensions: CatalogFilterDimension[];
  /** A facet's new picks; an empty list picks every value of it again. */
  onSelect: (facetId: string, values: string[]) => void;
  /**
   * Clears every facet's picks. Given, the bar offers "Clear filters" while
   * anything is picked.
   */
  onClear?: () => void;
};

function FilterDropdown({
  dimension,
  onSelect,
}: {
  dimension: CatalogFilterDimension;
  onSelect: CatalogFilterBarProps['onSelect'];
}) {
  const field = dimension.label.toLowerCase();
  const picked = dimension.selected.length;
  return (
    <Select<'multiple', CatalogFilterOption>
      aria-label={`Filter by ${field}`}
      size="small"
      selectionMode="multiple"
      placeholder="All"
      // The trigger reads "Source  All", "Source  acme/skills", or with more
      // picks "Source 3  acme/skills, gs/skills, and …" (react-aria's list
      // format, cut off with bui's ellipsis at FILTER_VALUE_MAX_WIDTH). Named for assistive technology by
      // aria-label and the picks themselves.
      icon={
        <span aria-hidden style={FIELD_NAME_STYLE}>
          {picked > 1 ? `${dimension.label} ${picked}` : dimension.label}
        </span>
      }
      items={dimension.options}
      dependencies={[dimension.options]}
      value={dimension.selected}
      onChange={keys => onSelect(dimension.id, [...keys].map(String))}
      search={
        searchableIf(dimension.options)
          ? { placeholder: `Search ${field}` }
          : undefined
      }
      style={DROPDOWN_STYLE}
    >
      {option => (
        <SelectItem
          id={option.id}
          textValue={option.label}
          showSelectionIndicator
        >
          {/* Read as "acme/skills 31": the space is collapsed in the row.
              An option drawn as a box of its own (a badge, its icon first)
              has no baseline to share with the count: centres line up. */}
          <span
            style={
              option.content
                ? { ...OPTION_STYLE, alignItems: 'center' }
                : OPTION_STYLE
            }
          >
            {option.content ?? (
              <span style={OPTION_LABEL_STYLE} title={option.label}>
                {option.label}
              </span>
            )}
            {option.count !== undefined && (
              <>
                {' '}
                <span style={OPTION_COUNT_STYLE}>{option.count}</span>
              </>
            )}
          </span>
        </SelectItem>
      )}
    </Select>
  );
}

/**
 * From how many dropdowns a phone folds them behind one Filters button: one
 * or two take a row at most, more took most of the first screen above the
 * list they filter (Customize › Agents: five, three rows).
 */
export const PHONE_FOLD_MIN_DIMENSIONS = 3;

/**
 * A catalog's filters under its search: one multi-select dropdown per facet,
 * named by its field and listing the facet's values with what each keeps
 * ("acme/skills 31"). Picks within a dropdown widen (any of them), dropdowns
 * narrow each other. Only facets that can narrow the list are drawn
 * (`catalogFilterDimensions`); with none, the bar draws nothing. The
 * row wraps at phone width, and from {@link PHONE_FOLD_MIN_DIMENSIONS}
 * dropdowns on it folds behind a "Filters" button that says how many facets
 * narrow the list. State lives in {@link useCatalogFilters}.
 */
export function CatalogFilterBar({
  dimensions,
  onSelect,
  onClear,
}: CatalogFilterBarProps) {
  const isPhone = usePhoneLayout();
  const [isOpen, setOpen] = useState(false);
  const groupId = useId();
  if (dimensions.length === 0) {
    return null;
  }
  const narrowing = dimensions.filter(
    dimension => dimension.selected.length > 0,
  ).length;
  const isFiltered = narrowing > 0;
  const isFolding = isPhone && dimensions.length >= PHONE_FOLD_MIN_DIMENSIONS;
  const clear = onClear && isFiltered && (
    <Button variant="tertiary" size="small" onPress={onClear}>
      Clear filters
    </Button>
  );

  const dropdowns = (
    <Flex
      id={groupId}
      role="group"
      aria-label="Filters"
      align="center"
      gap="2"
      style={{ flexWrap: 'wrap', flex: '1 1 auto', minWidth: 0 }}
    >
      {dimensions.map(dimension => (
        <FilterDropdown
          key={dimension.id}
          dimension={dimension}
          onSelect={onSelect}
        />
      ))}
      {!isFolding && clear}
    </Flex>
  );
  if (!isFolding) {
    return dropdowns;
  }

  // One toggle that stays where it is, open or folded, so the focus stays on
  // it; the dropdowns open under it.
  return (
    <Flex direction="column" gap="2" style={{ flex: '1 1 auto', minWidth: 0 }}>
      <Flex align="center" gap="2">
        <Button
          variant="secondary"
          size="small"
          iconStart={<FilterListIcon fontSize="small" />}
          aria-expanded={isOpen}
          aria-controls={isOpen ? groupId : undefined}
          onPress={() => setOpen(open => !open)}
        >
          {isFiltered ? `Filters (${narrowing})` : 'Filters'}
        </Button>
        {clear}
      </Flex>
      {isOpen && dropdowns}
    </Flex>
  );
}

export type CatalogNoMatchProps = {
  /** What the list holds, in the plural: "agents". */
  plural: string;
  search: string;
  /** Whether filters narrow the list too; a search-only list leaves it out. */
  isFiltered?: boolean;
  onClearFilters?: () => void;
};

/**
 * What an emptied catalog list says: which search and whether filters emptied
 * it, with the way back when they did. The search field lives above the list
 * and clears itself; the filters are cleared here.
 */
export function CatalogNoMatch({
  plural,
  search,
  isFiltered = false,
  onClearFilters,
}: CatalogNoMatchProps) {
  const term = search.trim();
  let message = `No ${plural} match these filters.`;
  if (term && isFiltered) {
    message = `No ${plural} match “${term}” with these filters.`;
  } else if (term) {
    message = `No ${plural} match “${term}”.`;
  }
  return (
    <Flex align="center" gap="3" style={{ flexWrap: 'wrap' }}>
      <Text as="p" variant="body-medium" color="secondary">
        {message}
      </Text>
      {isFiltered && onClearFilters && (
        <Button variant="secondary" size="small" onPress={onClearFilters}>
          Clear filters
        </Button>
      )}
    </Flex>
  );
}
