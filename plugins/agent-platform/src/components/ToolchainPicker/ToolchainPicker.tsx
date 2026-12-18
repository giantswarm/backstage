import { type ReactNode, useEffect, useMemo, useRef } from 'react';
import {
  Button,
  Checkbox,
  DialogTrigger,
  Flex,
  Popover,
  Select,
  Text,
  Tooltip,
  TooltipTrigger,
} from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import { RiArrowDownSLine } from '@remixicon/react';

import { useAgentManagerInfo } from '../../hooks/useAgentManager';
import { useToolchains } from '../../hooks/useToolchainManager';
import {
  TOOLCHAINS_CAPABILITY,
  imageTag,
  toolchainLabel,
  type Toolchain,
  type ToolchainOffer,
  type ToolchainPick,
} from '../../lib/toolchainManager';
import type { AgentRow } from '../AgentsDataProvider';
import { ToolboxIcon } from './ToolboxIcon';

/** No toolchains, one array for every render. */
const NO_TOOLCHAINS: readonly Toolchain[] = [];

/** The version option that follows the toolchain's newest release. */
const LATEST = 'latest';

const useStyles = makeStyles({
  // An icon, the number of picks and a caret (no caret in a compact
  // composer), not growing with the names: the agent and workspace beside it
  // keep their room however many are picked (giantswarm/giantswarm#39204).
  // The names are in the tooltip and the popover.
  trigger: {
    flex: '0 0 auto',
    fontVariantNumeric: 'tabular-nums',
  },
  // The caret of the agent and workspace selects beside it: bui's Select
  // draws `RiArrowDownSLine` in the secondary colour.
  caret: {
    color: 'var(--bui-fg-secondary)',
  },
  // Nothing picked: the icon alone, quieter.
  triggerEmpty: {
    color: 'var(--bui-fg-secondary)',
  },
  // On elements inside the tooltip: bui's `Tooltip` drops a `className`.
  tooltipHeading: {
    display: 'block',
    fontWeight: 'bold',
  },
  tooltipLine: {
    display: 'block',
  },
  content: {
    padding: 'var(--bui-space-3)',
    display: 'flex',
    flexDirection: 'column',
    gap: 'var(--bui-space-3)',
    // The viewport less the popover's padding and its distance from the
    // edges, so it fits a phone without scrolling the page sideways.
    width: 'min(calc(100vw - 64px), 360px)',
  },
  row: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) 140px',
    alignItems: 'center',
    gap: 'var(--bui-space-2)',
  },
});

export type ToolchainPickerProps = {
  /** The chosen agent: its installation's toolchains are offered. */
  agent: AgentRow;
  /** The person's toolchains; `undefined` keeps the agent's defaults. */
  value: ToolchainPick[] | undefined;
  /**
   * The person's toolchains, once they changed one, even back to the
   * defaults: a choice the composer keeps for the next agent. `undefined`
   * goes back to the agent's defaults.
   */
  onChange: (picks: ToolchainPick[] | undefined) => void;
  /**
   * What the agent's installation offers, as it is read: the composer keeps
   * the picks made for an agent on another installation that this one lists.
   */
  onOffer?: (offer: ToolchainOffer) => void;
  isDisabled?: boolean;
  loadingPlaceholder?: ReactNode;
  /**
   * The composer is too narrow for its controls (its own measure,
   * `useCompactLayout`): the button leaves out its caret, so the agent and
   * workspace beside it keep room for their names.
   */
  isCompact?: boolean;
};

/** The picks with `name` at `version` (absent: not mounted). */
function withPick(
  picks: readonly ToolchainPick[],
  name: string,
  version: string | undefined | null,
): ToolchainPick[] {
  const others = picks.filter(pick => pick.name !== name);
  if (version === null) {
    return others;
  }
  return [...others, version ? { name, version } : { name }].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
}

/**
 * One row of the picker: a toolchain the installation offers, or a pick it
 * does not (an agent default from an unreachable or removed source), which
 * the person can still see and remove.
 */
export type PickerRow = { name: string; toolchain?: Toolchain };

/**
 * The picker's rows: one per name, since `start_session` names a toolchain
 * by its name alone (the first source listed wins where two publish one),
 * then every pick the list does not offer.
 */
export function pickerRows(
  toolchains: readonly Toolchain[],
  picks: readonly ToolchainPick[],
): PickerRow[] {
  const rows = new Map<string, PickerRow>();
  for (const toolchain of toolchains) {
    if (!rows.has(toolchain.name)) {
      rows.set(toolchain.name, { name: toolchain.name, toolchain });
    }
  }
  for (const pick of picks) {
    if (!rows.has(pick.name)) {
      rows.set(pick.name, { name: pick.name });
    }
  }
  return [...rows.values()];
}

/**
 * A row's version options: Latest and every published version, plus a
 * picked version the list no longer has, so the choice is never blank.
 */
export function versionOptions(
  row: PickerRow,
  pick: ToolchainPick | undefined,
) {
  const published = (row.toolchain?.versions ?? []).map(imageTag);
  const pinned = pick?.version ? imageTag(pick.version) : undefined;
  return [
    {
      id: LATEST,
      label: row.toolchain
        ? `Latest (${imageTag(row.toolchain.version)})`
        : 'Latest',
    },
    ...published.map(version => ({ id: version, label: version })),
    ...(pinned && !published.includes(pinned)
      ? [{ id: pinned, label: `${pinned} (not published)` }]
      : []),
  ];
}

