import { useState } from 'react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ToolSummary } from '@giantswarm/backstage-plugin-muster-react';

import type { ToolsetResolution } from '../../hooks/useToolsetResolution';
import type { ServerInfo } from '../../lib/toolset';
import { agentsRouteRef } from '../../routes';
import { ToolsetResolutionList } from './ToolsetResolutionList';

const SERVERS: ServerInfo[] = [
  {
    name: 'kubernetes',
    group: 'infrastructure',
    toolNamePrefix: 'x_kubernetes',
    oauth: false,
  },
  {
    name: 'github',
    group: 'registered',
    toolNamePrefix: 'x_github',
    oauth: false,
  },
];

function tool(name: string, extra: Partial<ToolSummary> = {}): ToolSummary {
  return { name, kind: 'tool', ...extra } as ToolSummary;
}

function serverTools(server: string, count: number): ToolSummary[] {
  return Array.from({ length: count }, (_, index) =>
    tool(`x_${server}_op_${String(index).padStart(2, '0')}`, { server }),
  );
}

function workflows(count: number): ToolSummary[] {
  return Array.from({ length: count }, (_, index) =>
    tool(`workflow_flux-step-${String(index).padStart(2, '0')}`, {
      kind: 'workflow',
    }),
  );
}

function resolved(tools: ToolSummary[]): ToolsetResolution {
  return {
    tools,
    unmatched: [],
    truncated: false,
    isLoading: false,
    status: 'resolved',
  };
}

async function renderList(resolution: ToolsetResolution) {
  return renderInTestApp(
    <ToolsetResolutionList resolution={resolution} servers={SERVERS} />,
    { mountedRoutes: { '/customize/agents': agentsRouteRef } },
  );
}

/** Under AUTO_EXPAND_MAX, so the list shows itself and hides the search. */
const SHORT = [
  tool('x_kubernetes_get_pods', { server: 'kubernetes' }),
  tool('x_kubernetes_get_nodes', { server: 'kubernetes' }),
];

/** A resolution big enough that nothing may render expanded. */
const BIG = [
  ...serverTools('kubernetes', 30),
  ...serverTools('github', 25),
  ...workflows(20),
];

