import {
  mockContainerWidth,
  mockDesktopLayout,
  mockPhoneLayout,
  type MockedLayout,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { estimateCost } from '../../lib/costEstimate';
import { formatCount } from '@giantswarm/backstage-plugin-ui-react';
import { formatMoney, formatTokens, formatUsd } from '../../lib/formatNumbers';
import { describeActualCostByAgent } from '../../lib/modelCostCopy';
import { ByAgentTable } from './ByAgentTable';
import type { ByAgentRow } from './helpers';

const ROWS: ByAgentRow[] = [
  {
    id: 'a',
    agentName: 'Big spender',
    sessions: 5,
    turns: 19,
    inputTokens: 7_500_000,
    outputTokens: 28_800,
  },
  {
    id: 'b',
    agentName: 'Chatty',
    sessions: 9,
    turns: 40,
    inputTokens: 300_000,
    outputTokens: 3_600,
  },
  {
    id: 'c',
    agentName: 'Almost idle',
    sessions: 1,
    turns: 1,
    inputTokens: 60_000,
    outputTokens: 4_000,
  },
];

/** The agent column's cell text, top to bottom. */
function renderedOrder(): string[] {
  return screen
    .getAllByRole('rowheader')
    .map(cell => cell.textContent?.trim() ?? '');
}

describe('ByAgentTable', () => {
  it('opens sorted by input tokens, descending', () => {
    render(<ByAgentTable rows={ROWS} emptyMessage="none" />);

    expect(renderedOrder()).toEqual(['Big spender', 'Chatty', 'Almost idle']);
  });

  it('re-orders the rendered rows when a column is sorted', async () => {
    // The regression this exists for: `tableProps` already carries the sorted
    // rows, so passing `data` after spreading it silently reverted every sort
    // while the header's indicator still moved. Asserting the *order* of
    // rendered cells is what catches that; asserting the header exists does not.
    render(<ByAgentTable rows={ROWS} emptyMessage="none" />);

    await userEvent.click(
      screen.getByRole('columnheader', { name: /Sessions/ }),
    );

    expect(renderedOrder()).toEqual(['Almost idle', 'Big spender', 'Chatty']);
  });

  it('sorts by the agent name too', async () => {
    render(<ByAgentTable rows={ROWS} emptyMessage="none" />);

    await userEvent.click(screen.getByRole('columnheader', { name: /Agent/ }));

    expect(renderedOrder()).toEqual(['Almost idle', 'Big spender', 'Chatty']);
  });

  it('holds a skeleton, not an em dash, while the rate is in flight', () => {
    // The counts come from kagent and land well before the two Mimir rate
    // queries, so an em dash here read as "nothing could be priced" — a
    // finding — when the truth was only "not yet". This page works hard to
    // keep those two apart everywhere else.
    const { container } = render(
      <ByAgentTable rows={ROWS} emptyMessage="none" isRateLoading />,
    );

    expect(screen.queryByText('—')).toBeNull();
    expect(container.querySelectorAll('.bui-Skeleton').length).toBe(
      ROWS.length,
    );
  });

  it('shows the figure once the rate lands', () => {
    const { container } = render(
      <ByAgentTable
        rows={ROWS}
        emptyMessage="none"
        rates={{ blended: 3 / 1_000_000 }}
      />,
    );

    expect(container.querySelectorAll('.bui-Skeleton').length).toBe(0);
    // 7.5M input + 28.8k output at $3/1M.
    expect(screen.getByText('$22.59')).toBeInTheDocument();
  });

  it('names the rate window in words in the estimate’s note', () => {
    // The leak this guards: the PromQL duration read "priced at the last 7d
    // of gazelle's observed cost per token".
    render(
      <ByAgentTable
        rows={ROWS}
        emptyMessage="none"
        rates={{ blended: 3 / 1_000_000 }}
        rateWindowDays={7}
        installation="gazelle"
      />,
    );

    expect(
      screen.getByText(
        /priced at gazelle's average cost per token over the last 7 days/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/\b7d\b/)).not.toBeInTheDocument();
  });

  describe('with the actual cost', () => {
    it('shows each agent’s actual cost instead of the estimate', () => {
      render(
        <ByAgentTable
          rows={ROWS}
          emptyMessage="none"
          rates={{ blended: 3 / 1_000_000 }}
          actualCost={
            new Map([
              ['a', 4.2],
              ['b', 0.75],
            ])
          }
          actualCostNote={describeActualCostByAgent({
            days: 30,
            partial: true,
            converted: false,
          })}
        />,
      );

      expect(
        screen.getByRole('columnheader', { name: /^Cost/ }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('columnheader', { name: /Est\. cost/ }),
      ).toBeNull();
      expect(screen.getByText('$4.20')).toBeInTheDocument();
      expect(screen.getByText('$0.750')).toBeInTheDocument();
      // No priced call through it is not $0.
      expect(screen.getByText('N/A')).toBeInTheDocument();
      // The estimate's $22.59 for row a is not shown.
      expect(screen.queryByText('$22.59')).toBeNull();
      // The strip's caveats travel to the table too.
      expect(
        screen.getByText(
          /made as you in the last 30 days, in these sessions or not/,
        ),
      ).toHaveTextContent(/so these may be low/);
      expect(screen.queryByText(/Cost is estimated/)).toBeNull();
    });

    it('leads the estimate’s note with why there is no actual cost', () => {
      render(
        <ByAgentTable
          rows={ROWS}
          emptyMessage="none"
          rates={{ blended: 3 / 1_000_000 }}
          fallbackReason="No actual cost: the gateway on gazelle does not record who made each model call."
        />,
      );

      expect(
        screen.getByRole('columnheader', { name: /Est\. cost/ }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/^No actual cost: the gateway on gazelle/),
      ).toHaveTextContent(/Cost is estimated/);
    });

    it('says the estimate is a weekly average that can be low', () => {
      render(
        <ByAgentTable
          rows={ROWS}
          emptyMessage="none"
          rates={{ blended: 3 / 1_000_000 }}
          rateWindowDays={7}
          installation="gazelle"
        />,
      );

      expect(screen.getByText(/^Cost is estimated/)).toHaveTextContent(
        "Cost is estimated: your token counts priced at gazelle's average cost per token over the last 7 days — a blend across every model, not each agent's own. An average can be low for short sessions that read little from cache.",
      );
    });

    it('holds a skeleton while it is not known whether there is one', () => {
      const { container } = render(
        <ByAgentTable
          rows={ROWS}
          emptyMessage="none"
          rates={{ blended: 3 / 1_000_000 }}
          isActualCostLoading
        />,
      );

      expect(container.querySelectorAll('.bui-Skeleton').length).toBe(
        ROWS.length,
      );
      expect(screen.queryByText(/Cost is estimated/)).toBeNull();
    });
  });

  it('renders the empty message with no rows', () => {
    render(<ByAgentTable rows={[]} emptyMessage="kagent recorded no agent." />);

    expect(screen.getByText('kagent recorded no agent.')).toBeInTheDocument();
  });

  it('offers a Reported cost column only when some runtime reported one', () => {
    const { rerender } = render(
      <ByAgentTable rows={ROWS} emptyMessage="none" />,
    );

    // No runtime reported a cost: no column, rather than a column of
    // "Not reported" teaching the reader to ignore it.
    expect(
      screen.queryByRole('columnheader', { name: /Reported cost/ }),
    ).toBeNull();

    rerender(
      <ByAgentTable
        rows={[{ ...ROWS[0], costUsd: 1.23 }, ROWS[1], ROWS[2]]}
        emptyMessage="none"
      />,
    );

    expect(
      screen.getByRole('columnheader', { name: /Reported cost/ }),
    ).toBeInTheDocument();
    // What the runtime said, in USD; the rows whose runtime said nothing say so.
    expect(screen.getByText('$1.23')).toBeInTheDocument();
    expect(screen.getAllByText('Not reported')).toHaveLength(2);
  });

  it('shows the estimate in the installation currency, the reported cost in USD', () => {
    render(
      <ByAgentTable
        rows={[{ ...ROWS[0], costUsd: 1.23 }]}
        emptyMessage="none"
        rates={{ blended: 3 / 1_000_000 }}
        currency={{ code: 'EUR', usdRate: 0.5 }}
      />,
    );

    // 7_528_800 tokens × $3/M = $22.5864 → ×0.5 = €11.29 (O3: estimates
    // convert; the reported figure stays what the runtime said).
    expect(screen.getByText('€11.29')).toBeInTheDocument();
    expect(screen.getByText('$1.23')).toBeInTheDocument();
  });

  describe('at scale', () => {
    /** 300 agents, input tokens falling with the index so the ranking is known. */
    const MANY: ByAgentRow[] = Array.from({ length: 300 }, (_, i) => ({
      id: `agent-${i}`,
      agentName: `Agent ${String(i).padStart(3, '0')}`,
      sessions: 300 - i,
      turns: 300 - i,
      inputTokens: 1_000 * (300 - i),
      outputTokens: 10 * (300 - i),
    }));

    it('shows three agents with no reveal control and no pagination', () => {
      render(<ByAgentTable rows={ROWS} emptyMessage="none" />);

      expect(screen.getAllByRole('rowheader')).toHaveLength(3);
      expect(screen.queryByRole('button', { name: /^Show/ })).toBeNull();
      // bui's pagination footer carries a page-size select and a range label.
      expect(screen.queryByRole('combobox')).toBeNull();
      expect(screen.queryByText(/of 3/)).toBeNull();
    });

    it('renders the top 15 of 300 and offers the rest', async () => {
      // Shuffled input: the slice must come after the sort, so the first page
      // is the heaviest users whatever order the backend sent.
      render(<ByAgentTable rows={[...MANY].reverse()} emptyMessage="none" />);

      const order = renderedOrder();
      expect(order).toHaveLength(15);
      expect(order[0]).toBe('Agent 000');
      expect(order[14]).toBe('Agent 014');
      expect(screen.queryByRole('combobox')).toBeNull();
      expect(
        screen.getByRole('button', { name: 'Show all 300 agents' }),
      ).toBeVisible();
    });

    it('reveals every agent in one click', async () => {
      // 30 rather than 300: the same click, without mounting 300 rows of
      // data bars in jsdom.
      render(<ByAgentTable rows={MANY.slice(0, 30)} emptyMessage="none" />);

      await userEvent.click(
        screen.getByRole('button', { name: 'Show all 30 agents' }),
      );
      expect(renderedOrder()).toHaveLength(30);
      expect(screen.getByRole('button', { name: 'Show fewer' })).toBeVisible();
    });

    it('slices after a column sort, not before it', async () => {
      render(<ByAgentTable rows={MANY} emptyMessage="none" />);

      // Ascending by sessions: the quietest agents of all 300 come first.
      await userEvent.click(
        screen.getByRole('columnheader', { name: /Sessions/ }),
      );

      const order = renderedOrder();
      expect(order).toHaveLength(15);
      expect(order[0]).toBe('Agent 299');
    });
  });
});

// T22 B11: six or seven columns in 343px clipped every figure.
describe('ByAgentTable at phone width and in narrow cards', () => {
  let layout: MockedLayout;
  afterEach(() => layout.restore());

  const headers = () =>
    screen.getAllByRole('columnheader').map(cell => cell.textContent?.trim());
  const RATES = { input: 0.000001, output: 0.000002 };
  const list = () => screen.getByRole('list', { name: 'By agent' });
  const itemOf = (name: string) =>
    within(list()).getByText(name).closest('li') as HTMLElement;

  it('stacks a row per agent with every figure, the reported cost and its absence too', () => {
    layout = mockPhoneLayout();
    render(
      <ByAgentTable
        rows={[{ ...ROWS[0], costUsd: 3.25 }, ROWS[1]]}
        rates={RATES}
        emptyMessage="none"
      />,
    );

    expect(screen.queryByRole('grid')).toBeNull();
    const spender = itemOf('Big spender');
    expect(spender).toHaveTextContent('5 sessions');
    expect(spender).toHaveTextContent('19 turns');
    expect(spender).toHaveTextContent(
      `${formatTokens(7_500_000)} input tokens`,
    );
    expect(spender).toHaveTextContent(`${formatTokens(28_800)} output tokens`);
    expect(spender).toHaveTextContent('Est. cost $7.56');
    expect(spender).toHaveTextContent('$3.25 reported by its runtime');
    expect(itemOf('Chatty')).toHaveTextContent(
      'cost not reported by its runtime',
    );
  });

  it('names the actual cost as the cost', () => {
    layout = mockPhoneLayout();
    render(
      <ByAgentTable
        rows={ROWS}
        rates={RATES}
        actualCost={new Map([['a', 4.2]])}
        emptyMessage="none"
      />,
    );

    expect(itemOf('Big spender')).toHaveTextContent('Cost $4.20');
    expect(screen.queryByText(/reported by its runtime/)).toBeNull();
  });

  it('keeps every column, the reported one too, on a desktop', () => {
    layout = mockDesktopLayout();
    render(
      <ByAgentTable
        rows={[{ ...ROWS[0], costUsd: 3.25 }, ROWS[1]]}
        rates={RATES}
        emptyMessage="none"
      />,
    );

    expect(headers()).toEqual([
      'Agent',
      'Sessions',
      'Turns',
      'Input tokens',
      'Output tokens',
      'Est. cost',
      'Reported cost',
    ]);
    expect(screen.queryByText(/reported by its runtime/)).toBeNull();
  });

  it('names the turns and the reported cost under the agent in a card too narrow for every column, then stacks the rows', () => {
    layout = mockDesktopLayout();
    const container = mockContainerWidth(1000);
    try {
      render(
        <ByAgentTable
          rows={[{ ...ROWS[0], costUsd: 3.25 }, ROWS[1], ROWS[2]]}
          rates={RATES}
          emptyMessage="none"
        />,
      );
      expect(headers()).toContain('Turns');
      expect(headers()).toContain('Reported cost');
      expect(screen.queryByText(/19 turns/)).toBeNull();

      // Beside the side rail at 1024px: 670px for the table. The token
      // columns stay, whether or not a runtime reports a cost.
      act(() => container.setWidth(670));
      expect(headers()).toEqual([
        'Agent',
        'Sessions',
        'Input tokens',
        'Output tokens',
        'Est. cost',
      ]);
      expect(
        screen.getByText('19 turns · $3.25 reported by its runtime'),
      ).toBeVisible();
      expect(
        screen.getByText('40 turns · cost not reported by its runtime'),
      ).toBeVisible();
      expect(
        screen.getByText('1 turn · cost not reported by its runtime'),
      ).toBeVisible();

      // Beside the side rail at 768px: 414px.
      act(() => container.setWidth(414));
      expect(screen.queryByRole('grid')).toBeNull();
      expect(itemOf('Big spender')).toHaveTextContent('19 turns');
    } finally {
      container.restore();
    }
  });

  // Every value the full table shows for a row, as it shows them.
  const valuesOf = (row: ByAgentRow) => [
    row.agentName,
    formatCount(row.sessions),
    formatCount(row.turns),
    formatTokens(row.inputTokens),
    formatTokens(row.outputTokens),
    formatMoney(estimateCost(row.inputTokens, row.outputTokens, RATES)),
    row.costUsd === undefined ? /not reported/i : formatUsd(row.costUsd),
  ];
  const ALL_ROWS = [{ ...ROWS[0], costUsd: 3.25 }, ROWS[1], ROWS[2]];
  const expectEveryValue = (renderedOf: (row: ByAgentRow) => HTMLElement) => {
    for (const row of ALL_ROWS) {
      const rendered = renderedOf(row);
      for (const value of valuesOf(row)) {
        expect(rendered).toHaveTextContent(value, {
          normalizeWhitespace: true,
        });
      }
    }
  };

  it.each([
    ['full', 1000],
    ['narrow', 670],
  ])('keeps every value of a row on the row in the %s table', (_, width) => {
    layout = mockDesktopLayout();
    const container = mockContainerWidth(width);
    try {
      render(
        <ByAgentTable rows={ALL_ROWS} rates={RATES} emptyMessage="none" />,
      );
      expectEveryValue(row =>
        screen.getByRole('row', { name: new RegExp(row.agentName) }),
      );
    } finally {
      container.restore();
    }
  });

  it('keeps every value of a row on its stacked row in a card too narrow for the table', () => {
    layout = mockDesktopLayout();
    const container = mockContainerWidth(414);
    try {
      render(
        <ByAgentTable rows={ALL_ROWS} rates={RATES} emptyMessage="none" />,
      );
      expectEveryValue(row => itemOf(row.agentName));
    } finally {
      container.restore();
    }
  });

  it('keeps every value of a row on its stacked row at phone width', () => {
    layout = mockPhoneLayout();
    render(<ByAgentTable rows={ALL_ROWS} rates={RATES} emptyMessage="none" />);
    expectEveryValue(row => itemOf(row.agentName));
  });
});
