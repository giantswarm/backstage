import type { Locator, Page } from '@playwright/test';
import {
  expect,
  expectClearOfBottomBar,
  expectNoHorizontalScroll,
  open,
  test,
} from './fixtures';

/**
 * The Agent Platform on a phone (375×812, touch; the `agentlab-mobile`
 * project): the bottom bar's five items and the Profile menu that holds the
 * rest (T22 D1), Customize's list of sections in place of its tab strip,
 * Usage's scrolling tab strip with an underline that stays under the selected
 * tab (T72), no sideways page scroll on the pages a person reads on a
 * phone, and a session page that survives being turned sideways and back.
 */

const bar = (page: Page) =>
  page.getByRole('navigation', { name: 'Main', exact: true });

test('the bottom bar holds New session · Sessions · Search · Customize · Profile, each reaching its page', async ({
  admin,
}) => {
  await open(admin, '/sessions');
  const nav = bar(admin);
  await expect(nav).toHaveClass(/agent-shell-mobile-bar/);
  // Profile's item carries the person's avatar (an initial) before its label.
  await expect(nav.getByRole('listitem')).toHaveText([
    'New session',
    'Sessions',
    'Search',
    'Customize',
    /Profile$/,
  ]);
  // The bar spans the bottom of the screen, its items tappable.
  const box = await nav.boundingBox();
  expect(box!.y + box!.height).toBeCloseTo(812, 0);
  for (const item of await nav.getByRole('listitem').all()) {
    const itemBox = await item.boundingBox();
    expect(itemBox!.height, 'a 44px touch target').toBeGreaterThanOrEqual(44);
  }

  await nav.getByRole('link', { name: 'Customize' }).click();
  await expect(admin).toHaveURL(/\/customize(\/agents)?$/);
  await expect(
    admin.getByRole('heading', { level: 1, name: 'Customize' }),
  ).toBeVisible();

  await nav.getByRole('link', { name: 'Sessions' }).click();
  await expect(admin).toHaveURL(/\/sessions$/);
  await expect(
    admin.getByRole('heading', { level: 1, name: 'Sessions' }),
  ).toBeVisible();

  // A phone's Search is a page in the content space, the bar still in view,
  // not the palette's full-screen overlay.
  await nav.getByRole('link', { name: 'Search' }).click();
  await expect(admin).toHaveURL(/\/find$/);
  await expect(
    admin.getByRole('combobox', { name: /^Search sessions, agents/ }),
  ).toBeVisible();
  await expect(admin.getByRole('dialog')).toHaveCount(0);
  await expect(nav).toBeVisible();

  await nav.getByRole('link', { name: 'New session' }).click();
  await expect(admin).toHaveURL(/\/$/);
  await expect(admin.getByRole('textbox', { name: 'Prompt' })).toBeVisible();
});

test('the Profile menu carries Usage and the Platform Portal on a phone', async ({
  admin,
}) => {
  await open(admin, '/sessions');
  await bar(admin)
    .getByRole('button', { name: 'Profile and settings' })
    .click();
  const menu = admin.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: 'Usage' })).toBeVisible();
  await expect(
    menu.getByRole('menuitem', { name: 'Platform Portal' }),
  ).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Usage' }).click();
  await expect(admin).toHaveURL(/\/usage/);
  await expect(
    admin.getByRole('heading', { level: 1, name: 'Usage' }),
  ).toBeVisible();
});

/**
 * The selected tab's underline sits under the selected tab: bui's active
 * indicator box spans the tab's own box, horizontally, wherever the strip is
 * scrolled.
 */
async function expectUnderlineUnderSelected(tablist: Locator, what: string) {
  await expect
    .poll(
      () =>
        tablist.evaluate(list => {
          const tabs = list.closest('.bui-Tabs') as HTMLElement | null;
          const selected = list.querySelector('[aria-selected="true"]');
          if (!tabs || !selected) {
            return 'no selected tab';
          }
          const style = getComputedStyle(tabs);
          const left = parseFloat(style.getPropertyValue('--active-tab-left'));
          const width = parseFloat(
            style.getPropertyValue('--active-tab-width'),
          );
          const tabsBox = tabs.getBoundingClientRect();
          const tabBox = selected.getBoundingClientRect();
          const offset = tabBox.left - tabsBox.left;
          return Math.abs(left - offset) <= 1 &&
            Math.abs(width - tabBox.width) <= 1
            ? 'under'
            : `indicator ${left}+${width}, tab ${offset}+${tabBox.width}`;
        }),
      { message: `${what}: the underline is under the selected tab` },
    )
    .toBe('under');
}

