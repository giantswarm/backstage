/*
 * Every Agent Platform and muster page of the shell, in any of fixture
 * mode's scenarios, with the states that broke layouts before: the Sort picker of
 * the Agents tab (giantswarm/backstage#3513) and the New session dialog with
 * toolchains picked (giantswarm/backstage#3498).
 *
 *   node .agents/skills/layout-check/layout-check.mjs --spec .agents/skills/layout-check/specs/agent-platform.mjs
 *
 * A page whose record or picker a scenario lacks (nothing to open in
 * `empty`, `loading` or `error`) is skipped, not failed.
 */
import { readFileSync } from 'node:fs';

/**
 * The segment that starts an organization connector's address, read from
 * its one definition in muster-react (`lib/connectorAddress.ts`), which
 * this module, run by Node, cannot import.
 */
const ORGANIZATION_CONNECTOR_SEGMENT = (() => {
  const source = readFileSync(
    new URL(
      '../../../../plugins/muster-react/src/lib/connectorAddress.ts',
      import.meta.url,
    ),
    'utf8',
  );
  const match = /export const ORGANIZATION_CONNECTOR_SEGMENT = '([^']+)'/.exec(
    source,
  );
  if (!match) {
    throw new Error('ORGANIZATION_CONNECTOR_SEGMENT not found in muster');
  }
  return match[1];
})();

/**
 * The path of the item the index of seeded states lists with a note that
 * contains `shows`: the base data set's, read from docs/fixtures-index.md,
 * which `yarn fixtures index` writes from the data set this module, run by
 * Node, cannot import.
 */
const indexedPath = shows => indexedItem(shows).path;

/**
 * The name and path of the first item the index of seeded states lists with
 * a note that contains `shows` and a path that contains `within`.
 */