/**
 * The composer's toolchains, beside the workspace: what the session mounts
 * under `/opt/kagent/tools`, preset to the agent's default toolchains. The
 * person adds or removes one and picks its version from the
 * toolchain-manager's list, and goes back to the defaults with "Use the
 * agent's defaults". Renders nothing where agent-manager mounts no toolchains or the
 * installation lists none.
 *
 * Keyed by the agent by its caller: another agent is another preset.
 */
export function ToolchainPicker({
  agent,
  value,
  onChange,
  onOffer,
  isDisabled = false,
  isCompact = false,
  loadingPlaceholder,
}: ToolchainPickerProps) {
  const classes = useStyles();
  // The dialog takes focus from the button that goes back to the defaults,
  // which goes with it: Escape still closes the popover.
  const contentRef = useRef<HTMLDivElement>(null);
  const { info, isLoading: isLoadingInfo } = useAgentManagerInfo(
    agent.installation,
  );
  const supported = Boolean(info?.capabilities?.[TOOLCHAINS_CAPABILITY]);
  const {
    list,
    isAvailable,
    isLoading: isLoadingList,
  } = useToolchains(supported ? agent.installation : undefined);
  const defaults = useMemo(
    () => agent.defaultToolchains ?? [],
    [agent.defaultToolchains],
  );
  const picks = value ?? defaults;
  const toolchains = list.data?.toolchains ?? NO_TOOLCHAINS;

  // A failed read of agent-manager is no capability, as the button is not
  // shown; an answer asking for a grant is a list that cannot be read.
  let status: ToolchainOffer['status'];
  if (isLoadingInfo || (supported && isLoadingList)) {
    status = 'loading';
  } else if (!supported) {
    status = 'unsupported';
  } else if (
    !isAvailable ||
    list.isError ||
    !list.data ||
    Boolean(list.data.status)
  ) {
    status = 'unreadable';
  } else {
    status = 'listed';
  }
  useEffect(() => {
    onOffer?.({ installation: agent.installation, status, toolchains });
  }, [onOffer, agent.installation, status, toolchains]);

  if (!supported || toolchains.length === 0) {
    return status === 'loading' ? (loadingPlaceholder ?? null) : null;
  }

  return (
    <DialogTrigger>
      {/* Inside the dialog's trigger, so its press still reaches the button:
          react-aria's tooltip trigger only adds hover and focus handling. */}
      <TooltipTrigger delay={200}>
        <Button
          variant="tertiary"
          size="small"
          iconStart={<ToolboxIcon />}
          // No caret in a compact composer: its room goes to the agent and
          // the workspace beside it, whose names it squeezed to a letter or
          // two with many toolchains picked. The popup is still announced
          // (`aria-haspopup`) and the tooltip says what the button holds.
          iconEnd={
            isCompact ? undefined : (
              <RiArrowDownSLine aria-hidden className={classes.caret} />
            )
          }
          className={
            picks.length > 0
              ? classes.trigger
              : `${classes.trigger} ${classes.triggerEmpty}`
          }
          isDisabled={isDisabled}
          // The count, as the button shows it: the tooltip, which opens on
          // focus too, is its description and says which, once.
          aria-label={`Toolchains: ${
            picks.length > 0 ? `${picks.length} selected` : 'none selected'
          }`}
          aria-haspopup="dialog"
        >
          {picks.length > 0 ? picks.length : null}
        </Button>
        <Tooltip>
          <span className={classes.tooltipHeading}>Toolchains</span>
          {picks.length > 0 ? (
            picks.map(pick => (
              <span key={pick.name} className={classes.tooltipLine}>
                {toolchainLabel(pick)}
              </span>
            ))
          ) : (
            <span className={classes.tooltipLine}>None</span>
          )}
        </Tooltip>
      </TooltipTrigger>
      {/* bui's Popover does not pass a name on, so the content is the named
          dialog. */}
      <Popover placement="bottom start">
        <div
          ref={contentRef}
          className={classes.content}
          role="dialog"
          aria-label="Toolchains"
          tabIndex={-1}
        >
          <Flex direction="column" gap="1">
            <Text variant="body-medium" weight="bold">
              Toolchains
            </Text>
            <Text variant="body-small" color="secondary">
              {value === undefined
                ? `${agent.name}’s defaults. The session mounts these tools beside its harness.`
                : `Your choice, kept when you switch agents. The session mounts these tools beside its harness.`}
            </Text>
          </Flex>
          {pickerRows(toolchains, picks).map(row => {
            const pick = picks.find(p => p.name === row.name);
            return (
              <div key={row.name} className={classes.row}>
                <Checkbox
                  isSelected={Boolean(pick)}
                  onChange={selected =>
                    onChange(
                      withPick(picks, row.name, selected ? undefined : null),
                    )
                  }
                >
                  {row.toolchain ? row.name : `${row.name} (not offered here)`}
                </Checkbox>
                <Select
                  aria-label={`${row.name} version`}
                  size="small"
                  options={versionOptions(row, pick)}
                  selectedKey={pick?.version ? imageTag(pick.version) : LATEST}
                  isDisabled={!pick || !row.toolchain}
                  onSelectionChange={key =>
                    onChange(
                      withPick(
                        picks,
                        row.name,
                        !key || key === LATEST ? undefined : String(key),
                      ),
                    )
                  }
                />
              </div>
            );
          })}
          {value !== undefined && (
            <div>
              <Button
                variant="secondary"
                size="small"
                onPress={() => {
                  contentRef.current?.focus();
                  onChange(undefined);
                }}
              >
                {defaults.length > 0
                  ? `Use ${agent.name}’s defaults`
                  : `Use ${agent.name}’s default: no toolchains`}
              </Button>
            </div>
          )}
        </div>
      </Popover>
    </DialogTrigger>
  );
}
