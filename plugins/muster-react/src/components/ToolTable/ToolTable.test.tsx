import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ToolTable, ToolTableItem, toolTableItem } from './ToolTable';

function renderTable(items: ToolTableItem[], props = {}) {
  return render(
    <MemoryRouter>
      <ToolTable items={items} ariaLabel="Tools" {...props} />
    </MemoryRouter>,
  );
}

const staticItem = (
  name: string,
  rest: Partial<ToolTableItem> = {},
): ToolTableItem => ({
  key: name,
  name,
  mode: { kind: 'static' },
  ...rest,
});

describe('ToolTable', () => {
  it('renders one row per item', () => {
    renderTable([staticItem('core_ping'), staticItem('core_service_list')]);

    expect(screen.getByText('core_ping')).toBeInTheDocument();
    expect(screen.getByText('core_service_list')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('shows the empty text instead of an empty table', () => {
    renderTable([], { emptyText: 'Nothing here.' });

    expect(screen.getByText('Nothing here.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('renders markers from the annotations', () => {
    renderTable([
      staticItem('read', { annotations: { readOnlyHint: true } }),
      staticItem('write', { annotations: { destructiveHint: true } }),
    ]);

    // The effect vocabulary every tool list uses, not the hints' own words.
    expect(screen.getByText('Reads')).toBeInTheDocument();
    expect(screen.getByText('Changes things')).toBeInTheDocument();
    expect(screen.queryByText(/destructive/i)).not.toBeInTheDocument();
  });

  // A server that sends both hints means read-only: the MCP spec defines
  // `destructiveHint` only for tools that are not read-only.
  it('does not say a read-only tool changes things', () => {
    renderTable([
      staticItem('both', {
        annotations: { readOnlyHint: true, destructiveHint: true },
      }),
    ]);

    expect(screen.getByText('Reads')).toBeInTheDocument();
    expect(screen.queryByText('Changes things')).not.toBeInTheDocument();
  });

  // The marker column exists only when a row can fill it, so an unannotated
  // catalogue does not pay a gap down the middle of every row.
  it('drops the marker column when no row has a marker', () => {
    const { container } = renderTable([staticItem('a'), staticItem('b')]);
    const list = container.querySelector('[role="list"]') as HTMLElement;

    expect(list.style.getPropertyValue('--tool-table-columns')).toBe(
      'minmax(0, max-content) minmax(0, 1fr)',
    );
  });

  it('adds a marker column when some row has one', () => {
    const { container } = renderTable([
      staticItem('a'),
      staticItem('b', { annotations: { readOnlyHint: true } }),
    ]);
    const list = container.querySelector('[role="list"]') as HTMLElement;

    expect(list.style.getPropertyValue('--tool-table-columns')).toBe(
      'minmax(0, max-content) max-content minmax(0, 1fr)',
    );
  });

  // A row holding a button is still a row: a `role="list"` container whose
  // children are bare divs announces an empty list.
  it('keeps action rows as list items', () => {
    renderTable([
      staticItem('core_ping', {
        mode: { kind: 'action', onSelect: jest.fn() },
      }),
    ]);

    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(
      screen.getByRole('button', { name: 'core_ping' }),
    ).toBeInTheDocument();
  });

  // Inside a group the button is the control; a `listitem` around it would be
  // an orphan role with no list to belong to.
  it('does not wrap select rows in list items', () => {
    renderTable(
      [
        staticItem('core_ping', {
          mode: {
            kind: 'select',
            role: 'checkbox',
            checked: false,
            onToggle: jest.fn(),
          },
        }),
      ],
      { role: 'group' },
    );

    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.getByRole('group')).toBeInTheDocument();
  });

  // The full description is the row's tooltip, and on an interactive row it
  // also has to be the control's accessible description -- a title on the
  // wrapper would show on hover but say nothing to a screen reader.
  it('puts the description on the control when the row has one', () => {
    renderTable(
      [
        staticItem('core_ping', {
          description: 'Check that the aggregator answers.',
          mode: {
            kind: 'select',
            role: 'checkbox',
            checked: false,
            onToggle: jest.fn(),
          },
        }),
      ],
      { role: 'group' },
    );

    expect(screen.getByRole('checkbox', { name: 'core_ping' })).toHaveAttribute(
      'title',
      'Check that the aggregator answers.',
    );
  });

  describe('nameTooltip', () => {
    const shortened = (onToggle = jest.fn()) =>
      staticItem('dns_domain_ready', {
        nameTooltip: 'x_tcp-tools_dns_domain_ready',
        description: 'Whether a domain resolves.',
        mode: { kind: 'select', role: 'checkbox', checked: false, onToggle },
      });

    it('shows the exact name in a tooltip on keyboard focus, and describes the control with it', async () => {
      const user = userEvent.setup();
      renderTable([shortened()], { role: 'group' });
      const row = screen.getByRole('checkbox', { name: 'dns_domain_ready' });
      expect(row).toHaveTextContent('dns_domain_ready');
      expect(row).not.toHaveTextContent('x_tcp-tools');
      expect(row).not.toHaveAttribute('title');
      expect(row).toHaveAccessibleDescription(
        'x_tcp-tools_dns_domain_ready. Whether a domain resolves.',
      );
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

      await user.tab();
      expect(row).toHaveFocus();
      const tooltip = await screen.findByRole('tooltip');
      expect(tooltip).toHaveTextContent('x_tcp-tools_dns_domain_ready');
      expect(tooltip).toHaveTextContent('Whether a domain resolves.');

      await user.keyboard('{Escape}');
      await waitFor(() =>
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument(),
      );
    });

    it('shows it on hover, and still toggles on a press', async () => {
      const user = userEvent.setup();
      const onToggle = jest.fn();
      renderTable([shortened(onToggle)], { role: 'group' });
      const row = screen.getByRole('checkbox', { name: 'dns_domain_ready' });

      await user.hover(row);
      expect(await screen.findByRole('tooltip')).toHaveTextContent(
        'x_tcp-tools_dns_domain_ready',
      );
      await user.unhover(row);
      await waitFor(() =>
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument(),
      );

      await user.click(row);
      expect(onToggle).toHaveBeenCalledTimes(1);
    });

    it('does not open on a tap, which still toggles the row', async () => {
      const user = userEvent.setup();
      const onToggle = jest.fn();
      renderTable([shortened(onToggle)], { role: 'group' });
      const row = screen.getByRole('checkbox', { name: 'dns_domain_ready' });

      await user.pointer({ keys: '[TouchA]', target: row });
      expect(onToggle).toHaveBeenCalledTimes(1);
      // Longer than the hover delay a mouse waits.
      await new Promise(resolve => setTimeout(resolve, 600));
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    it('puts it on the link of a link row, by keyboard too', async () => {
      const user = userEvent.setup();
      renderTable([
        staticItem('get_pods', {
          nameTooltip: 'x_kubernetes_get_pods',
          description: 'List pods.',
          mode: { kind: 'link', href: '/tools/x_kubernetes_get_pods' },
        }),
      ]);
      const link = screen.getByRole('link', { name: 'get_pods' });
      expect(link).toHaveAccessibleDescription('x_kubernetes_get_pods');
      expect(screen.getByRole('listitem')).not.toHaveAttribute('title');
      expect(screen.getByText('List pods.')).toHaveAttribute(
        'title',
        'List pods.',
      );

      await user.tab();
      expect(link).toHaveFocus();
      expect(await screen.findByRole('tooltip')).toHaveTextContent(
        'x_kubernetes_get_pods',
      );
    });

    it('makes the name of a static row focusable for it', async () => {
      const user = userEvent.setup();
      renderTable([
        staticItem('get_pods', { nameTooltip: 'x_kubernetes_get_pods' }),
      ]);

      await user.tab();
      expect(screen.getByText('get_pods')).toHaveFocus();
      expect(await screen.findByRole('tooltip')).toHaveTextContent(
        'x_kubernetes_get_pods',
      );
    });
  });

  it('puts the description on the row when there is no control', () => {
    const { container } = renderTable([
      staticItem('core_ping', { description: 'Check it answers.' }),
    ]);

    expect(container.querySelector('[role="listitem"]')).toHaveAttribute(
      'title',
      'Check it answers.',
    );
  });

  // The narrow-container fallback is layout, which jsdom does not do, so this
  // guards the one part that can be checked here: that the rule is emitted at
  // all. Without it the description track collapses to nothing in a narrow
  // table -- no text and no ellipsis.
  it('emits a container query so narrow tables can stack', () => {
    const { container } = renderTable([
      staticItem('core_ping', { description: 'Check it answers.' }),
    ]);

    const css = [...document.querySelectorAll('style')]
      .map(style => style.textContent ?? '')
      .join('\n');

    expect(css).toContain('@container (max-width: 620px)');
    expect(
      (container.querySelector('[role="list"]') as HTMLElement).className,
    ).toBeTruthy();
  });

  it('links the name in link mode', () => {
    renderTable([
      staticItem('core_ping', {
        mode: { kind: 'link', href: '/tools?tool=core_ping' },
      }),
    ]);

    expect(screen.getByRole('link', { name: 'core_ping' })).toHaveAttribute(
      'href',
      '/tools?tool=core_ping',
    );
  });

  it('selects a tool when an action row is clicked', async () => {
    const onSelect = jest.fn();
    renderTable([
      staticItem('core_ping', { mode: { kind: 'action', onSelect } }),
    ]);

    await userEvent.click(screen.getByRole('button', { name: 'core_ping' }));

    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('exposes select rows as checkboxes and toggles them', async () => {
    const onToggle = jest.fn();
    renderTable(
      [
        staticItem('core_ping', {
          mode: { kind: 'select', role: 'checkbox', checked: false, onToggle },
        }),
      ],
      { role: 'group' },
    );

    const checkbox = screen.getByRole('checkbox', { name: 'core_ping' });
    expect(checkbox).not.toBeChecked();

    await userEvent.click(checkbox);

    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  // The star is a control of its own; nesting it inside the row button would
  // be invalid markup and would make one click do two things.
  it('keeps a trailing control outside the row button', async () => {
    const onSelect = jest.fn();
    const onStar = jest.fn();
    renderTable([
      staticItem('core_ping', {
        mode: { kind: 'action', onSelect },
        trailing: (
          <button type="button" onClick={onStar}>
            Favourite
          </button>
        ),
      }),
    ]);

    await userEvent.click(screen.getByRole('button', { name: 'Favourite' }));

    expect(onStar).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('uses ariaLabel when the name is not a plain string', () => {
    renderTable([
      {
        key: 'decorated',
        name: <em>core_ping</em>,
        ariaLabel: 'core_ping',
        mode: { kind: 'action', onSelect: jest.fn() },
      },
    ]);

    expect(
      screen.getByRole('button', { name: 'core_ping' }),
    ).toBeInTheDocument();
  });
});

describe('toolTableItem', () => {
  // The row truncates to its column and carries the whole text as its tooltip,
  // so it wants the long form; handing it muster's shortened `summary` would
  // cut the description twice.
  it('prefers the description over the summary', () => {
    const item = toolTableItem(
      { name: 'core_ping', summary: 'Short.', description: 'Long.' },
      { mode: { kind: 'static' } },
    );

    expect(item).toMatchObject({
      key: 'core_ping',
      name: 'core_ping',
      description: 'Long.',
    });
  });

  it('falls back to the summary', () => {
    const item = toolTableItem(
      { name: 'core_ping', summary: 'Short.' },
      { mode: { kind: 'static' } },
    );

    expect(item.description).toBe('Short.');
  });

  it('lets a caller override the displayed name', () => {
    const item = toolTableItem(
      { name: 'workflow_cluster_upgrade' },
      { mode: { kind: 'static' }, name: 'cluster_upgrade' },
    );

    expect(item.name).toBe('cluster_upgrade');
    expect(item.key).toBe('workflow_cluster_upgrade');
  });
});
