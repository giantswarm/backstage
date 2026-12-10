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
import type { SessionCost } from '../../lib/sessionCost';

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
  installation: 'gazelle',
};

const ESTIMATED: SessionCost = {
  kind: 'estimated',
  usd: 0.18,
  model: 'claude-sonnet-4-5',
  windowDays: 7,
  unpricedTokens: 0,
};
const REPORTED: SessionCost = { kind: 'reported', usd: 0.13 };

async function render(overrides: Partial<SessionContextPopoverProps> = {}) {
  await renderInTestApp(
    <SessionContextPopover {...baseProps} {...overrides} />,
  );
}

function chip() {
  return screen.getByRole('button', { name: /^Context window: / });
}

function pricedChip() {
  return screen.getByRole('button', { name: /^Session cost and context: / });
}

/** The opened popover's dialog, of a priced session. */
async function openPriced() {
  await userEvent.click(pricedChip());
  return screen.getByRole('dialog', { name: 'Session cost and context' });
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

    expect(chip()).toHaveAccessibleName('Context window: 12% used');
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

  it('leads the chip with the estimated cost of a priced session', async () => {
    publishConfig({ 'claude-*': 200000 });
    await render({ cost: ESTIMATED });

    expect(pricedChip()).toHaveAccessibleName(
      'Session cost and context: $0.18, context window 12% used',
    );
    expect(pricedChip()).toHaveTextContent(/^\$0\.1812%$/);

    const dialog = await openPriced();
    const row = within(dialog).getByText('Est. cost')
      .parentElement as HTMLElement;
    expect(within(row).getByText('$0.180')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "claude-sonnet-4-5's average cost per token on gazelle over the last 7 days, applied to this session's tokens in and out. An average can be low for short sessions that read little from cache.",
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText('Reported cost')).not.toBeInTheDocument();
    expect(within(dialog).getByText('Context used')).toBeInTheDocument();
  });

  it("shows the runtime's reported cost as such", async () => {
    publishConfig({ 'claude-*': 200000 });
    await render({ cost: REPORTED });

    expect(pricedChip()).toHaveTextContent(/^\$0\.1312%$/);

    const dialog = await openPriced();
    const row = within(dialog).getByText('Reported cost')
      .parentElement as HTMLElement;
    expect(within(row).getByText('$0.130')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "As the agent's runtime reported it for the session's turns.",
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText('Est. cost')).not.toBeInTheDocument();
  });

  it('shows the cost beside the model without a context reading', async () => {
    publishConfig({ 'claude-*': 200000 });
    await render({
      context: { tokens: 71338, perCall: false },
      cost: REPORTED,
    });

    expect(pricedChip()).toHaveAccessibleName(
      'Session cost and context: $0.13, context not reported, model claude-sonnet-4-5',
    );
    expect(pricedChip()).toHaveTextContent(/^\$0\.13claude-sonnet-4-5$/);

    const dialog = await openPriced();
    expect(within(dialog).getByText('Reported cost')).toBeInTheDocument();
    expect(within(dialog).getByText('Not reported')).toBeInTheDocument();
  });

  it('names a raw count once on a priced chip', async () => {
    publishConfig({ 'gpt-5': 400000 });
    await render({ cost: ESTIMATED });

    expect(pricedChip()).toHaveAccessibleName(
      'Session cost and context: $0.18, 24.0k tokens of context',
    );
  });

  it('names the tokens the estimate does not price', async () => {
    publishConfig({ 'claude-*': 200000 });
    await render({ cost: { ...ESTIMATED, unpricedTokens: 4200 } });

    const dialog = await openPriced();
    expect(dialog).toHaveTextContent(
      'The 4.2k other tokens, such as thinking, are not priced.',
    );
  });

  it('says a cost in another currency was converted from USD', async () => {
    setSignedInConfig(
      new ConfigReader({
        agentPlatform: {
          models: { contextWindows: { 'claude-*': 200000 } },
        },
        gs: {
          installations: {
            gazelle: { currency: { code: 'EUR', usdRate: 0.9 } },
          },
        },
      }),
    );
    await render({ cost: REPORTED });

    expect(pricedChip()).toHaveTextContent(/^€0\.1212%$/);
    const dialog = await openPriced();
    expect(dialog).toHaveTextContent(
      "As the agent's runtime reported it for the session's turns. Converted from USD at the configured rate.",
    );
  });

  it('shows the cost beside "Context n/a" with neither a reading nor a model', async () => {
    publishConfig({ 'claude-*': 200000 });
    await render({ model: undefined, context: undefined, cost: REPORTED });

    expect(pricedChip()).toHaveTextContent(/^\$0\.13Context n\/a$/);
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

  it('shows the model on the chip when a runtime reports only turn totals', async () => {
    // The claude Harness reports one bag per turn, summed over its calls: no
    // call's context. The chip stays, so the popover's model and counts stay
    // in reach and the chip does not come and go between turns.
    publishConfig({ 'claude-*': 200000 });
    await render({ context: { tokens: 71338, perCall: false } });

    expect(chip()).toHaveAccessibleName(
      'Context window: not reported, model claude-sonnet-4-5',
    );
    expect(chip()).toHaveTextContent(/^claude-sonnet-4-5$/);
    // A long name is cut with an ellipsis on the chip; the full name is
    // on hover and in the popover.
    expect(within(chip()).getByTitle('claude-sonnet-4-5')).toBeInTheDocument();

    const dialog = await open();

    const row = within(dialog).getByText('Context used')
      .parentElement as HTMLElement;
    expect(within(row).getByText('Not reported')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'This runtime reports usage per turn, not per model call, so the context in use is not known.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('claude-sonnet-4-5')).toBeInTheDocument();
    expect(within(dialog).getByText('15.6k / 2.6k')).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('img', { name: /Context/ }),
    ).not.toBeInTheDocument();
    expectNoCost(dialog);
  });

  it('shows the model before the first reading, without a reason', async () => {
    publishConfig({ 'claude-*': 200000 });
    await render({
      context: undefined,
      tokens: { total: 0, prompt: 0, completion: 0 },
      taskCount: 0,
    });

    expect(chip()).toHaveTextContent(/^claude-sonnet-4-5$/);

    const dialog = await open();

    expect(within(dialog).getByText('Not reported')).toBeInTheDocument();
    expect(
      within(dialog).queryByText(/reports usage per turn/),
    ).not.toBeInTheDocument();
  });

  it('names the model in the popover', async () => {
    publishConfig({ 'claude-*': 200000 });
    await render();

    const dialog = await open();
    const row = within(dialog).getByText('Model').parentElement as HTMLElement;
    expect(within(row).getByText('claude-sonnet-4-5')).toBeInTheDocument();
  });

  it('reads “Context n/a” with neither a reading nor a model', async () => {
    publishConfig({ 'claude-*': 200000 });
    await render({ model: undefined, context: undefined });

    expect(chip()).toHaveAccessibleName('Context window: not reported');
    expect(chip()).toHaveTextContent(/^Context n\/a$/);
    expect(within(await open()).queryByText('Model')).not.toBeInTheDocument();
  });

  it('shows no model row when the model is not known', async () => {
    publishConfig({ 'claude-*': 200000 });
    await render({ model: undefined });

    const dialog = await open();
    expect(within(dialog).queryByText('Model')).not.toBeInTheDocument();
  });
});