const indexedItem = (shows, within = '') => {
  const index = readFileSync(
    new URL('../../../../docs/fixtures-index.md', import.meta.url),
    'utf8',
  );
  const item = index
    .split('\n')
    .filter(line => line.startsWith('| ') && line.includes(shows))
    .map(line => ({
      name: line.split('|')[1].trim(),
      path: /`([^`]+)`\s*\|\s*$/.exec(line)?.[1],
    }))
    .find(({ path }) => path?.includes(within));
  if (!item) {
    throw new Error(`docs/fixtures-index.md lists nothing that shows "${shows}"`);
  }
  return item;
};

/**
 * Opens the agent page at `path()`. Base only: the index lists the base data
 * set's.
 */
const openAgent = path => async ({ page, scenario, skip }) => {
  if (scenario !== 'base') skip("the agent is the base data set's");
  await page.goto(new URL(path(), page.url()).href);
};

/**
 * Opens Make public… in the agent page's actions menu, and waits for the
 * dry run's `answer`.
 */
const moveDialog = answer => ({
  name: 'move dialog',
  run: async ({ page, skip }) => {
    const menu = page.getByRole('button', { name: 'Agent actions' });
    if (!(await shows(menu, 15000))) skip('no actions menu');
    await menu.click();
    const move = page.getByRole('menuitem', { name: /^Make public/ });
    if (!(await shows(move))) skip('no Make public offered');
    await move.click();
    await page.getByRole('dialog').getByText(answer).first().waitFor();
  },
});

/** The note of the organization whose admin the person is, in the index. */
const ADMIN_ORGANIZATION = 'Ready, you its admin: Delete organization';

/** Whether `locator` shows up within `ms`. */
const shows = (locator, ms = 5000) =>
  locator
    .first()
    .waitFor({ timeout: ms })
    .then(
      () => true,
      () => false,
    );

/**
 * Opens the first record of the list the page shows: its link under
 * `prefix`, or the first row of its table. `suffix` goes after the record's
 * path (a tab, `/edit`).
 */
const openFirst =
  (prefix, suffix = '') =>
  async ({ page, skip }) => {
    const href = await page.evaluate(
      p =>
        [...document.querySelectorAll('a[href]')]
          .map(a => a.getAttribute('href'))
          .find(
            h =>
              h.startsWith(p) &&
              h.length > p.length &&
              !/\/new(\/|$)/.test(h.slice(p.length - 1)),
          ),
      prefix,
    );
    if (href) {
      await page.goto(new URL(href.split('?')[0] + suffix, page.url()).href);
      return;
    }
    const rows = page.locator('tbody [role=row]');
    if (!(await shows(rows))) {
      skip(`no record under ${prefix} to open`);
    }
    const before = page.url();
    await rows.first().click();
    await page.waitForURL(url => url.href !== before);
    if (suffix) {
      await page.goto(new URL(page.url().split('?')[0] + suffix).href);
    }
  };

/** A record's page and its tabs, each reached through the list. */
const record = (name, list, prefix, tabs) =>
  tabs.map(tab => ({
    name: `${name}${tab ? ` ${tab}` : ''}`,
    path: list,
    setup: openFirst(prefix, tab),
  }));

/** Picks each value of the Agents tab's Sort picker in turn. */
const sortBy = value => ({
  name: `Sort: ${value}`,
  run: async ({ page, skip }) => {
    const sort = page.locator('button[aria-label="Sort agents"]');
    if (!(await shows(sort))) skip('no Sort picker: no agents listed');
    await sort.click();
    await page.getByRole('option', { name: value, exact: true }).click();
  },
});

/**
 * New agent's Owner picked, and its Visibility where `visibility` is given:
 * Public on an owner with a public model, or the held Public of one
 * without.
 */
const newAgentOwner = (owner, visibility) => ({
  name: `Owner: ${owner}${visibility ? `, ${visibility}` : ''}`,
  run: async ({ page, skip }) => {
    const picker = page.getByRole('button', { name: /Owner$/ });
    if (!(await shows(picker))) skip('no Owner dropdown');
    await picker.click();
    const option = page.getByRole('option', { name: owner, exact: true });
    if (!(await shows(option))) skip(`no owner ${owner}`);
    await option.click();
    if (visibility) {
      const radio = page.getByRole('radio', { name: new RegExp(`^${visibility}`) });
      if (!(await shows(radio)) || (await radio.isDisabled())) {
        skip(`no ${visibility} for ${owner}`);
      }
      // The input is visually hidden: its label takes the click.
      await radio.locator('xpath=ancestor::label').click();
      await page
        .getByRole('radio', { name: new RegExp(`^${visibility}`), checked: true })
        .waitFor();
    }
  },
});

/** The agent page's Update all skills to latest… dialog. */
const updateSkillsDialog = page =>
  page.getByRole('dialog', { name: /^Update all skills of / });

/** Opens Update all skills to latest… from the agent page's Agent actions. */
const openUpdateSkills = async ({ page, skip }) => {
  const actions = page.getByRole('button', { name: 'Agent actions' });
  if (!(await shows(actions))) skip('no Agent actions');
  await actions.click();
  const item = page.getByRole('menuitem', {
    name: 'Update all skills to latest…',
  });
  if (!(await shows(item))) skip('Update all skills to latest… is not offered');
  await item.click();
  await updateSkillsDialog(page).waitFor();
};

/** Turns on every column of the Platform section's clusters list. */
const everyColumn = noun => ({
  name: 'every column',
  run: async ({ page, skip }) => {
    const button = page.locator('button[aria-label="Columns"]');
    if (!(await shows(button))) skip(`no column picker: no ${noun} listed, or phone width`);
    await button.click();
    const group = page.getByRole('group', { name: 'Columns' });
    await group.waitFor();
    // The inputs sit under bui's drawn box: check them, not click them.
    for (const box of await group.getByRole('checkbox').all()) {
      if (!(await box.isChecked()) && !(await box.isDisabled())) {
        await box.check({ force: true });
      }
    }
    await page.keyboard.press('Escape');
    const headers = page.getByRole('columnheader');
    if ((await headers.count()) !== (await group.getByRole('checkbox').count())) {
      throw new Error('the column picker did not show every column');
    }
  },
});

const everyClusterColumn = everyColumn('clusters');

/**
 * The Apps list narrowed by its Status dropdown to the failed apps, then the
 * dropdown left open: the filter bar's widest state.
 */
/** An app page's Technical details, open. */
const openTechnicalDetails = {
  name: 'technical details open',
  // The fold-out's trigger grows by its open padding, as on every page
  // that has one (ui-react's TechnicalDetailsFoldOut).
  shift: false,
  run: async ({ page, skip }) => {
    const toggle = page.getByRole('button', { name: 'Technical details' });
    if (!(await shows(toggle))) skip('no app in this data set');
    await toggle.click();
  },
};

const failedApps = {
  name: 'filtered: failed',
  // The dropdowns narrow to the values left, so the filter bar reflows.
  shift: false,
  run: async ({ page, skip }) => {
    const trigger = page.getByRole('button', { name: /Filter by status$/ });
    if (!(await shows(trigger))) skip('no filter bar: too few apps listed');
    await trigger.click();
    await page.getByRole('option', { name: /^Failed/ }).click();
    await page.keyboard.press('Escape');
  },
};

/**
 * Waits for an entity's Deployments tab to have its answer: where an
 * environment fails (`kubernetes-partial`, `kubernetes-error`), the reads
 * are tried again for a few seconds, longer than the check's quiet window.
 * Not in `loading`, where no answer comes.
 */
const deploymentsRead = async ({ page, scenario }) => {
  if (scenario === 'loading') return;
  await page
    .getByText('Reading deployments…')
    .first()
    .waitFor({ state: 'hidden', timeout: 15000 })
    .catch(() => undefined);
};

/** The Configuration step's editor of the values: the Schema tab has others. */
const valuesEditor = page =>
  page.getByRole('textbox', { name: 'Values', exact: true });

/** A wizard footer's button, by its exact name. */
const footerButton = (page, name) =>
  page.locator('footer').getByRole('button', { name, exact: true }).first();

/**
 * Next in the Deploy app wizard, to the step at that address. Pressed until it
 * leads there: while the versions or the cluster are still read, a press only
 * marks what is missing.
 */
const nextTo = async (page, step) => {
  for (let tries = 0; tries < 15; tries++) {
    await footerButton(page, 'Next').press('Enter');
    const isThere = await page
      .waitForURL(url => url.pathname.endsWith(`/deploy/${step}`), { timeout: 1500 })
      .then(() => true, () => false);
    if (isThere) return;
  }
  throw new Error(`Next did not lead to ${step}`);
};

/**
 * Opens a cluster's page from the Platform section's list, at any width: the
 * first ready workload cluster, the first management cluster (in `org-giantswarm`) or
 * the first one being deleted, by its row's link and text.
 */
const openCluster = kind => async ({ page, skip }) => {
  // Table rows, or on a phone the stacked list's items.
  const rows = page.locator('tbody [role=row], li:has(a[href^="/platform/clusters/"])');
  if (!(await shows(rows))) skip('no clusters listed');
  // Management clusters are named after their environment and can sort past
  // the first page: the search finds them by their organization.
  const search = page.getByRole('searchbox', { name: 'Search clusters' });
  if (kind === 'management' && (await shows(search, 2000))) {
    await search.fill('giantswarm');
  }
  // Environments answer one by one: wait until a row of the kind is listed.
  const handle = await page
    .waitForFunction(want => {
    for (const row of document.querySelectorAll('tbody [role=row], li')) {
      const href = row
        .querySelector('a[href^="/platform/clusters/"]')
        ?.getAttribute('href');
      if (!href) continue;
      const text = row.textContent ?? '';
      const management = href.includes('/org-giantswarm/');
      if (
        (want === 'management' && management) ||
        (want === 'deleting' && text.includes('Deleting')) ||
        (want === 'workload' && !management && text.includes('Ready'))
      ) {
        return href;
      }
    }
    return undefined;
  }, kind, { timeout: 15000 })
    .catch(() => undefined);
  const href = handle ? await handle.jsonValue() : undefined;
  if (!href) skip(`no ${kind} cluster on the list's first page`);
  await page.goto(new URL(href, page.url()).href);
};

/** Turns on the RBAC tab's "Show system subjects" switch. */
const rbacSystemSubjects = {
  name: 'system subjects',
  run: async ({ page, skip }) => {
    const label = page.getByText(/^Show system subjects \(\d+\)$/);
    if (!(await shows(label))) skip('no subjects read');
    // The input sits under bui's drawn switch: press its label.
    await label.click();
  },
};

/**
 * Types a search into the RBAC tab's search field. The first text in the
 * field brings bui's clear button, which takes 32px of the input inside the
 * field's unchanged box: `shift: false` for that state.
 */
const rbacSearch = (name, query, { first = false } = {}) => ({
  name,
  ...(first && { shift: false }),
  run: async ({ page, skip }) => {
    const field = page.getByRole('searchbox', {
      name: 'Search subjects, roles and bindings',
    });
    if (!(await shows(field)) || (await field.isDisabled())) {
      skip('no subjects read');
    }
    await field.fill(query);
  },
});

/** Opens the RBAC tab's first subject to its bindings. */
const rbacFirstBindings = {
  name: 'first subject opened',
  run: async ({ page, skip }) => {
    // In the table's rows, or on a phone the stacked list's.
    const toggle = page
      .locator(
        'tbody button[aria-expanded="false"], ul[aria-label="Subjects"] button[aria-expanded="false"]',
      )
      .first();
    if (!(await shows(toggle))) skip('no subject to open');
    await toggle.click();
  },
};

/** Selects the Gateways tab's second Gateway, by its name's button. */
const gatewaysSecond = {
  name: 'another gateway selected',
  run: async ({ page, skip }) => {
    // The Gateways table's rows, or on a phone the stacked list's; the
    // rail has pressed buttons of its own.
    const second = page
      .locator(
        'table button[aria-pressed="false"], ul[aria-label="Gateways"] button[aria-pressed="false"]',
      )
      .first();
    if (!(await shows(second))) skip('no second gateway');
    await second.click();
  },
};

/**
 * Types into the Gateways tab's finder. The first text in the field brings
 * bui's clear button: `shift: false` for that state, as on the RBAC tab.
 */
const gatewaysSearch = (name, query, { first = false } = {}) => ({
  name,
  ...(first && { shift: false }),
  run: async ({ page, skip }) => {
    const field = page.getByRole('searchbox', {
      name: 'Find a gateway by hostname, route or policy',
    });
    if (!(await shows(field)) || (await field.isDisabled())) {
      skip('no gateways read');
    }
    await field.fill(query);
  },
});

/**
 * Opens a tab of a ready workload cluster's page, by its tab. In `loading`
 * and `error` no cluster is listed, and a cluster's page shows its own state:
 * the tab's address of a base cluster, read in the scenario, measures that
 * state there.
 */
const openClusterTab = (path, tab) => async step => {
  const { page, scenario } = step;
  if (scenario === 'loading' || scenario === 'error') {
    await page.goto(new URL('/platform/clusters?fixtures=base', page.url()).href);
    await openCluster('workload')({
      ...step,
      page: {
        ...page,
        locator: page.locator.bind(page),
        getByRole: page.getByRole.bind(page),
        waitForFunction: page.waitForFunction.bind(page),
        url: page.url.bind(page),
        goto: async url => {
          const target = new URL(url);
          target.pathname = `${target.pathname}/${path}`;
          target.searchParams.set('fixtures', scenario);
          await page.goto(target.href);
        },
      },
    });
    return;
  }
  await openCluster('workload')(step);
  await page.getByRole('tab', { name: tab }).click();
};

/**
 * Opens the Node pools tab of a ready workload cluster with a pool of the
 * kind wanted, and selects that pool: the clusters on the list, in turn, until
 * one has such a pool (for `azure`, a pool of an Azure VM size). Up to twelve
 * clusters, then the scenario is skipped.
 */
const openNodePool = want => async ({ page, skip }) => {
  const rows = page.locator('tbody [role=row], li:has(a[href^="/platform/clusters/"])');
  if (!(await shows(rows))) skip('no clusters listed');
  // The Azure cluster can sort past the first page: the search finds it by
  // its description.
  const search = page.getByRole('searchbox', { name: 'Search clusters' });
  if (want === 'azure' && (await shows(search, 2000))) {
    await search.fill('Azure');
  }
  await page.waitForTimeout(1500);
  const hrefs = await page.evaluate(() => {
    const found = [];
    for (const row of document.querySelectorAll('tbody [role=row], li')) {
      const href = row
        .querySelector('a[href^="/platform/clusters/"]')
        ?.getAttribute('href');
      const text = row.textContent ?? '';
      if (
        href &&
        !href.includes('/org-giantswarm/') &&
        text.includes('Ready')
      ) {
        found.push(href);
      }
    }
    return [...new Set(found)];
  });
  const label = {
    machinePool: 'Machine pool',
    karpenter: 'Karpenter',
    azure: 'Standard_',
  }[want];
  for (const href of hrefs.slice(0, 12)) {
    await page.goto(new URL(`${href}/node-pools`, page.url()).href);
    const pools = page.getByRole('main').locator('button[aria-pressed]');
    if (!(await shows(pools, 10000))) continue;
    // The pool's row, or on a phone its stacked item, names its kind.
    const pool = page
      .getByRole('main')
      .locator('tr, li')
      .filter({ hasText: label })
      .locator('button[aria-pressed]')
      .first();
    if (!(await shows(pool, 1000))) continue;
    await pool.click();
    await page
      .getByRole('button', { name: /^Technical details of / })
      .waitFor({ timeout: 10000 });
    return;
  }
  skip(`no cluster with a ${label} pool`);
};

/** Chooses an agent in the home page's composer by its option's name. */
const pickAgent = async (page, name) => {
  await page.locator('form').getByRole('button', { name: /Agent$/ }).first().click();
  await page.getByRole('option', { name }).first().click();
  await page.getByRole('button', { name: /^Toolchains:/ }).waitFor();
};

export default [
  { name: 'Home', path: '/' },
  {
    // A start in a workspace whose provider App the person has not granted:
    // muster's auth_required answer, read as the sign-in card above the box.
    name: 'Home, start in a workspace not granted',
    path: '/',
    states: [
      {
        name: 'agent and workspace picked',
        run: async ({ page, skip }) => {
          const recent = page.getByRole('button', { name: 'Alder Vetch' });
          if (!(await shows(recent))) skip('no recent agent on meadow');
          await recent.click();
          const picker = page.getByRole('button', { name: /Workspace$/ });
          if (!(await shows(picker))) skip('the agent offers no workspace');
          await picker.click();
          const option = page.getByRole('option', { name: /^mallow-chicory/ });
          if (!(await shows(option))) skip('no workspace mallow-chicory');
          await option.click();
          await page.getByRole('textbox', { name: 'Prompt' }).fill('List it');
        },
        // The agent picker takes the agent's name in place of its prompt.
        shift: false,
      },
      {
        name: 'sign-in card',
        run: async ({ page }) => {
          await page.getByRole('button', { name: 'Start', exact: true }).click();
          await page.getByTestId(/^provider-connect-/).first().waitFor();
        },
        shift: false,
      },
    ],
  },
  {
    // Toolchains picked for an agent on meadow, kept for one on fennel,
    // which offers none of them: the line under the box names them.
    name: 'Home, toolchains kept across installations',
    path: '/',
    states: [
      {
        name: 'agent with default toolchains',
        run: async ({ page, scenario, skip }) => {
          if (scenario !== 'base') skip("the agents are the base data set's");
          await pickAgent(page, /Bluebell Nettle · meadow/);
        },
        // The agent picker takes the agent's name in place of its prompt.
        shift: false,
      },
      {
        name: 'a toolchain added',
        run: async ({ page }) => {
          await page.getByRole('button', { name: /^Toolchains:/ }).click();
          const popover = page.getByRole('dialog', { name: 'Toolchains' });
          await popover.locator('label.bui-Checkbox', { hasText: 'tansy-yarrow' }).click();
          await page.keyboard.press('Escape');
          await popover.waitFor({ state: 'hidden' });
          // Focus back on the button shows its tooltip, which covers the
          // agent picker on a phone: on to the workspace before.
          await page.keyboard.press('Shift+Tab');
          await page.getByRole('tooltip').waitFor({ state: 'hidden' });
        },
      },
      {
        name: 'agent on another installation, picks dropped',
        run: async ({ page }) => {
          await pickAgent(page, /Bramble Clover · fennel/);
          await page
            .getByRole('status', { name: 'Toolchain choice' })
            .filter({ hasText: /offered on fennel/ })
            .waitFor();
        },
        shift: false,
      },
      {
        name: 'toolchains open',
        run: async ({ page }) => {
          await page.getByRole('button', { name: /^Toolchains:/ }).click();
          await page.getByRole('dialog', { name: 'Toolchains' }).waitFor();
        },
      },
    ],
  },
  { name: 'Sessions', path: '/sessions' },
  {
    name: 'Session',
    path: '/sessions',
    setup: openFirst('/sessions/'),
  },
  {
    name: 'Agents',
    path: '/customize/agents',
    states: [sortBy('Last used'), sortBy('Recently added'), sortBy('Name')],
  },
  ...record('Agent', '/customize/agents', '/customize/agents/', [
    '',
    '/sessions',
    '/tools',
    '/usage',
    '/edit',
  ]),
  {
    // At phone width the page's side column folds under "Details", an
    // accordion whose panel is a role=group the touching rule still checks.
    name: 'Agent · Details open',
    path: '/customize/agents',
    widths: [375],
    setup: openFirst('/customize/agents/'),
    states: [
      {
        name: 'Details open',
        run: async ({ page, skip }) => {
          const details = page.getByRole('button', { name: 'Details', exact: true });
          if (!(await shows(details))) skip('no Details fold-out');
          await details.click();
        },
        shift: false,
      },
    ],
  },
  {
    name: 'New session dialog with toolchains',
    path: '/customize/agents',
    setup: openFirst('/customize/agents/'),
    states: [
      {
        name: 'dialog open',
        run: async ({ page, skip }) => {
          const use = page.getByRole('button', { name: 'Use this agent' });
          if (!(await shows(use))) skip('the agent offers no Use this agent');
          await use.click();
          await page.getByRole('dialog').waitFor();
        },
      },
      {
        name: 'every toolchain picked',
        run: async ({ page }) => {
          const dialog = page.getByRole('dialog');
          await dialog.getByRole('button', { name: /^Toolchains/ }).click();
          const popover = page.getByRole('dialog').last();
          // bui's checkbox hides its input: press its label.
          for (const label of await popover.locator('label.bui-Checkbox').all()) {
            if (!(await label.getByRole('checkbox').isChecked())) {
              await label.click();
            }
          }
          await page.keyboard.press('Escape');
        },
      },
    ],
  },
  {
    // A write dialog whose writes a fresh read withdraws while it is open
    // (giantswarm/backstage#3707): agent-manager's fixture reads the base
    // data set's `writesWithdrawn` agent unconfirmed from 10 seconds after
    // its first read, and Update all skills to latest… reads the agent
    // again when it opens 15 seconds or more after the page did.
    name: 'Agent · writes withdrawn',
    path: '/customize/agents',
    setup: async ({ page, scenario, skip }) => {
      if (scenario !== 'base') skip("the agent is the base data set's");
      await page.goto(
        new URL(indexedPath('You can no longer change this agent'), page.url())
          .href,
      );
    },
    states: [
      { name: 'Update skills open', run: openUpdateSkills },
      {
        name: 'writes withdrawn',
        run: async step => {
          const { page } = step;
          const dialog = updateSkillsDialog(page);
          const withdrawn = dialog.getByText(
            'You can no longer change this agent',
          );
          // A first open 15 seconds or more after the page's read (a slow
          // load) read the agent again already: the menu offers the dialog
          // no more, so it stays open.
          if (!(await withdrawn.isVisible())) {
            await page.keyboard.press('Escape');
            await dialog.waitFor({ state: 'detached' });
            // The page's reading of the agent is stale after 15 seconds.
            await page.waitForTimeout(16000);
            await openUpdateSkills(step);
          }
          await withdrawn.waitFor();
        },
        // The dialog offers only Close now.
        shift: false,
      },
    ],
  },
  {
    // An organization whose Flux labels agent-manager cannot confirm
    // (giantswarm/backstage#3724): its Admins and Delete organization say
    // why a change opens a pull request, with agent-manager's reason.
    name: 'Organization · Flux labels unconfirmed',
    path: '/organizations',
    setup: async ({ page, scenario, skip }) => {
      if (scenario !== 'base') skip("the organization is the base data set's");
      await page.goto(
        new URL(indexedPath('its Flux labels unconfirmed'), page.url()).href,
      );
      await page.getByText('What agent-manager reports').first().waitFor();
    },
    states: [
      {
        name: 'Delete dialog open',
        run: async ({ page }) => {
          await page
            .getByRole('button', { name: 'Delete organization' })
            .click();
          await page
            .getByRole('dialog')
            .getByText('What agent-manager reports')
            .waitFor();
        },
      },
    ],
  },
  {
    // The move to public of an agent whose model the public namespace
    // lacks: the dry run's switch to its default model, above the sessions
    // (giantswarm/giantswarm#39774). The admin's organization's failed agent
    // runs on a model no namespace holds.
    name: 'Agent · move with a model change',
    path: '/customize/agents',
    setup: openAgent(
      () =>
        indexedItem(
          'its ModelConfig "retired" is not found',
          `/agents-${indexedPath(ADMIN_ORGANIZATION).split('/').pop()}-`,
        ).path,
    ),
    states: [moveDialog(/^Its model changes from /)],
  },
  {
    // The move to public of an organization whose public namespace has no
    // model: refused, with what to do, and no Make public.
    name: 'Agent · move refused, no public model',
    path: '/customize/agents',
    setup: openAgent(
      () => indexedItem('Ready, of an organization missing from git').path,
    ),
    states: [moveDialog(/^Nothing was moved\./)],
  },
  {
    name: 'New agent',
    path: '/customize/agents/new',
    states: [newAgentOwner('Bramble Heather', 'Public'), newAgentOwner('Sorrel Foxglove')],
  },
  { name: 'Skills', path: '/customize/skills' },
  ...record('Skill', '/customize/skills', '/customize/skills/', [
    '',
    '/instructions',
    '/used-by',
    '/edit',
  ]),
  { name: 'Add skill', path: '/customize/skills/new' },
  { name: 'Connectors', path: '/customize/connectors' },
  ...record('Connector', '/customize/connectors', '/customize/connectors/', [
    '',
    '/resources',
    '/prompts',
    '/usage',
    '/used-by',
    '/instances',
    '/details',
  ]),
  // A connector family some of whose instances connect: its Partly connected
  // alert stands above the Tools tab's search (#3691's touching boxes).
  {
    name: 'Connector, partly connected',
    path: '/customize/connectors',
    setup: async ({ page, skip }) => {
      // A table row, or a stacked row at narrow widths (the state filter's
      // hidden option has the label too).
      const row = page.locator('tr, [role=row], li').filter({ hasText: 'Partly connected' });
      if (!(await shows(row, 10000))) skip('no connector is partly connected');
      const href = await row
        .first()
        .locator('a[href^="/customize/connectors/"]')
        .first()
        .getAttribute('href');
      await page.goto(new URL(href, page.url()).href);
      await page.getByRole('searchbox', { name: 'Search tools' }).waitFor();
    },
  },
  // An organization's connector, at `<inst>/-/<namespace>/<name>`.
  ...record(
    'Organization connector',
    '/customize/connectors',
    '/customize/connectors/',
    ['', '/details'],
  ).map(p => ({ ...p, setup: openFirstOrganizationConnector(p.name) })),
  {
    name: 'Organization connector tool',
    path: '/customize/connectors',
    setup: async step => {
      await openFirstOrganizationConnector('')(step);
      const { page, skip } = step;
      if (!(await shows(page.locator('a[href*="/tools/"]'), 10000))) {
        skip('the connector shows no tools');
      }
      const href = await page
        .locator('a[href*="/tools/"]')
        .first()
        .getAttribute('href');
      await page.goto(new URL(href.split('?')[0], page.url()).href);
    },
  },
  // An organization connector's address of its name alone, where several
  // organizations have a connector of that name: the list of them.
  {
    name: 'Connectors of one name',
    path: '/customize/connectors',
    setup: async ({ page, skip }) => {
      const href = await page.evaluate(segment => {
        const keys = [...document.querySelectorAll('a[href]')]
          .map(a => a.getAttribute('href').split('?')[0].split('/'))
          // ['', 'customize', 'connectors', inst, segment, namespace, name]
          .filter(p => p.length === 7 && p[2] === 'connectors' && p[4] === segment)
          .map(p => `/customize/connectors/${p[3]}/${p[6]}`);
        return keys.find((k, i) => keys.indexOf(k) !== i);
      }, ORGANIZATION_CONNECTOR_SEGMENT);
      if (!href) skip('no two organizations share a connector name');
      await page.goto(new URL(href, page.url()).href);
    },
  },
  ...['', '/run', '/usage'].map(tab => ({
    name: `Tool${tab ? ` ${tab}` : ''}`,
    path: '/customize/connectors',
    setup: openFirstTool(tab),
  })),
  { name: 'Add connector', path: '/customize/connectors/new' },
  { name: 'Models', path: '/customize/models' },
  ...record('Model', '/customize/models', '/customize/models/', [
    '',
    '/usage',
    '/used-by',
    '/edit',
  ]).map(p => ({ ...p, setup: openFirstModel(p.name) })),
  // The model whose key Secret is missing, in a namespace no organization
  // owns: its delete check fails, so an alert stands above the tab's first
  // box (Overview's readiness alert, Usage's tiles).
  ...['', '/usage'].map(tab => ({
    name: `Model · incomplete${tab ? ` ${tab}` : ''}`,
    path: '/customize/models',
    setup: openModelNamed('claude-direct', tab),
  })),
  { name: 'Add a model', path: '/customize/models/new' },
  {
    // The policies of every organization, a read that failed named above
    // them; then one owner picked in the Owner filter.
    name: 'Network policies',
    path: '/customize/netpolicies',
    states: [
      {
        name: 'add a policy with a credential',
        run: async ({ page, skip }) => {
          const add = page.getByRole('button', { name: 'Add network policy' });
          if (!(await add.isVisible())) {
            skip('no writable organization');
            return;
          }
          await add.click();
          const dialog = page.getByRole('dialog', { name: 'Add network policy' });
          await dialog.getByText('Send a credential to this origin').click();
          await dialog.getByRole('button', { name: 'Add origin' }).click();
        },
      },
      {
        name: 'edit a policy',
        run: async ({ page, skip }) => {
          await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
          const edit = page.getByRole('button', { name: /^Edit network policy / }).first();
          if (!(await edit.isVisible())) {
            skip('no editable policy');
            return;
          }
          await edit.click();
          await page.getByRole('dialog', { name: /^Edit network policy / }).waitFor();
        },
      },
      {
        name: 'one owner picked',
        // Closing a modal restores the page scrollbar.
        shift: false,
        run: async ({ page, skip }) => {
          await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
          const filter = page.getByRole('button', { name: /Filter by owner/ });
          if ((await filter.count()) === 0) {
            skip('fewer than two owners');
            return;
          }
          await filter.click();
          await page.getByRole('option').nth(1).click();
          await page.keyboard.press('Escape');
        },
      },
    ],
  },

  { name: 'Model hosting', path: '/customize/models/hosting' },
  { name: 'Hosting capacity', path: '/customize/models/hosting/capacity' },
  { name: 'Hosting cache', path: '/customize/models/hosting/cache' },
  { name: 'Serve a model', path: '/customize/models/hosting/serve' },
  { name: 'Import a model', path: '/customize/models/hosting/import' },
  { name: 'Pull a model', path: '/customize/models/hosting/pull' },
  { name: 'Add a backend', path: '/customize/models/hosting/add-backend' },
  { name: 'Add a pool', path: '/customize/models/hosting/capacity/add-pool' },
  { name: 'Workflows', path: '/customize/workflows' },
  ...record('Workflow', '/customize/workflows', '/customize/workflows/', [
    '',
    '/run',
    '/usage',
    '/details',
  ]),
  { name: 'Workspaces', path: '/customize/workspaces' },
  ...record('Workspace', '/customize/workspaces', '/customize/workspaces/', [
    '',
    '/sessions',
    '/details',
    '/edit',
  ]),
  { name: 'New workspace', path: '/customize/workspaces/new' },
  { name: 'Toolchains', path: '/customize/toolchains' },
  ...record('Toolchain', '/customize/toolchains', '/customize/toolchains/', ['']),
  { name: 'New toolchain', path: '/customize/toolchains/new' },
  { name: 'Usage', path: '/usage' },
  { name: 'Usage · Cost', path: '/usage/cost' },
  { name: 'Usage · Your sessions', path: '/usage/your-sessions' },
  { name: 'Usage · Connectors', path: '/usage/connectors' },
  {
    // A removed organization's namespace in the Organization select
    // (giantswarm/backstage#3720): listed last, "Removed: …" under its name.
    name: 'Usage · Cost · removed organization',
    path: '/usage/cost',
    setup: async ({ page, scenario, skip }) => {
      if (scenario !== 'base') skip("the namespace is the base data set's");
      await page.goto(
        new URL(
          indexedPath("A removed organization's namespace"),
          page.url(),
        ).href,
      );
    },
    states: [
      {
        name: 'Organization select open',
        run: async ({ page, skip }) => {
          const select = page.locator(
            '.agent-platform-usage-organization-select button',
          );
          if (!(await shows(select))) skip('no Organization select');
          await select.click();
          // The mark is the option's description, not its name.
          await page
            .getByRole('option')
            .filter({ hasText: 'no longer exists' })
            .first()
            .waitFor();
        },
        shift: false,
      },
    ],
  },
  {
    // Another organization's public agent, read-only: its alert names that
    // organization's admins (giantswarm/backstage#3720).
    name: "Agent · another organization's public agent",
    path: '/customize/agents',
    setup: async ({ page, scenario, skip }) => {
      if (scenario !== 'base') skip("the agent is the base data set's");
      await page.goto(
        new URL(indexedPath("only Quince's admins"), page.url()).href,
      );
    },
  },
  { name: 'Profile', path: '/profile' },
  {
    name: 'Platform · Clusters',
    path: '/platform/clusters',
    states: [everyClusterColumn],
  },
  {
    name: 'Platform · Environments',
    path: '/platform/environments',
  },
  {
    // A full-width page (ShellPage's width="full"): the wide screens too,
    // where the filter bar and the table grow past the content width.
    name: 'Software · Apps',
    path: '/software/apps',
    widths: [375, 768, 1024, 1160, 1280, 1600, 1920],
    states: [everyColumn('apps'), failedApps],
  },
  {
    // An App on the management cluster: every panel filled, the side
    // column with the cluster links, then the technical details open.
    name: 'Software app',
    path: '/software/apps/meadow/app/giantswarm/kyverno',
    states: [openTechnicalDetails],
  },
  {
    // A HelmRelease Flux applies: its conditions and the GitOps panel.
    name: 'Software app · HelmRelease',
    path: indexedPath('its GitOps delivery'),
  },
  {
    // A HelmRelease whose OCIRepository is not served: the panel's read
    // error with its copy button, dashes beside the values that were read.
    name: 'Software app · source missing',
    path: indexedPath('whose OCIRepository is gone'),
  },
  {
    // A workload only Mimir reports, failing: the diagnostics' long
    // container lines, and the resource meters.
    name: 'Software app · workload',
    path: indexedPath('CrashLoopBackOff'),
  },
  {
    // The Routes tab: hostnames that link out, their certificates, the
    // route beside them; narrower the route under the hostname, then stacked.
    name: 'Software app · Routes',
    path: indexedPath('Only its own route, matched by its backend Service'),
  },
  {
    // Every route of the namespace, where the cluster names no backends.
    name: 'Software app · Routes · by namespace',
    path: indexedPath('whose metrics name no route backends'),
  },
  {
    // The Overview's Status panel with the routes line.
    name: 'Software app · routes line',
    path: indexedPath("The Overview's Status panel: Routes"),
  },
  {
    // A certificate that expires soon: the warning above the table and in
    // its rows.
    name: 'Software app · Routes · expiring certificate',
    path: indexedPath('whose certificate expires in 5 days'),
  },
  {
    // The routes read failed: the copyable warning in the table's place.
    name: 'Software app · Routes · read failed',
    path: indexedPath('The routes could not be read'),
  },
  {
    // The certificates could not be read: the warning above the hostnames.
    name: 'Software app · Routes · certificates not read',
    path: indexedPath('but not their certificates'),
  },
  {
    name: 'Software app · Routes · none',
    path: indexedPath('No routes in its namespace'),
  },
  {
    name: 'Software app · not found',
    path: indexedPath('An address that names no App'),
  },
  {
    // Full width as Apps. Every kind, so the Kind column shows and the
    // column picker's every column is a header.
    name: 'Software · Catalog',
    path: '/software/catalog?kind=all',
    widths: [375, 768, 1024, 1160, 1280, 1600, 1920],
    states: [everyColumn('entities')],
  },
  {
    // A component with every part: links, the facts column, a provided
    // API, then the technical details open.
    name: 'Catalog entity · component',
    path: indexedPath('A component with a system, an API it provides'),
    states: [openTechnicalDetails],
  },
  {
    // Its dependencies, one the catalog does not hold.
    name: 'Catalog entity · dependencies',
    path: `${indexedPath('A component with a system, an API it provides')}/dependencies`,
  },
  {
    // A partial read: each panel's warning, the references without links.
    name: 'Catalog entity · partial read',
    path: indexedPath('A partial read'),
  },
  {
    // The catalog's error above the tabs, Troubleshoot with AI.
    name: 'Catalog entity · processing error',
    path: indexedPath('the catalog reports an error for'),
  },
  {
    // The Deployments tab of an entity of several charts: the Apps list's
    // table with its Chart column, then every column the picker offers. In
    // `kubernetes-partial` the warning naming tarragon above the rows; in
    // `kubernetes-error` the danger card in the table's place.
    name: 'Catalog entity · deployments',
    setup: deploymentsRead,
    path: indexedPath('Three charts, deployed in every environment'),
    states: [everyColumn('deployments')],
  },
  {
    // One chart an App installs: no Chart column, the rows linking to
    // their apps.
    name: 'Catalog entity · deployments · one chart',
    setup: deploymentsRead,
    path: indexedPath('One chart an App installs'),
  },
  {
    // A chart nothing runs: the empty card under the tabs; in
    // `kubernetes-partial` under the warning.
    name: 'Catalog entity · deployments · not deployed',
    setup: deploymentsRead,
    path: indexedPath('A chart no environment runs'),
  },
  {
    // api-docs draws an OpenAPI definition with swagger-ui, whose own
    // controls (an operation's collapse arrow) the portal does not style.
    name: 'Catalog entity · API definition',
    path: `${indexedPath('An OpenAPI API')}/definition`,
    ignore: ['.swagger-ui'],
  },
  {
    name: 'Catalog entity · system',
    path: indexedPath('A system: its components'),
  },
  {
    name: 'Catalog entity · system graph',
    path: `${indexedPath('A system: its components')}/graph`,
  },
  {
    name: 'Catalog entity · domain',
    path: indexedPath('A domain: its system'),
  },
  {
    name: 'Catalog entity · resource',
    path: indexedPath('A resource: its system'),
  },
  {
    name: 'Catalog entity · group',
    path: indexedPath('A department: its subgroups'),
  },
  {
    name: 'Catalog entity · user',
    path: indexedPath('A person in two teams'),
  },
  {
    name: 'Catalog entity · template',
    path: indexedPath('A template: the steps'),
  },
  {
    name: 'Catalog entity · not found',
    path: indexedPath('An address that names no entity'),
  },
  {
    // A reachable environment with every field; `tarragon` names no region
    // or base domain and its muster is not reachable.
    name: 'Platform environment',
    path: '/platform/environments/meadow',
  },
  {
    name: 'Platform environment · unreachable',
    path: '/platform/environments/tarragon',
  },
  {
    // Details filled in, the review with its technical details closed and
    // open, then a review that both modes refuse (values the chart's schema
    // does not take). The footer's buttons are pressed with Enter: the dev
    // server's feedback toolbar covers the footer's right end.
    name: 'New cluster',
    path: '/platform/clusters/new',
    setup: async ({ page, scenario, skip }) => {
      if (scenario !== 'base') {
        skip("the organizations are the base data set's");
      }
    },
    states: [
      {
        name: 'details filled in',
        run: async ({ page }) => {
          // Nothing is preselected: the first environment offered.
          await page.getByRole('button', { name: /Environment/ }).click();
          await page.getByRole('option').first().click();
          await page.getByRole('button', { name: /Organization/ }).click();
          await page.getByRole('option', { name: 'bramble-heather' }).click();
          await page.getByRole('textbox', { name: 'Name' }).fill('fern1');
        },
      },
      {
        name: 'review',
        shift: false,
        run: async ({ page }) => {
          await footerButton(page, 'Review').press('Enter');
          await page.getByTestId('cluster-review').waitFor();
        },
      },
      {
        name: 'review: technical details open',
        // SimpleAccordion pads its trigger's bottom while open, on purpose.
        shift: false,
        run: async ({ page }) => {
          await page.getByRole('button', { name: 'Technical details' }).click();
        },
      },
      {
        name: 'review: refused',
        shift: false,
        run: async ({ page }) => {
          await footerButton(page, 'Back').press('Enter');
          await page
            .getByRole('textbox', { name: 'Values' })
            .fill('controlPlane: {}');
          await footerButton(page, 'Review').press('Enter');
          await page
            .getByText('Could not create the cluster as described')
            .waitFor();
        },
      },
    ],
  },
  {
    // Deploying a catalog app: each step filled in, the review, the inline
    // approval of the write, and the pull request after a Commit. The
    // footer's buttons are pressed with Enter, as New cluster's.
    name: 'Deploy app',
    path: '/software/apps/deploy?entity=component%3Aplatform%2Fmetrics-exporter',
    setup: async ({ scenario, skip }) => {
      if (scenario !== 'base') {
        skip("the clusters are the base data set's");
      }
    },
    states: [
      {
        name: 'version: advanced open',
        // SimpleAccordion pads its trigger's bottom while open, on purpose.
        shift: false,
        run: async ({ page }) => {
          await page
            .getByRole('button', { name: /^Advanced: version range/ })
            .click();
        },
      },
      {
        name: 'cluster filled in',
        shift: false,
        run: async ({ page }) => {
          await nextTo(page, 'cluster');
          await page
            .getByRole('button', { name: /Workload cluster/ })
            .click();
          await page.getByRole('option').first().click();
          await page.getByRole('listbox').waitFor({ state: 'hidden' });
          await page
            .getByRole('button', { name: 'Registry credentials' })
            .click();
        },
      },
      {
        name: 'configuration: defaults',
        shift: false,
        run: async ({ page }) => {
          await nextTo(page, 'configuration');
          await page.getByText(/^Valid against the schema/).waitFor();
          await page.getByRole('tab', { name: 'Defaults' }).click();
          await page.getByText('values.yaml', { exact: true }).waitFor();
        },
      },
      {
        name: 'configuration: schema',
        shift: false,
        run: async ({ page }) => {
          await page.getByRole('tab', { name: 'Schema' }).click();
          await page.getByRole('list', { name: 'Values' }).waitFor();
          for (const name of ['extraEnv', 'Each item', 'source', 'persistence']) {
            await page
              .getByRole('button', { name, exact: true })
              .press('Enter');
          }
          await page.getByText('Key of a Secret').waitFor();
        },
      },
      {
        name: 'configuration: schema filtered',
        shift: false,
        run: async ({ page }) => {
          await page.getByRole('searchbox', { name: /^Filter values/ }).fill('cpu');
          await page.getByText('2 values match.').waitFor();
        },
      },
      {
        name: 'configuration: schema as JSON',
        shift: false,
        run: async ({ page }) => {
          await page.getByText('JSON', { exact: true }).click();
          await page.getByText('schemas/resources.json').last().waitFor();
        },
      },
      {
        name: 'configuration: values not YAML',
        shift: false,
        run: async ({ page }) => {
          await page.getByRole('tab', { name: 'Values' }).click();
          // One input event, not a key each: Review then sends the whole
          // text. Leaving the editor shows its error.
          await valuesEditor(page).fill('replicaCount: 2: 3');
          await valuesEditor(page).blur();
          await page.locator('#deploy-values-error').waitFor();
          await footerButton(page, 'Review').press('Enter');
        },
      },
      {
        name: 'configuration: values against the schema, secret values open',
        shift: false,
        run: async ({ page }) => {
          await valuesEditor(page)
            .fill('replicaCount: two\nfail: true\nservice: { type: Public }');
          await page.getByText(/^The values do not match/).waitFor();
          await page.getByRole('button', { name: /^Secret values/ }).click();
          await page
            .getByRole('textbox', { name: 'Secret values' })
            .fill('auth: { password: made-up }');
        },
      },
      {
        name: 'review',
        shift: false,
        run: async ({ page }) => {
          await page
            .getByRole('textbox', { name: 'Values', exact: true })
            .fill('replicaCount: 2');
          await page.getByText(/^Valid against the schema/).waitFor();
          await footerButton(page, 'Review').press('Enter');
          await page.getByTestId('app-review').waitFor();
        },
      },
      {
        name: 'configuration: secret values not shown again',
        shift: false,
        run: async ({ page }) => {
          await footerButton(page, 'Back').press('Enter');
          await page.getByText(/They are not shown again/).waitFor();
          await page.getByText(/^Valid against the schema/).waitFor();
        },
      },
      {
        name: 'review: approval',
        shift: false,
        run: async ({ page }) => {
          await footerButton(page, 'Review').press('Enter');
          await page.getByTestId('app-review').waitFor();
          await footerButton(page, 'Commit').press('Enter');
          await page.getByText('Approve this action').waitFor();
        },
      },
      {
        name: 'review: pull request',
        shift: false,
        run: async ({ page }) => {
          await page.getByRole('button', { name: 'Approve' }).click();
          await page.getByText(/Pull request #\d+ opened/).waitFor();
        },
      },
    ],
  },
  ...[
    {
      name: 'no schema',
      entity: 'ingress-chart',
      said: /ships no values schema/,
    },
    {
      name: 'no values.yaml',
      entity: 'toolbox-charts',
      tab: 'Defaults',
      said: /ships no values\.yaml/,
    },
    {
      name: 'schema checked in part',
      entity: 'observability-charts',
      chart: /giantswarm\/loki/,
      said: /only checked by the review/,
    },
    {
      name: 'no version known',
      entity: 'preview-tool',
      range: '>=2.5.0-0',
      said: /No version of this chart is known/,
    },
    {
      name: 'schema out of the chart',
      entity: 'observability-charts',
      chart: /prometheus-blackbox-exporter/,
      said: /cannot be used/,
    },
    {
      name: 'reference out of the chart',
      entity: 'observability-charts',
      chart: /prometheus-blackbox-exporter/,
      tab: 'Schema',
      said: /^Refers to .*common\.json/,
    },
    {
      name: 'chart files not read',
      entity: 'observability-charts',
      chart: /grafana-agent/,
      said: /Could not read the chart's schema/,
    },
  ].map(({ name, entity, chart, range, tab, said }) => ({
    // The Configuration step where the chart's files are not the usual ones.
    name: `Deploy app · ${name}`,
    path: `/software/apps/deploy?entity=component%3Adefault%2F${entity}`,
    setup: async ({ page, scenario, skip }) => {
      if (scenario !== 'base') {
        skip("the clusters are the base data set's");
      }
      if (chart) {
        await page.locator('.bui-SelectTrigger').first().click();
        await page.getByRole('option', { name: chart }).click();
        await page.getByRole('listbox').waitFor({ state: 'hidden' });
      }
      if (range) {
        await page.getByRole('button', { name: /^Advanced/ }).click();
        await page.getByRole('textbox', { name: /Version range/ }).fill(range);
        // Next takes the range a render after the field does.
        await page.getByText(/^The version range under Advanced decides/).waitFor();
        await page.waitForTimeout(200);
      }
      await nextTo(page, 'cluster');
      await page.getByRole('button', { name: /Workload cluster/ }).click();
      await page.getByRole('option').first().click();
      await page.getByRole('listbox').waitFor({ state: 'hidden' });
      await nextTo(page, 'configuration');
      if (tab) {
        await page.getByRole('tab', { name: tab }).click();
      }
      await page.getByText(said).waitFor();
    },
  })),
  {
    // A chart from a private registry, without credentials: both modes
    // refused, with cluster-manager's reason.
    name: 'Deploy app · refused',
    path: '/software/apps/deploy?entity=component%3Adefault%2Fprivate-dashboard',
    setup: async ({ page, scenario, skip }) => {
      if (scenario !== 'base') {
        skip("the clusters are the base data set's");
      }
      await nextTo(page, 'cluster');
      await page.getByRole('button', { name: /Workload cluster/ }).click();
      await page.getByRole('option').first().click();
      await page.getByRole('listbox').waitFor({ state: 'hidden' });
      await nextTo(page, 'configuration');
      await footerButton(page, 'Review').press('Enter');
      await page.getByText('Could not deploy the app as configured').waitFor();
    },
  },
  {
    // No environment that answers allows the chart's registry, and tarragon
    // cannot be read: Version names it, with Try again.
    name: 'Deploy app · unreadable environment',
    path: '/software/apps/deploy?entity=component%3Adefault%2Funlisted-tool',
  },
  {
    // The first chart no environment is known to deploy: the second
    // preselected, the reason under the first in the picker.
    name: 'Deploy app · two charts',
    path: '/software/apps/deploy?entity=component%3Adefault%2Ftoolbox-charts',
    setup: async ({ scenario, skip }) => {
      if (scenario && scenario !== 'base') {
        skip("the charts' offers are the base data set's");
      }
    },
    states: [
      {
        name: 'chart picker open',
        run: async ({ page }) => {
          await page.locator('.bui-SelectTrigger').first().click();
          await page.getByRole('listbox').waitFor();
        },
      },
    ],
  },
  {
    // Not signed in to cluster-manager on meadow: its sign-in on Version.
    name: 'Deploy app · sign-in needed',
    path: '/software/apps/deploy?entity=component%3Aplatform%2Fmetrics-exporter',
    setup: async ({ page, scenario, skip }) => {
      if (scenario && scenario !== 'base') {
        skip('the state is the sign-in-needed scenario, from base');
      }
      const url = new URL(page.url());
      url.searchParams.set('fixtures', 'sign-in-needed');
      await page.goto(url.toString());
      await page.getByText(/You have not signed in to it on meadow/).waitFor();
    },
  },
  {
    name: 'Platform cluster',
    path: '/platform/clusters',
    setup: openCluster('workload'),
  },
  {
    name: 'Platform cluster · management',
    path: '/platform/clusters',
    setup: openCluster('management'),
  },
  {
    name: 'Platform cluster · deleting',
    path: '/platform/clusters',
    setup: openCluster('deleting'),
  },
  {
    name: 'Platform node pools',
    path: '/platform/clusters',
    setup: openClusterTab('node-pools', /^Node pools/),
  },
  {
    // A served environment's management cluster, by its address: its name
    // is the environment's in every scenario (none at all in `empty`).
    name: 'Platform RBAC',
    path: '/platform/clusters/meadow/org-giantswarm/meadow/rbac',
    // Found through a binding only (its row opens, the match marked), then
    // a system subject the switch hides, shown, then nothing.
    states: [
      rbacFirstBindings,
      rbacSearch('search: a binding', 'guest', { first: true }),
      rbacSearch('search: a hidden system subject', 'coredns'),
      rbacSystemSubjects,
      rbacSearch('search: no match', 'no-such-subject'),
    ],
  },
  {
    // Only system subjects: the table's empty state, then the switch.
    name: 'Platform RBAC · system only',
    path: '/platform/clusters/fennel/org-giantswarm/fennel/rbac',
    states: [rbacSystemSubjects],
  },
  {
    // The first Gateway, another one, then the finder: a route on the
    // second Gateway, a route attached only through a ListenerSet (marked
    // in "Not attached to a gateway"), and nothing.
    name: 'Platform Gateways',
    path: '/platform/clusters',
    setup: openClusterTab('gateways', 'Gateways'),
    states: [
      gatewaysSecond,
      gatewaysSearch('search: a route on another gateway', 'ledger', {
        first: true,
      }),
      gatewaysSearch('search: outside any gateway', 'event-webhooks'),
      gatewaysSearch('search: no match', 'no-such-route'),
    ],
  },
  {
    name: 'Platform SSH access',
    path: '/platform/clusters',
    setup: openClusterTab('ssh-access', 'SSH access'),
  },
  {
    name: 'Platform node pools · machine pool',
    path: '/platform/clusters',
    setup: openNodePool('machinePool'),
  },
  {
    name: 'Platform node pools · Karpenter',
    path: '/platform/clusters',
    setup: openNodePool('karpenter'),
  },
  {
    name: 'Platform node pools · Azure',
    path: '/platform/clusters',
    setup: openNodePool('azure'),
  },
];

/** A model's page: models are listed by installation, namespace and name, not under /hosting. */
function openFirstModel(name) {
  const tab = name.replace(/^Model ?/, '');
  return async step => {
    const { page } = step;
    const href = await page.evaluate(() =>
      [...document.querySelectorAll('a[href^="/customize/models/"]')]
        .map(a => a.getAttribute('href'))
        .find(h => !/^\/customize\/models\/(new|hosting)(\/|$)/.test(h)),
    );
    if (href) {
      await page.goto(new URL(href.split('?')[0] + tab, page.url()).href);
      return;
    }
    await openFirst('/customize/models/', tab)(step);
  };
}

/** The page of the first model called `model` the list links, with `tab`. */
function openModelNamed(model, tab) {
  return async ({ page, skip }) => {
    const href = await page.evaluate(
      m =>
        [...document.querySelectorAll('a[href^="/customize/models/"]')]
          .map(a => a.getAttribute('href').split('?')[0])
          .find(h => h.endsWith(`/${m}`)),
      model,
    );
    if (!href) skip(`no model ${model} listed`);
    await page.goto(new URL(href + tab, page.url()).href);
  };
}

/**
 * The page of the first organization's connector the list links
 * (`<inst>/-/<namespace>/<name>`), with the tab `name` ends in.
 */
function openFirstOrganizationConnector(name) {
  const tab = /\/\w[\w-]*$/.exec(name)?.[0] ?? '';
  return async ({ page, skip }) => {
    const href = await page.evaluate(
      segment =>
        [...document.querySelectorAll('a[href]')]
          .map(a => a.getAttribute('href'))
          .find(h => h.startsWith('/customize/connectors/') && h.split('/')[4] === segment),
      ORGANIZATION_CONNECTOR_SEGMENT,
    );
    if (!href) skip("no organization's connector to open");
    await page.goto(new URL(href.split('?')[0] + tab, page.url()).href);
  };
}

/** The first tool of the first connector that lists tools ("23 tools"). */
function openFirstTool(tab) {
  return async ({ page, skip }) => {
    // A table row, or on a phone a list item, that counts its tools.
    const row = page
      .locator('tbody [role=row], li')
      .filter({ hasText: /[1-9]\d*\s*tools/ })
      .first();
    if (!(await shows(row))) skip('no connector lists tools');
    const link = row.locator('a[href^="/customize/connectors/"]');
    if (await link.count()) {
      await page.goto(new URL(await link.first().getAttribute('href'), page.url()).href);
    } else {
      const list = page.url();
      await row.click();
      await page.waitForURL(url => url.href !== list);
    }
    if (!(await shows(page.locator('a[href*="/tools/"]'), 10000))) {
      skip('the connector shows no tools');
    }
    const tool = page.locator('a[href*="/tools/"]').first();
    const href = await tool.getAttribute('href');
    await page.goto(new URL(href.split('?')[0] + tab, page.url()).href);
  };
}
