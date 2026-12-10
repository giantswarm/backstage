import { memo, useCallback, useId, useMemo, useRef, useState } from 'react';
import { Button, Flex, Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import {
  CatalogNoMatch,
  countNoun,
  isSearchableList,
  SegmentedToggleGroup,
  useCompactLayout,
  type CatalogFacet,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  APPROVAL_PRESET_HINTS,
  APPROVAL_PRESET_LABELS,
  APPROVAL_PRESETS,
  APPROVAL_RULE_BLOCK_HINT,
  APPROVAL_RULE_HINT,
  APPROVAL_RULES,
  type ApprovalRule,
  type ApprovalSetting,
  APPROVAL_SETTING_HINTS,
  APPROVAL_SETTING_LABELS,
  APPROVAL_SETTINGS,
  reportedSetting,
  type ApprovalPreset,
  ApprovalBadge,
  ApprovalRadioGroup,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  EffectBadge,
  MarkerBadge,
  toolApprovalFacet,
  toolEffectFacet,
  ToolListToolbar,
  useToolListFilter,
} from '../shared';
import type { ApprovalRow, ToolApprovalDraft } from './useToolApprovalDraft';

/**
 * The same "What it does" dropdown as the connector's Tools tab; a tool muster
 * does not list counts nowhere.
 */
const EFFECT_FACET: CatalogFacet<ApprovalRow> = toolEffectFacet<ApprovalRow>(
  row => {
    if (!row.listed) {
      return undefined;
    }
    return row.readOnly ? 'reads' : 'changes';
  },
);

/** Whether a row answers the search: as the Tools tab's, by name or text. */
function rowMatches(row: ApprovalRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) {
    return true;
  }
  return [row.key, row.name, row.summary].some(value =>
    value?.toLowerCase().includes(q),
  );
}

/**
 * The list's width below which a row's control wraps under the tool's name:
 * a name column of about 220px beside a control of about 260px.
 */
const LIST_MIN_WIDTH = 520;

const useStyles = makeStyles({
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },
  heading: {
    margin: 0,
  },
  control: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 6,
  },
  // Room above and below Start from's control row.
  presetControl: {
    margin: 'var(--bui-space-1) 0',
  },
  // Room above and below New tools' control row.
  ruleControl: {
    padding: 'var(--bui-space-1) 0',
  },
  // The rule's hint on a line of its own, and room before the list.
  rule: {
    display: 'flex',
    flexDirection: 'column',
    gap: 'var(--bui-space-1)',
    marginBottom: 'var(--bui-space-3)',
  },
  legend: {
    margin: 0,
    padding: 0,
    listStyle: 'none',
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 16,
    rowGap: 4,
  },
  // The header and the rows share two columns (subgrid), so "Setting" starts
  // where the controls do.
  table: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    columnGap: 12,
    '& > *': {
      gridColumn: '1 / -1',
      display: 'grid',
      gridTemplateColumns: 'subgrid',
    },
  },
  toolHeader: {
    fontSize: 'var(--bui-font-size-2)',
    color: 'var(--bui-fg-secondary)',
    paddingBottom: 6,
    paddingLeft: 10,
    borderBottom: '1px solid var(--bui-border-1)',
  },
  tool: {
    gridColumn: '1 / -1',
    display: 'grid',
    gridTemplateColumns: 'subgrid',
    alignItems: 'center',
    rowGap: 8,
    padding: '11px 0 11px 10px',
    borderBottom: '1px solid var(--bui-border-1)',
    fontSize: 'var(--bui-font-size-3)',
  },
  // Narrower than LIST_MIN_WIDTH (measured on the list, not the viewport): a
  // row's control wraps under its name, and the header names the tools only.
  narrow: {
    display: 'block',
    '& > *': { display: 'block' },
    '& $toolHeader > :last-child': { display: 'none' },
    '& $tool': {
      display: 'flex',
      flexWrap: 'wrap',
      columnGap: 12,
    },
  },
  // An unbroken snake_case tool name wraps inside its column.
  toolText: {
    flex: '1 1 220px',
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
  // A little room between the name's line and the description under it.
  markers: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginBottom: 3,
  },
  // The control keeps its place on every row.
  toolSetting: {
    flex: 'none',
    alignSelf: 'flex-start',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 4,
  },
});