describe('ToolsetResolutionList', () => {
  it('shows a short resolution outright, with no search to get in the way', async () => {
    await renderList(
      resolved([
        tool('x_kubernetes_get_pods', {
          server: 'kubernetes',
          annotations: { readOnlyHint: true },
        }),
        tool('workflow_incident-triage', { kind: 'workflow' }),
      ]),
    );

    expect(screen.getByText('get_pods')).toBeInTheDocument();
    expect(screen.getByText('workflow_incident-triage')).toBeInTheDocument();
    expect(screen.getByText('Reads')).toBeInTheDocument();
    expect(
      screen.queryByRole('searchbox', { name: 'Search the resolved tools' }),
    ).not.toBeInTheDocument();
  });

  it('names a connector’s tool without its prefix, the full name in a tooltip a keypress away', async () => {
    const user = userEvent.setup();
    await renderList(
      resolved([
        tool('x_kubernetes_get_pods', { server: 'kubernetes' }),
        tool('core_service_list', { kind: 'core' }),
      ]),
    );

    const name = screen.getByText('get_pods');
    expect(name).toHaveTextContent(/^get_pods$/);
    expect(name).toHaveAccessibleDescription('x_kubernetes_get_pods');
    // Not a connector's tool: shown as it is, with no tooltip to offer.
    expect(screen.getByText('core_service_list')).not.toHaveAttribute(
      'tabindex',
    );

    name.focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'x_kubernetes_get_pods',
    );
    await user.keyboard('{Escape}');
  });

  it('finds a tool by its full name in the search', async () => {
    const user = userEvent.setup();
    await renderList(resolved(BIG));

    await user.type(
      screen.getByRole('searchbox', { name: 'Search the resolved tools' }),
      'x_github_op_07',
    );
    expect(screen.getByText('op_07')).toHaveAccessibleDescription(
      'x_github_op_07',
    );
    expect(screen.queryByText('op_08')).not.toBeInTheDocument();
  });

  it('introduces the platform tools as information, not as a warning', async () => {
    await renderList(resolved([tool('core_service_list', { kind: 'core' })]));

    const intro = screen
      .getByText(/These are the Agent Platform's own tools/)
      .closest('[data-status]');
    expect(intro).toHaveAttribute('data-status', 'info');
  });

  it('opens a large resolution as its counts, with every tool row collapsed away', async () => {
    await renderList(resolved(BIG));

    // The inventory, not the tools.
    expect(
      screen.getByText('2 connectors · 55 tools · 20 workflows'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Infrastructure — 1 connector with 30 tools',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Registered connectors — 1 connector with 25 tools',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Workflows — 20 workflows' }),
    ).toBeInTheDocument();
    // Not one row of the 75.
    expect(screen.queryByText('op_00')).not.toBeInTheDocument();
    expect(screen.queryByText('workflow_flux-step-00')).not.toBeInTheDocument();
  });

  it('reaches a tool by opening the group and the server, a page of rows at a time', async () => {
    await renderList(resolved(BIG));
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', {
        name: 'Infrastructure — 1 connector with 30 tools',
      }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'kubernetes — 30 tools' }),
    );

    expect(screen.getByText('op_00')).toBeInTheDocument();
    expect(screen.getByText('20 tools shown, 10 more')).toBeInTheDocument();
    expect(screen.queryByText('op_29')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Show 10 more tools' }),
    );
    expect(screen.getByText('op_29')).toBeInTheDocument();
  });

  it('finds one tool by search, opening the sections it is in and reporting the matches', async () => {
    await renderList(resolved(BIG));
    const user = userEvent.setup();

    await user.type(
      screen.getByRole('searchbox', { name: 'Search the resolved tools' }),
      'github_op_07',
    );

    expect(await screen.findByText('op_07')).toBeInTheDocument();
    expect(
      screen.getByText('1 tool and 0 workflows match'),
    ).toBeInTheDocument();
    // The groups a match is not in are gone, not merely shut.
    expect(
      screen.queryByRole('button', { name: /^Infrastructure/ }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear the search' }));

    expect(screen.queryByText('op_07')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Infrastructure — 1 connector with 30 tools',
      }),
    ).toBeInTheDocument();
  });

  it('says so when a search matches nothing', async () => {
    await renderList(resolved(BIG));
    const user = userEvent.setup();

    await user.type(
      screen.getByRole('searchbox', { name: 'Search the resolved tools' }),
      'nothing-like-this',
    );

    expect(
      await screen.findByText('No tools match “nothing-like-this”.'),
    ).toBeInTheDocument();
  });

  it('groups a long workflow list by name prefix rather than listing it', async () => {
    await renderList(
      resolved([
        ...serverTools('kubernetes', 30),
        ...workflows(8),
        ...Array.from({ length: 6 }, (_, index) =>
          tool(`workflow_cert-manager-${index}`, { kind: 'workflow' }),
        ),
      ]),
    );
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: 'Workflows — 14 workflows' }),
    );

    expect(
      await screen.findByRole('button', {
        name: 'cert-manager — 6 workflows',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'flux-step — 8 workflows' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('workflow_cert-manager-0'),
    ).not.toBeInTheDocument();
  });

  it('keeps a typed query and its field when the resolution shrinks under the threshold', async () => {
    // The Tools step keeps this component mounted while the selection changes,
    // so a query typed against a large resolution outlives the switch to a
    // short one. Like every list (`isSearchableList`), the field stays while
    // the query narrows, so it can still be read and cleared.
    function Harness() {
      const [big, setBig] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setBig(false)}>
            shrink
          </button>
          <ToolsetResolutionList
            resolution={resolved(big ? BIG : SHORT)}
            servers={SERVERS}
          />
        </>
      );
    }
    await renderInTestApp(<Harness />, {
      mountedRoutes: { '/customize/agents': agentsRouteRef },
    });
    const user = userEvent.setup();

    const search = screen.getByRole('searchbox', {
      name: 'Search the resolved tools',
    });
    await user.type(search, 'op_07');
    // One of each connector's.
    expect(await screen.findAllByText('op_07')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'shrink' }));

    expect(
      screen.getByRole('searchbox', { name: 'Search the resolved tools' }),
    ).toHaveValue('op_07');
    expect(screen.getByText(/No tools match/)).toBeInTheDocument();

    // Cleared, the short list is read, not searched.
    await user.clear(
      screen.getByRole('searchbox', { name: 'Search the resolved tools' }),
    );
    expect(
      screen.queryByRole('searchbox', { name: 'Search the resolved tools' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('get_pods')).toBeInTheDocument();
  });

  it('drops a group the resolution emptied rather than heading an empty panel', async () => {
    // `github` is a registered server with no tool in this resolution, so
    // Registered connectors holds nothing and must not become a disclosure with
    // an empty summary.
    await renderList(resolved(serverTools('kubernetes', 30)));

    expect(
      screen.getByRole('button', {
        name: 'Infrastructure — 1 connector with 30 tools',
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Registered connectors/ }),
    ).not.toBeInTheDocument();
  });

  it('stops offering Show fewer once a search narrows a bucket back under one page', async () => {
    await renderList(resolved(serverTools('kubernetes', 45)));
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', {
        name: 'Infrastructure — 1 connector with 45 tools',
      }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'kubernetes — 45 tools' }),
    );
    await user.click(
      screen.getByRole('button', { name: 'Show 20 more tools' }),
    );
    expect(
      screen.getByRole('button', { name: 'Show fewer' }),
    ).toBeInTheDocument();

    // Narrow the bucket to fewer rows than one page: nothing is folded away
    // any more, so neither footer button has anything to do.
    await user.type(
      screen.getByRole('searchbox', { name: 'Search the resolved tools' }),
      'op_1',
    );

    expect(
      await screen.findByText('10 tools and 0 workflows match'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Show fewer' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Show \d+ more/ }),
    ).not.toBeInTheDocument();
  });

  it('names its accordion group, so it is distinguishable from the catalogue', async () => {
    // The Tools step renders this list beside the catalogue, whose triggers
    // carry the same names. Asserted here rather than assumed: the label has
    // to survive bui's AccordionGroup to be worth anything.
    await renderList(resolved(BIG));

    expect(
      screen.getByRole('group', { name: 'Resolved toolset' }),
    ).toBeInTheDocument();
  });

  // The sentence alone left the section looking stalled while `filter_tools`
  // worked through a large catalogue.
  it('says what it is waiting for and shows that it still is', async () => {
    await renderList({
      tools: [],
      unmatched: [],
      truncated: false,
      isLoading: true,
      status: 'loading',
    });

    expect(
      await screen.findByRole('progressbar', {
        name: 'Resolving the toolset…',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Resolving the toolset…')).toBeInTheDocument();
  });

  it('renders the non-resolution outcomes as their messages, never as an empty list', async () => {
    await renderList({
      tools: [],
      unmatched: [],
      truncated: false,
      isLoading: false,
      status: 'unknown-preset',
      error: 'unknown preset "reader"',
    });

    expect(
      screen.getByText(
        'The toolset names a preset this environment does not define',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('searchbox', { name: 'Search the resolved tools' }),
    ).not.toBeInTheDocument();
  });

  it('says the portal session ended, with Sign in again, when the portal refused the session token', async () => {
    await renderList({
      tools: [],
      unmatched: [],
      truncated: false,
      isLoading: false,
      status: 'error',
      error: 'Your portal session ended …',
      sessionEnded: true,
    });

    expect(screen.getByText('Your portal session ended')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sign in again' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Could not resolve the toolset'),
    ).not.toBeInTheDocument();
  });
});

it('names pending connectors instead of reporting an empty toolset', async () => {
  await renderList({ ...resolved([]), connecting: ['kubernetes'] });
  expect(screen.getByText('Connecting to connectors')).toBeInTheDocument();
  expect(
    screen.getByText(/kubernetes: connecting for your session/),
  ).toBeInTheDocument();
  expect(
    screen.queryByText('This toolset resolves to no tools for you right now.'),
  ).not.toBeInTheDocument();
});
