import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';

/**
 * A usage bag as kagent records it, under `kagent.dev/a2a/usage`,
 * `adk_usage_metadata` and alike.
 */
type UsageBag = {
  totalTokenCount?: number;
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  numTurns?: number;
  costUsd?: number;
};

/** The A2A extension kagent reports a task's token usage through. */
const USAGE_EXTENSION_URI = 'https://kagent.dev/extensions/usage/v1';

/** A task's usage extension payload, as kagent records it. */
type TaskTotal = { totalTokens?: number };

/**
 * The usage bags anywhere in `value`, those that count tokens. A task total
 * (`USAGE_EXTENSION_URI`) is a bag only when the turn has no per-message bag,
 * as the portal reads it, and measures no call.
 */
function usageBags(value: unknown): UsageBag[] {
  const totals: TaskTotal[] = [];
  const bags = messageBags(value, [], totals);
  if (bags.length > 0) {
    return bags;
  }
  return totals
    .filter(total => (total.totalTokens ?? 0) > 0)
    .map(total => ({ totalTokenCount: total.totalTokens, numTurns: 0 }));
}

function messageBags(
  value: unknown,
  into: UsageBag[],
  totals: TaskTotal[],
): UsageBag[] {
  if (Array.isArray(value)) {
    value.forEach(item => messageBags(item, into, totals));
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key === USAGE_EXTENSION_URI && item && typeof item === 'object') {
        totals.push(item as TaskTotal);
      } else if (
        /(^|_)usage_metadata$|^kagent\.dev\/a2a\/usage$/.test(key) &&
        item &&
        typeof item === 'object'
      ) {
        const bag = item as UsageBag;
        const tokens =
          bag.totalTokenCount ??
          (bag.promptTokenCount ?? 0) + (bag.candidatesTokenCount ?? 0);
        if (tokens > 0) {
          into.push(bag);
        }
      } else {
        messageBags(item, into, totals);
      }
    }
  }
  return into;
}

/**
 * Whether a bag is one model call's, as the portal reads it
 * (`readUsageReport`): a bag without `numTurns` or `costUsd` is ADK's per-call
 * bag, and a turn total (the claude Harness, omp) is one call's only with
 * `numTurns` exactly 1.
 */
function isOneCall(bag: UsageBag): boolean {
  return (!('numTurns' in bag) && !('costUsd' in bag)) || bag.numTurns === 1;
}

/**
 * The open session's newest turn's usage bags, once they have landed, read
 * from the conversation the page itself reads.
 *
 * Reloads the page and reads its first read of the session's tasks, until
 * the newest turn counts tokens: the usage rides on the turn's final status,
 * which can land after the composer offers Send again.
 */
async function settledUsage(page: Page, timeout: number): Promise<UsageBag[]> {
  const sessionId = new URL(page.url()).pathname.split('/').pop();
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const read = page.waitForResponse(
      r =>
        r.ok() &&
        new URL(r.url()).pathname.endsWith(
          `/kagent/sessions/${sessionId}/tasks`,
        ),
      { timeout: Math.max(1_000, deadline - Date.now()) },
    );
    await page.reload();
    const body = (await (await read).json()) as { tasks?: unknown[] };
    const bags = usageBags(body.tasks?.[body.tasks.length - 1]);
    if (bags.length > 0) {
      return bags;
    }
    await page.waitForTimeout(3_000);
  }
  throw new Error(
    `The newest turn of session ${sessionId} counted no tokens within ${timeout} ms.`,
  );
}

/**
 * After a finished turn: the composer's chip shows the context when the turn
 * reported one call's, and the model's name otherwise: a runtime that reports
 * a turn total (`numTurns`, as the claude Harness and omp do) has one only
 * when the total is one call's (`numTurns` 1).
 *
 * A cost shows only where it is real: a turn that reported its cost
 * (`costUsd`) puts it on the chip and in the popover as the Reported cost.
 * Otherwise the only cost that may show is an estimate at the price of the
 * session's own model, which the lab's gateway may or may not have; never a
 * placeholder. None of these agents runs on a subscription. Opens the popover
 * and returns it, with whether the turn was one call and reported a cost.
 */
export async function expectContextChipForTurn(
  page: Page,
  timeout = 60_000,
): Promise<{ oneCall: boolean; reportedCost: boolean; popover: Locator }> {
  const bags = await settledUsage(page, timeout);
  // One bag that is no call's makes the whole turn's reading a total.
  const oneCall = bags.every(isOneCall);
  // A cost counts as the session's only when every report carried one above
  // zero: a delegated agent on another runtime may report none.
  const reportedCost =
    bags.length > 0 &&
    bags.every(bag => typeof bag.costUsd === 'number' && bag.costUsd > 0);
  const dock = page.getByTestId('session-dock');
  const chip = dock.getByRole('button', {
    name: /^(Context window|Session cost and context): /,
  });
  const notReported = /(Context window: |context )not reported/;
  if (oneCall) {
    await expect(
      chip,
      'the turn reported one call’s context, so the chip shows it',
    ).not.toHaveAccessibleName(notReported, { timeout: 10_000 });
  } else {
    await expect(
      chip,
      'the turn reported no call’s context, so the chip names the model',
    ).toHaveAccessibleName(
      /(Context window: |context )not reported, model \S/,
      { timeout: 10_000 },
    );
  }
  if (reportedCost) {
    await expect(
      chip,
      'the turn reported its cost, so the chip leads with it',
    ).toHaveAccessibleName(
      // A price tag's format: cents, or `<$0.01` under a cent.
      /^Session cost and context: (<\$0\.01|\$\d[\d,]*(\.\d\d)?), /,
    );
  }
  await expect(dock, 'no dash stands in for a cost').not.toContainText(/[—–]/);
  // An estimate arrives with the rate queries: let them land before the
  // chip's name says whether the session is priced.
  await page
    .waitForLoadState('networkidle', { timeout: 10_000 })
    .catch(() => undefined);
  await chip.click();
  const popover = page.getByRole('dialog', {
    name: /^(Session cost and context|Context window)$/,
  });
  await expect(popover).toBeVisible();
  const priced = /^Session cost and context: /.test(
    (await chip.getAttribute('aria-label')) ?? '',
  );
  if (reportedCost) {
    await expect(popover).toContainText(/Reported cost\s*(<\$0\.01|\$\d)/);
  } else {
    await expect(
      popover,
      'a turn that reported no cost shows none as reported',
    ).not.toContainText('Reported cost');
    if (priced) {
      await expect(
        popover,
        "a cost without a reported one is an estimate at the model's own price",
      ).toContainText(
        /Est\. cost\s*(<\$0\.01|\$\d)[\s\S]*average cost per token/,
      );
    } else {
      await expect(popover).not.toContainText(/cost|\$\d/i);
    }
  }
  return { oneCall, reportedCost, popover };
}
