import type { Page } from '@playwright/test';
import {
  createAgentInWizard,
  deleteAgentInPortal,
  expect,
  startSessionOnReadyAgent,
  test,
} from './fixtures';
import { expectContextChipForTurn } from './sessionContext';

/**
 * A Harness carries no per-turn budget or turn cap: the wizard's runtime
 * picker, the review and the agent's status card show no limits for an agent
 * on the lab's Claude Code Harness (`claude`). What a turn used still shows:
 * the claude runtime reports a one-call turn's tokens on its final task
 * status with its cost, and the session's chip shows the reported cost.
 *
 * Needs the lab's `claude` Harness (agent-platform's coding agents) and a
 * working Anthropic key behind the lab's default model (`lab.defaultModel`); one short turn.
 */

test.describe.configure({ mode: 'serial' });

const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(4, 12);
const agentName = `E2E No Limits ${stamp}`;
const agentSlug = `e2e-no-limits-${stamp}`;
const prompt = 'Reply with exactly the single word PONG and nothing else.';

async function expectNoLimits(page: Page, where: string) {
  await expect(
    page.getByRole('group', { name: 'Limits' }),
    `${where} shows no Harness limits`,
  ).toHaveCount(0);
  await expect(
    page.getByText(/Budget per turn|Max steps per turn|No limits set/),
    `${where} names no per-turn limit`,
  ).toHaveCount(0);
}

test('a Claude Code agent shows no limits, and its turn what it used', async ({
  admin,
}) => {
  test.setTimeout(15 * 60_000);

  const detailPath = await createAgentInWizard(admin, agentName, agentSlug, {
    harness: /Harness claude\b/,
    onStep: async step => {
      await expectNoLimits(admin, `the wizard's ${step} step`);
    },
  });

  let failure: unknown;
  try {
    // The status card sits under the page's Technical details, which opens
    // by itself while the agent is not ready and follows a change of that
    // until it is toggled: opened until the card shows.
    const details = admin.getByRole('button', { name: 'Technical details' });
    const harnessLine = admin.getByText(
      /Runs on claude|Sessions run on claude/,
    );
    await expect(async () => {
      if ((await details.getAttribute('aria-expanded')) !== 'true') {
        await details.click();
      }
      await expect(harnessLine).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 60_000 });
    await expectNoLimits(admin, "the agent's status card");

    await startSessionOnReadyAgent(admin, prompt);
    await expect(
      admin.getByTestId('timeline-agent-message').filter({ hasText: 'PONG' }),
      "the agent's answer arrives on the timeline",
    ).toBeVisible({ timeout: 5 * 60_000 });
    await expect(
      admin.getByRole('button', { name: 'Send' }),
      'the composer offers Send again once the turn is over',
    ).toBeVisible({ timeout: 60_000 });

    // The claude runtime reports a turn total with its cost: the chip leads
    // with the reported cost, then the context when the turn was one call
    // (`numTurns` 1), the model's name otherwise. The popover lists the
    // turn's tokens in both.
    const { popover, reportedCost } = await expectContextChipForTurn(admin);
    expect(reportedCost, 'the claude runtime reports its cost').toBe(true);
    await expect(
      popover,
      "the claude turn's tokens, read off its final task status",
    ).toContainText(/Tokens in \/ out\s*[1-9]/);
  } catch (error) {
    failure = error;
  }

  try {
    await deleteAgentInPortal(admin, detailPath, agentSlug);
  } catch (cleanupError) {
    if (failure === undefined) {
      throw cleanupError;
    }
    if (failure instanceof Error) {
      failure.message += `\n\n[cleanup] deleting ${agentSlug} through the portal failed too — remove it by hand (\`kubectl -n kagent delete helmrelease ${agentSlug}\`): ${String(
        cleanupError,
      )}`;
    }
  }
  if (failure !== undefined) {
    throw failure;
  }
});