export type ToolApprovalEditorProps = {
  approval: ToolApprovalDraft;
  /**
   * `edit` for a connector admin: presets, the rule and an option group per
   * tool. `read` for everyone else: each tool's setting as a badge, no
   * controls at all.
   */
  view: 'edit' | 'read';
  /** Shown under the list when muster listed only some of the tools. */
  partialNote?: string;
  /** The rule's choices muster takes (`ruleOptionsOf`); all by default. */
  ruleOptions?: readonly ApprovalRule[];
};

/**
 * A tool's markers beside its name: what it does (a property of the tool),
 * New, and why it is listed.
 */
function RowMarkers({
  row,
  unmatched,
}: {
  row: ApprovalRow;
  unmatched: boolean;
}) {
  const classes = useStyles();
  return (
    <span className={classes.markers}>
      <Text weight="bold">{row.key}</Text>
      {row.listed && (
        <EffectBadge effect={row.readOnly ? 'reads' : 'changes'} />
      )}
      {row.isNew && <MarkerBadge tone="neutral">New</MarkerBadge>}
      {unmatched && (
        <MarkerBadge tone="neutral">Doesn't match the filter now</MarkerBadge>
      )}
    </span>
  );
}

function rowDescription(row: ApprovalRow): string | undefined {
  if (!row.listed) {
    return 'Not listed by the connector right now. Disabled tools are hidden from every list.';
  }
  return row.summary;
}

type ToolRowProps = {
  row: ApprovalRow;
  /** The setting the row shows: the draft's while editing. */
  setting: ApprovalSetting;
  editing: boolean;
  unmatched: boolean;
  hintIds: Readonly<Record<ApprovalSetting, string>>;
  onChange: (key: string, setting: ApprovalSetting) => void;
};

/**
 * One tool's row. Memoised with stable callbacks, so a change re-renders
 * only the rows whose setting or match changed, not every
 * row's radio group.
 */
const ToolRow = memo(function ToolRow({
  row,
  setting,
  editing,
  unmatched,
  hintIds,
  onChange,
}: ToolRowProps) {
  const classes = useStyles();
  const description = rowDescription(row);
  return (
    <div role="listitem" className={classes.tool}>
      <span className={classes.toolText}>
        <RowMarkers row={row} unmatched={unmatched} />
        {description && (
          <Text variant="body-small" color="secondary">
            {description}
          </Text>
        )}
      </span>
      <span className={classes.toolSetting}>
        {editing ? (
          <ApprovalRadioGroup
            aria-label={`Approval for ${row.key}`}
            hintIds={hintIds}
            options={APPROVAL_SETTINGS}
            value={setting}
            onChange={next => onChange(row.key, next)}
          />
        ) : (
          <ApprovalBadge
            setting={row.reported ? reportedSetting(row.reported) : setting}
          />
        )}
      </span>
    </div>
  );
});

/**
 * The tool approval half of the connector wizard's *Test & Tools* step, and
 * the same settings read-only for a person who is not a connector admin.
 * Picking a preset fills every tool's option and the rule; what is saved is
 * the explicit setting of each tool.
 */
