import { renderInTestApp } from '@backstage/frontend-test-utils';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfigReader } from '@backstage/config';
import {
  __resetSignedInConfigForTests,
  setSignedInConfig,
} from '@giantswarm/backstage-plugin-gs-react';

import {
  SessionContextPopover,
  SessionContextPopoverProps,
} from './SessionContextPopover';

function publishConfig(contextWindows?: Record<string, number>) {
  setSignedInConfig(
    new ConfigReader({
      ...(contextWindows && {
        agentPlatform: { models: { contextWindows } },
      }),
    }),
  );
}

const baseProps: SessionContextPopoverProps = {
  model: 'claude-sonnet-4-5',
  tokens: { total: 18200, prompt: 15600, completion: 2600, costUsd: 0.13 },
  context: { tokens: 24000, perCall: true },
  taskCount: 3,
};

async function render(overrides: Partial<SessionContextPopoverProps> = {}) {
  await renderInTestApp(
    <SessionContextPopover {...baseProps} {...overrides} />,
  );
}

function chip() {
  return screen.getByRole('button', { name: /^Context window: / });
}

/** The opened popover's dialog. */
async function open() {
  await userEvent.click(chip());
  return screen.getByRole('dialog', { name: 'Context window' });
}

/** No cost in any form: no label, no amount, no dash standing in for one. */
function expectNoCost(element: HTMLElement) {
  expect(element).not.toHaveTextContent(/cost/i);
  expect(element).not.toHaveTextContent(/[$€£]/);
  expect(element).not.toHaveTextContent(/[—–]/);
}

describe('SessionContextPopover', () => {
  beforeEach(() => __resetSignedInConfigForTests());

  it('shows only the share of a configured context window on the chip', async () => {
    publishConfig({ 'claude-*': 200000 });
    await render();

    expect(chip()).toHaveAccessibleName(
      'Context window: 12% of context window used',
    );
    expect(chip()).toHaveTextContent(/^12%$/);
    expectNoCost(chip());

    const dialog = await open();

    // 24k of the newest call against the 200k window.
    expect(within(dialog).getByText('Context used')).toBeInTheDocument();
    expect(
      within(dialog).getByText('24.0k of 200.0k · 12%'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('img', { name: 'Context 12% full' }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('15.6k / 2.6k')).toBeInTheDocument();
    expect(within(dialog).getByText('Turns')).toBeInTheDocument();
    expectNoCost(dialog);
  });

  it('shows no cost for a model without a price either', async () => {
    // A subscription (ChatGPT, say): no reported cost, no rate. The chip used
    // to read "–" for it.
    publishConfig({ 'gpt-5*': 400000 });
    await render({
      model: 'gpt-5.1-codex',
      tokens: { total: 18200, prompt: 15600, completion: 2600 },
      context: { tokens: 40000, perCall: true },
    });

    expect(chip()).toHaveTextContent(/^10%$/);
    expectNoCost(chip());
    expectNoCost(await open());
  });

  it('falls back to the raw token count when the window is unknown', async () => {
    publishConfig({ 'gpt-5': 400000 });
    await render();

    expect(chip()).toHaveAccessibleName(
      'Context window: 24.0k tokens of context',
    );
    expect(chip()).toHaveTextContent(/^24\.0k ctx$/);

    const dialog = await open();

    // The count without a share: claiming a percentage of an unknown window
    // would be invented precision.
    expect(within(dialog).getByText('24.0k tokens')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'No context window is configured for this model, so no share is shown.',
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('img', { name: /Context/ }),
    ).not.toBeInTheDocument();
    expectNoCost(dialog);
  });

  it('shows the raw count, not a capped share, above the configured window', async () => {
    // A model cannot be sent more than its window, so a count above the
    // configured one means the table is wrong.
    publishConfig({ 'claude-*': 200000 });
    await render({ context: { tokens: 969000, perCall: true } });

    expect(chip()).toHaveAccessibleName(
      'Context window: 969.0k tokens of context',
    );

    const dialog = await open();

    expect(within(dialog).getByText('969.0k tokens')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'Above the 200.0k context window configured for this model: the setting may be too small, or the turn ran on another model.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/%/)).not.toBeInTheDocument();
  });

  it('renders nothing when a runtime reports only turn totals', async () => {
    // The claude Harness reports one bag per turn, summed over its calls: no
    // context to show, and the chip has nothing else to say.
    publishConfig({ 'claude-*': 200000 });
    await render({ context: { tokens: 71338, perCall: false } });

    expect(
      screen.queryByRole('button', { name: /Context window/ }),
    ).not.toBeInTheDocument();
  });

  it('renders nothing before the first reading', async () => {
    publishConfig({ 'claude-*': 200000 });
    await render({ context: undefined });

    expect(
      screen.queryByRole('button', { name: /Context window/ }),
    ).not.toBeInTheDocument();
  });
});
