import type { ReactNode } from 'react';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import { makeStyles } from '@material-ui/core';
import { Text } from '@backstage/ui';
import AndroidIcon from '@material-ui/icons/Android';
import MenuBookOutlinedIcon from '@material-ui/icons/MenuBookOutlined';
import PowerOutlinedIcon from '@material-ui/icons/PowerOutlined';
import MemoryOutlinedIcon from '@material-ui/icons/MemoryOutlined';
import AccountTreeOutlinedIcon from '@material-ui/icons/AccountTreeOutlined';
import FolderOutlinedIcon from '@material-ui/icons/FolderOutlined';
import BuildOutlinedIcon from '@material-ui/icons/BuildOutlined';
import SecurityOutlinedIcon from '@material-ui/icons/SecurityOutlined';
import ChevronRightIcon from '@material-ui/icons/ChevronRight';
import {
  type RouteTabCount,
  ShellPage,
} from '@giantswarm/backstage-plugin-ui-react';
import type { CustomizeTabId } from '../customizeTabIds';

/** What each section holds, in a line: the hub's rows and a phone's header. */
export const CUSTOMIZE_SECTION_DESCRIPTIONS: Record<CustomizeTabId, string> = {
  agents: 'Who does the work in your sessions.',
  skills: 'What agents know how to do.',
  connectors: 'The tools and systems agents reach.',
  models: 'What agents run on.',
  workflows: 'Repeatable steps agents run as one tool.',
  workspaces: 'The code agents work in.',
  toolchains: 'The CLIs agents have at hand.',
  netpolicies: 'Where agents may connect.',
};

const ICONS: Record<CustomizeTabId, ReactNode> = {
  agents: <AndroidIcon />,
  skills: <MenuBookOutlinedIcon />,
  connectors: <PowerOutlinedIcon />,
  models: <MemoryOutlinedIcon />,
  workflows: <AccountTreeOutlinedIcon />,
  workspaces: <FolderOutlinedIcon />,
  toolchains: <BuildOutlinedIcon />,
  netpolicies: <SecurityOutlinedIcon />,
};

const useStyles = makeStyles({
  list: {
    margin: 0,
    padding: 0,
    listStyle: 'none',
  },
  item: {
    borderBottom: '1px solid var(--bui-border-1)',
    '&:last-child': {
      borderBottom: 'none',
    },
  },
  // The whole row is the link: a 44px-plus target the width of the screen.
  row: {
    display: 'flex',
    alignItems: 'center',
    gap: 'var(--bui-space-3)',
    minHeight: 56,
    padding: 'var(--bui-space-3) 0',
    color: 'inherit',
    textDecoration: 'none',
    '&:focus-visible': {
      outline: '2px solid var(--bui-ring)',
      outlineOffset: 2,
      borderRadius: 'var(--bui-radius-2)',
    },
  },
  icon: {
    flex: 'none',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 40,
    height: 40,
    borderRadius: 'var(--bui-radius-3)',
    background: 'var(--bui-bg-neutral-2)',
    color: 'var(--bui-fg-secondary)',
  },
  body: {
    flex: '1 1 auto',
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
  },
  count: {
    flex: 'none',
    color: 'var(--bui-fg-secondary)',
    fontVariantNumeric: 'tabular-nums',
  },
  chevron: {
    flex: 'none',
    display: 'flex',
    color: 'var(--bui-fg-secondary)',
  },
});

export type CustomizeHubSection = {
  id: CustomizeTabId;
  title: string;
  count?: RouteTabCount;
};

/**
 * Customize on a phone: one row per section, each opening the section's page,
 * in place of a tab strip that showed four of eight. Desktop keeps the tabs.
 * The address's query string (the installation scope) goes with each link.
 */
export function CustomizeHub({
  basePath,
  sections,
}: {
  basePath: string;
  sections: CustomizeHubSection[];
}) {
  const classes = useStyles();
  const { search } = useLocation();
  return (
    <ShellPage
      title="Customize"
      description="Manage what is behind your sessions."
    >
      {/* An explicit role: Safari drops list semantics from a
          `list-style: none` list. */}
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
      <ul role="list" aria-label="Customize sections" className={classes.list}>
        {sections.map(({ id, title, count }) => (
          <li key={id} className={classes.item}>
            <RouterLink
              to={{ pathname: `${basePath}/${id}`, search }}
              className={classes.row}
            >
              <span className={classes.icon} aria-hidden="true">
                {ICONS[id]}
              </span>
              <span className={classes.body}>
                <Text variant="body-medium" weight="bold">
                  {title}
                </Text>
                <Text variant="body-small" color="secondary">
                  {CUSTOMIZE_SECTION_DESCRIPTIONS[id]}
                </Text>
              </span>
              {typeof count === 'number' && (
                <Text variant="body-medium" className={classes.count}>
                  {count}
                </Text>
              )}
              <span className={classes.chevron} aria-hidden="true">
                <ChevronRightIcon />
              </span>
            </RouterLink>
          </li>
        ))}
      </ul>
    </ShellPage>
  );
}
