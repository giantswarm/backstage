import type { Page } from '@playwright/test';
import { expect, open, test } from './fixtures';
import { lab } from './lab';
import {
  KUBECONFIG,
  kubectl,
  labOrganizationNamespace,
  NEEDS_KUBECONFIG,
} from './kubectl';

test.use({ trace: 'off', video: 'off', screenshot: 'off' });

/**
 * An organization's model key, entered on credential-api's page and never in
 * the portal: Add model calls agent-manager's `set_organization_model`, which
 * asks for the key through an MCP URL elicitation (2026-07-28). The portal
 * opens credential-api's page in a window of its own once the person
 * consents, and while agent-manager asks for it again it says to finish
 * there and continue. muster's approval of the write, when it asks, holds for
 * the retry that carries the key: it is asked for at most once.
 *
 * Needs the lab's first organization (`AGENTLAB_ORGANIZATION`, default
 * `default`) with the admin among its admins, credential-api, and the lab's
 * kubeconfig (`AGENTLAB_KUBECONFIG`) for the checks on the cluster.
 */

const { name: ORGANIZATION } = lab.organization;
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(4, 12);
const MODEL = `e2e-key-${stamp}`;
const KEY = `sk-ant-e2e-${stamp}-never-shown`;
const SAVE_APPROVAL = 'I checked the Secret, its namespace and what uses it.';

/** The name the portal shows for the organization: its display name, else its name. */
async function organizationLabel(): Promise<string> {
  const { stdout } = await kubectl([
    'get',
    'organization',
    ORGANIZATION,
    '-o',
    'jsonpath={.metadata.annotations.agent-platform\\.giantswarm\\.io/display-name}',
  ]);
  return stdout.trim() || ORGANIZATION;
}

/** The window a consent dialog's Open opens: no handle back to the portal. */
async function openConsented(page: Page): Promise<Page> {
  const consent = page.getByRole('dialog', { name: /^Open a page for / });
  const opened = page.context().waitForEvent('page');
  await consent
    .getByRole('button', { name: /^Open (?:credential )?page/ })
    .click();
  const window = await opened;
  await window.waitForLoadState('domcontentloaded');
  return window;
}

/** Signs `window` in at the lab Dex when it asks. */
async function signInIfAsked(window: Page) {
  const login = window.locator('input[name="login"]');
  if (await login.isVisible({ timeout: 10_000 }).catch(() => false)) {
    await login.fill(lab.users.admin.email);
    await window.locator('input[name="password"]').fill(lab.password);
    await window.locator('button[type="submit"]').click();
  }
}

test('an organization model takes its key on credential-api’s page, in a window of its own', async ({
  admin,
}) => {
  test.skip(!KUBECONFIG, NEEDS_KUBECONFIG);
  test.setTimeout(6 * 60_000);
  const namespace = await labOrganizationNamespace();
  expect(namespace, `the lab has organization ${ORGANIZATION}`).toBeTruthy();
  try {
    await open(admin, '/customize/models/new');
    await admin.getByRole('button', { name: /Owner/ }).click();
    await admin
      .getByRole('option', { name: await organizationLabel(), exact: true })
      .click();
    // The lab's organization namespaces admit models of the providers its
    // LLM listener serves only (agent-platform-tenant-model-routing).
    await expect(async () => {
      await admin.getByRole('button', { name: /Provider/ }).click();
      await admin
        .getByRole('option', { name: 'Anthropic', exact: true })
        .click({ timeout: 5_000 });
    }).toPass({ timeout: 30_000 });
    await admin.getByLabel(/^Name/).fill(MODEL);
    await admin
      .getByRole('textbox', { name: /^Model/ })
      .fill('claude-sonnet-4-6');
    await admin.getByRole('button', { name: 'Save and enter key' }).click();

    const consent = admin.getByRole('dialog', { name: /^Open a page for / });
    let approvals = 0;
    let keyPage: Page | undefined;
    while (!keyPage) {
      await expect(consent, 'a page is asked for').toBeVisible({
        timeout: 120_000,
      });
      const address = await consent.getByTestId('external-url').innerText();
      const window = await openConsented(admin);
      if (address.includes('/approvals/')) {
        approvals++;
        await signInIfAsked(window);
        await window.getByRole('button', { name: 'Approve' }).click();
        await window.close();
      } else {
        expect(address, 'the key page is credential-api’s').toContain(
          '/credentials/',
        );
        keyPage = window;
      }
    }

    await signInIfAsked(keyPage);
    await keyPage.locator('#form').waitFor({ state: 'visible' });
    await keyPage.locator('#fields input').first().fill(KEY);
    await keyPage.getByLabel(SAVE_APPROVAL).check();
    await keyPage
      .getByRole('button', { name: 'Save credential', exact: true })
      .click();
    await expect(
      keyPage.getByRole('status').filter({ hasText: 'Credential saved' }),
    ).toBeVisible();

    const waiting = admin.getByRole('dialog', {
      name: /^Finish on the page for /,
    });
    await expect(waiting, 'the portal waits for the key').toBeVisible();
    await waiting.getByRole('button', { name: 'Continue' }).click();

    await expect(
      admin.getByText(new RegExp(`Model "${MODEL}" connected`)),
    ).toBeVisible({ timeout: 60_000 });
    await expect(consent, 'nothing else is asked for').toBeHidden();
    expect(approvals, 'the write is approved at most once').toBeLessThan(2);

    const { stdout: model } = await kubectl([
      'get',
      'modelconfig',
      '-n',
      namespace!,
      MODEL,
      '-o',
      'jsonpath={.spec.apiKeySecret}',
    ]);
    expect(model).toMatch(/^tenant-credential-/);
    const { stdout: secretType } = await kubectl([
      'get',
      'secret',
      '-n',
      namespace!,
      model,
      '-o',
      'jsonpath={.type}',
    ]);
    expect(secretType).toBe('Opaque');

    for (const service of [
      'backstage',
      'agent-manager',
      'muster',
      'credential-api',
    ]) {
      const { stdout } = await kubectl([
        'logs',
        '-n',
        'agent-platform',
        `deployment/${service}`,
        '--all-containers=true',
        '--all-pods=true',
        '--since=15m',
      ]).catch(() => ({ stdout: '' }));
      expect(stdout.includes(KEY), `the key appears in ${service}'s logs`).toBe(
        false,
      );
    }
  } finally {
    if (namespace) {
      const { stdout: secret } = await kubectl([
        'get',
        'modelconfig',
        '-n',
        namespace,
        MODEL,
        '-o',
        'jsonpath={.spec.apiKeySecret}',
        '--ignore-not-found',
      ]).catch(() => ({ stdout: '' }));
      await kubectl([
        'delete',
        'modelconfig',
        '-n',
        namespace,
        MODEL,
        '--ignore-not-found',
      ]);
      if (secret) {
        await kubectl([
          'delete',
          'secret',
          '-n',
          namespace,
          secret,
          '--ignore-not-found',
        ]);
      }
    }
  }
});