test('Customize lists its sections on a phone, each opening a page of its own with a way back', async ({
  admin,
}) => {
  await open(admin, '/customize');
  const main = admin.getByRole('main');
  await expect(main.getByRole('tablist')).toHaveCount(0);
  const list = main.getByRole('list', { name: 'Customize sections' });
  // Agents, Skills, Connectors, Models, Workflows and Network policies at
  // least; Workspaces and Toolchains where the lab runs their managers.
  const rows = list.getByRole('link');
  await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(6);
  for (const row of await rows.all()) {
    const box = await row.boundingBox();
    expect(box!.height, 'a 44px touch target').toBeGreaterThanOrEqual(44);
  }
  // A count once read, never "0" for what could not be read.
  await expect(list.getByRole('link', { name: /^Agents/ })).toHaveText(/\d+$/, {
    timeout: 60_000,
  });
  await expectNoHorizontalScroll(admin, 'Customize');

  await list.getByRole('link', { name: /^Workflows/ }).click();
  await expect(admin).toHaveURL(/\/customize\/workflows/);
  await expect(
    main.getByRole('heading', { level: 1, name: 'Workflows' }),
  ).toBeVisible();
  await expect(main.getByRole('tablist')).toHaveCount(0);
  await expectNoHorizontalScroll(admin, 'Customize · Workflows');

  await main.getByRole('link', { name: 'Back to Customize' }).click();
  await expect(admin).toHaveURL(/\/customize(\?.*)?$/);
  await expect(list).toBeVisible();

  for (const tab of [
    'agents',
    'skills',
    'connectors',
    'models',
    'workspaces',
  ]) {
    await open(admin, `/customize/${tab}`);
    await expectNoHorizontalScroll(admin, `Customize · ${tab}`);
  }
});

test('Usage’s tabs and pages fit a phone', async ({ admin }) => {
  await open(admin, '/usage');
  const tablist = admin.getByRole('main').getByRole('tablist').first();
  // The PO's order (T90), Connectors last.
  const names = ['Overview', 'Cost', 'Your sessions', 'Connectors'];
  await expect(tablist.getByRole('tab')).toHaveText(names);
  for (const name of names) {
    const tab = tablist.getByRole('tab', { name });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(tab).toBeInViewport({ ratio: 1 });
    await expectUnderlineUnderSelected(tablist, `Usage · ${name}`);
    await expectNoHorizontalScroll(admin, `Usage · ${name}`);
  }
});

test('an agent’s page fits a phone, its actions clear of the bar', async ({
  admin,
  labAgent,
}) => {
  await open(admin, labAgent.detailPath);
  await expect(
    admin.getByRole('heading', { level: 1, name: labAgent.name }),
  ).toBeVisible();
  await expectNoHorizontalScroll(admin, 'agent detail');
  const tablist = admin.getByRole('main').getByRole('tablist').first();
  for (const tab of await tablist.getByRole('tab').all()) {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expectNoHorizontalScroll(
      admin,
      `agent detail · ${await tab.innerText()}`,
    );
  }
  await expectClearOfBottomBar(
    admin,
    admin.getByRole('button', { name: 'Agent actions' }),
    'the agent’s ⋯ menu',
  );
});

test('the hosting pages and Sessions fit a phone', async ({ admin }) => {
  for (const path of [
    '/sessions',
    '/customize/models/hosting',
    '/customize/models/hosting/capacity',
    '/customize/models/hosting/cache',
    '/profile',
  ]) {
    await open(admin, path);
    await expect(admin.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(admin, path);
  }
});

/**
 * Turning the phone: the session page's compact header measured itself
 * synchronously in its ResizeObserver, and a rotation looped it ("ResizeObserver
 * loop completed with undelivered notifications"), which the dev server shows
 * as a crash. Sideways the bar gives way to the slim rail on the left.
 */
test('a session page survives turning the phone sideways and back', async ({
  admin,
}) => {
  await open(admin, '/sessions');
  const first = admin.locator('a[href^="/sessions/"]').first();
  test.skip((await first.count()) === 0, 'the lab has no session to open yet');
  await first.click();
  await expect(admin).toHaveURL(/\/sessions\/[^/]+\/[^/]+$/);
  await admin.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __rotationErrors: string[] }).__rotationErrors =
      seen;
    window.addEventListener('error', event => seen.push(event.message));
  });

  const portrait = admin.viewportSize()!;
  try {
    for (let turn = 0; turn < 3; turn++) {
      await admin.setViewportSize({
        width: portrait.height,
        height: portrait.width,
      });
      await expect(bar(admin)).not.toHaveClass(/agent-shell-mobile-bar/);
      await admin.setViewportSize(portrait);
      await expect(bar(admin)).toHaveClass(/agent-shell-mobile-bar/);
    }
    // Give a looping observer its frames to report.
    await admin.waitForTimeout(500);
  } finally {
    await admin.setViewportSize(portrait);
  }

  expect(
    await admin.evaluate(
      () =>
        (window as unknown as { __rotationErrors: string[] }).__rotationErrors,
    ),
  ).toEqual([]);
});