export function ToolApprovalEditor({
  approval,
  view,
  partialNote,
  ruleOptions = APPROVAL_RULES,
}: ToolApprovalEditorProps) {
  const classes = useStyles();
  const { rows, draft, preset } = approval;
  const editing = view === 'edit';

  // Search and filters only narrow what is listed: the draft keeps every
  // tool's setting, and the saved settings are the draft's, shown or not.
  const [query, setQuery] = useState('');
  const matches = useCallback(
    (row: ApprovalRow) => rowMatches(row, query),
    [query],
  );
  // What a row shows as its setting: the draft's while editing, what muster
  // reports in the read-only view. The facet reads it, so its counts follow
  // the options.
  const settingOf = useCallback(
    (row: ApprovalRow): ApprovalSetting =>
      !editing && row.reported
        ? reportedSetting(row.reported)
        : (draft.tools[row.key] ?? draft.rule),
    [editing, draft],
  );
  const facets = useMemo(
    () => [EFFECT_FACET, toolApprovalFacet<ApprovalRow>(settingOf)],
    [settingOf],
  );
  const { filters, shown, isNarrowed } = useToolListFilter({
    items: rows,
    matches,
    facets,
  });

  // A row whose setting is changed while a filter is active stays listed
  // (it may no longer match) until the search or a filter changes, so the
  // option just clicked does not take its row away.
  const listKey = `${filters.key}|${query}`;
  const [sticky, setSticky] = useState<{ key: string; rows: Set<string> }>({
    key: listKey,
    rows: new Set(),
  });
  const stuck = sticky.key === listKey ? sticky.rows : undefined;
  const keepListed = (keys: readonly string[]) => {
    if (isNarrowed) {
      setSticky({ key: listKey, rows: new Set([...(stuck ?? []), ...keys]) });
    }
  };
  // The rows' callbacks stay the same function across renders, reading the
  // latest state through a ref, so a memoised row is not re-rendered for them.
  const latest = useRef({ keepListed, approval });
  latest.current = { keepListed, approval };
  const changeTool = useCallback((key: string, setting: ApprovalSetting) => {
    latest.current.keepListed([key]);
    latest.current.approval.setTool(key, setting);
  }, []);
  const [measureList, narrow] = useCompactLayout(LIST_MIN_WIDTH);
  const presetLabelId = useId();
  const matching = useMemo(() => new Set(shown.map(row => row.key)), [shown]);
  const visibleRows = useMemo(
    () =>
      stuck
        ? rows.filter(row => matching.has(row.key) || stuck.has(row.key))
        : shown,
    [rows, shown, matching, stuck],
  );
  const searchable = isSearchableList(rows.length, isNarrowed);
  const hidden = rows.length - visibleRows.length;
  const presetHint = preset ? APPROVAL_PRESET_HINTS[preset] : undefined;
  const toolbar = searchable && (
    <ToolListToolbar
      query={query}
      onQueryChange={setQuery}
      total={rows.length}
      filters={filters}
    />
  );

  const heading = (
    <Flex direction="column" gap="1">
      <h3 className={classes.heading}>
        <Text variant="title-x-small">Tools</Text>
      </h3>
      <Text variant="body-medium" color="secondary">
        {editing
          ? 'Decide which tools need approval, or disable entire tools.'
          : 'Which tools run, which ask a person first and which are disabled, for everyone who uses the connector.'}
      </Text>
    </Flex>
  );

  // Each option is described by its setting's line here.
  const legendId = useId();
  const hintIds = useMemo(
    () =>
      Object.fromEntries(
        APPROVAL_SETTINGS.map(setting => [setting, `${legendId}-${setting}`]),
      ) as Record<ApprovalSetting, string>,
    [legendId],
  );
  const legend = (
    <ul className={classes.legend} aria-label="What the settings mean">
      {APPROVAL_SETTINGS.map(setting => (
        <li key={setting}>
          <Text variant="body-small" color="secondary">
            <strong>{APPROVAL_SETTING_LABELS[setting]}</strong> –{' '}
            <span id={hintIds[setting]}>{APPROVAL_SETTING_HINTS[setting]}</span>
          </Text>
        </li>
      ))}
    </ul>
  );

  const list = (
    <div>
      <div
        ref={measureList}
        className={[classes.table, narrow && classes.narrow]
          .filter(Boolean)
          .join(' ')}
      >
        <div className={classes.toolHeader}>
          <span>Tool</span>
          <span>Setting</span>
        </div>
        <div role="list" aria-label="Tool settings">
          {visibleRows.map(row => (
            <ToolRow
              key={row.key}
              row={row}
              setting={draft.tools[row.key] ?? draft.rule}
              editing={editing}
              unmatched={!matching.has(row.key)}
              hintIds={hintIds}
              onChange={changeTool}
            />
          ))}
        </div>
      </div>
      {rows.length === 0 && (
        <Text as="p" variant="body-small" color="secondary">
          {editing
            ? 'Muster lists no tools for this connector right now: disabled tools are hidden from every listing. The rule for new tools applies to each tool it lists later.'
            : 'Muster lists no tools for this connector right now: disabled tools are hidden from every listing.'}
        </Text>
      )}
      {rows.length > 0 && visibleRows.length === 0 && (
        <CatalogNoMatch
          plural="tools"
          search={query}
          isFiltered={filters.isFiltered}
          onClearFilters={filters.clear}
        />
      )}
      {hidden > 0 && (
        <Text as="p" variant="body-small" color="secondary">
          {editing
            ? `${hidden} of ${rows.length} tools are hidden by the search or filter. They keep their settings and are saved with the rest.`
            : `${hidden} of ${rows.length} tools are hidden by the search or filter.`}
        </Text>
      )}
      {partialNote && (
        <Text as="p" variant="body-small" color="secondary">
          {partialNote}
        </Text>
      )}
    </div>
  );

  if (!editing) {
    return (
      <section className={classes.section} aria-label="Tool settings">
        {heading}
        {legend}
        {toolbar}
        {list}
      </section>
    );
  }

  return (
    <section className={classes.section} aria-label="Tool settings">
      {heading}
      {toolbar}
      <div className={`${classes.control} ${classes.presetControl}`}>
        <Text variant="body-medium" weight="bold" id={presetLabelId}>
          {isNarrowed
            ? `Set the ${countNoun(shown.length, 'shown tool')} to`
            : 'Start from'}
        </Text>
        {isNarrowed ? (
          <ScopedPresets
            labelledBy={presetLabelId}
            disabled={shown.length === 0}
            onApply={next => {
              // Only the tools the search and filter match; a row that stops
              // matching stays listed, marked.
              const keys = shown.map(row => row.key);
              keepListed(keys);
              approval.applyPreset(next, keys);
            }}
          />
        ) : (
          <SegmentedToggleGroup<ApprovalPreset>
            aria-labelledby={presetLabelId}
            value={preset}
            onChange={next => approval.applyPreset(next)}
            options={APPROVAL_PRESETS.map(option => ({
              value: option,
              label: APPROVAL_PRESET_LABELS[option],
            }))}
          />
        )}
        <Text variant="body-small" color="secondary">
          {isNarrowed
            ? `Applies to the ${shown.length} shown only: the other ${rows.length - shown.length} and the rule for new tools keep their settings.`
            : (presetHint ??
              'Your own settings. A preset fills every tool again.')}
        </Text>
      </div>
      {legend}
      <div className={classes.rule}>
        <div className={`${classes.control} ${classes.ruleControl}`}>
          <Text variant="body-medium" weight="bold">
            New tools
          </Text>
          <ApprovalRadioGroup
            aria-label="Rule for new tools"
            hintIds={hintIds}
            options={
              ruleOptions.includes(draft.rule)
                ? ruleOptions
                : [...ruleOptions, draft.rule]
            }
            value={draft.rule}
            onChange={approval.setRule}
          />
        </div>
        <Text variant="body-small" color="secondary">
          {draft.rule === 'Block'
            ? APPROVAL_RULE_BLOCK_HINT
            : APPROVAL_RULE_HINT}
        </Text>
      </div>
      {list}
    </section>
  );
}

/**
 * The presets while the list is narrowed: plain buttons that fill only the
 * shown tools, not a toggle group, since no preset describes the whole draft
 * then.
 */
function ScopedPresets({
  labelledBy,
  disabled,
  onApply,
}: {
  labelledBy: string;
  disabled: boolean;
  onApply: (preset: ApprovalPreset) => void;
}) {
  return (
    <span role="group" aria-labelledby={labelledBy}>
      <Flex gap="2">
        {APPROVAL_PRESETS.map(option => (
          <Button
            key={option}
            size="small"
            variant="secondary"
            isDisabled={disabled}
            onPress={() => onApply(option)}
          >
            {APPROVAL_PRESET_LABELS[option]}
          </Button>
        ))}
      </Flex>
    </span>
  );
}
