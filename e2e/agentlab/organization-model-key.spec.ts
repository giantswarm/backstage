import { createHash, randomUUID } from 'node:crypto';
import type { Page, Request, Route } from '@playwright/test';
import { expect, open, openWizardMoreOptions, test } from './fixtures';
import { lab } from './lab';
import {
  KUBECONFIG,
  kubectl,
  labOrganizationNamespace,
  NEEDS_KUBECONFIG,
} from './kubectl';

test.use({ trace: 'off', video: 'off', screenshot: 'off' });

const stamp = randomUUID().slice(0, 8);
const firstModel = `e2e-model-${stamp}`;
const secondModel = `e2e-reuse-${stamp}`;
const initialValue = `sk-ant-e2e-${stamp}-initial`;
const rotatedValue = `sk-ant-e2e-${stamp}-rotated`;
const values = [initialValue, rotatedValue];
const saveApproval = 'I checked the Secret, its namespace and what uses it.';
const keyName = 'apiKey';
const consentName = /^Open a page for /;

async function organizationLabel(): Promise<string> {
  const { stdout } = await kubectl([
    'get',
    'organization',
    lab.organization.name,
    '-o',
    'jsonpath={.metadata.annotations.agent-platform\\.giantswarm\\.io/display-name}',
  ]);
  return stdout.trim() || lab.organization.name;
}

async function prepareModel(page: Page, name: string, organization?: string) {
  await open(page, '/customize/models/new');
  if (organization) {
    await page.getByRole('button', { name: /Owner/ }).click();
    await page.getByRole('option', { name: organization, exact: true }).click();
  }
  await page.getByRole('button', { name: /Provider/ }).click();
  await page.getByRole('option', { name: 'Anthropic', exact: true }).click();
  await page.getByLabel(/^Name/).fill(name);
  await page.getByRole('textbox', { name: /^Model/ }).fill('claude-sonnet-4-6');
}

async function signInIfAsked(window: Page) {
  const login = window.locator('input[name="login"]');
  await expect(
    login
      .or(window.locator('#form'))
      .or(window.getByRole('button', { name: 'Approve' }))
      .first(),
  ).toBeVisible();
  if (await login.isVisible()) {
    await login.fill(lab.users.admin.email);
    await window.locator('input[name="password"]').fill(lab.password);
    await window.locator('button[type="submit"]').click();
  }
}

async function openKeyPage(page: Page): Promise<Page> {
  const consent = page.getByRole('dialog', { name: consentName });
  for (const mayApprove of [true, false]) {
    await expect(consent).toBeVisible({ timeout: 120_000 });
    const address = new URL(
      await consent.getByTestId('external-url').innerText(),
    );
    const opening = page.context().waitForEvent('page');
    await consent
      .getByRole('button', { name: /^Open (?:credential )?page/ })
      .click();
    const window = await opening;
    await window.waitForLoadState('domcontentloaded');
    await signInIfAsked(window);
    if (address.pathname.startsWith('/credentials/')) {
      expect(address.origin).not.toBe(new URL(lab.baseURL).origin);
      return window;
    }
    expect(mayApprove, 'a write asks for approval at most once').toBe(true);
    expect(address.pathname).toContain('/approvals/');
    await window.getByRole('button', { name: 'Approve' }).click();
    await window.close();
  }
  throw new Error('The write did not open a credential page');
}

async function saveKey(page: Page, value: string) {
  const window = await openKeyPage(page);
  await window.locator('#fields input').first().fill(value);
  await window.getByLabel(saveApproval).check();
  await window
    .getByRole('button', { name: 'Save credential', exact: true })
    .click();
  await expect(window.getByRole('status')).toContainText('Credential saved');
  await page
    .getByRole('dialog', { name: /^Finish on the page for / })
    .getByRole('button', { name: 'Continue' })
    .click();
  await window.close();
}

function credentialsRow(page: Page, secret: string) {
  return page.getByRole('row').filter({ hasText: secret });
}

async function modelSecret(namespace: string, model: string) {
  const { stdout } = await kubectl([
    '-n',
    namespace,
    'get',
    'modelconfig',
    model,
    '--ignore-not-found',
    '-o',
    'jsonpath={.spec.apiKeySecret}',
  ]);
  return stdout;
}

async function expectStoredValue(
  namespace: string,
  secret: string,
  value: string,
  key = keyName,
) {
  const { stdout } = await kubectl([
    '-n',
    namespace,
    'get',
    'secret',
    secret,
    '-o',
    `jsonpath={.data.${key}}`,
  ]);
  const digest = (data: string | Buffer) =>
    createHash('sha256').update(data).digest('hex');
  expect(
    digest(Buffer.from(stdout, 'base64')),
    'the stored value matches the submitted value',
  ).toBe(digest(value));
}

function containsValue(text: string) {
  return values.some(
    value =>
      text.includes(value) ||
      text.includes(Buffer.from(value).toString('base64')),
  );
}

async function trackPortalTraffic(page: Page) {
  const origin = new URL(lab.baseURL).origin;
  const toolCall = (url: URL) =>
    url.origin === origin && url.pathname === '/api/muster/call';
  let requestContainsValue = false;
  const responses: boolean[] = [];
  const onRequest = (request: Request) => {
    requestContainsValue ||= containsValue(
      `${request.url()}\n${request.postData() ?? ''}`,
    );
  };
  const readToolResponse = async (route: Route) => {
    const response = await route.fetch({ maxRedirects: 0 });
    responses.push(containsValue(await response.text()));
    await route.fulfill({ response });
    await response.dispose();
  };
  page.on('request', onRequest);
  await page.route(toolCall, readToolResponse);
  return async () => {
    page.off('request', onRequest);
    await page.unroute(toolCall, readToolResponse);
    expect(
      responses.length,
      'Backstage returned MCP tool responses',
    ).toBeGreaterThan(0);
    expect(
      requestContainsValue,
      'no value in requests from the Backstage page',
    ).toBe(false);
    expect(
      responses.some(Boolean),
      'no value in the MCP tool responses Backstage returned',
    ).toBe(false);
    const browserData = await page.evaluate(() =>
      JSON.stringify([
        document.body.innerText,
        Array.from(document.querySelectorAll('input'), input => input.value),
        { ...localStorage },
        { ...sessionStorage },
      ]),
    );
    expect(
      containsValue(browserData),
      'no value in the portal document or storage',
    ).toBe(false);
  };
}

async function expectNoValuesInLogs() {
  for (const [service, namespace] of [
    ['backstage', 'agent-platform'],
    ['agent-manager', 'agent-platform'],
    ['muster', 'agent-platform'],
    ['credential-api', 'agent-platform-credential-api'],
  ]) {
    const { stdout } = await kubectl([
      'logs',
      '-n',
      namespace,
      `deployment/${service}`,
      '--all-containers=true',
      '--all-pods=true',
      '--since=20m',
    ]);
    expect(stdout.trim().length, `${service} logs were read`).toBeGreaterThan(
      0,
    );
    expect(containsValue(stdout), `no value in ${service} logs`).toBe(false);
  }
}

test('organization model credential creation, reuse, visibility and rotation', async ({
  admin,
  signInAs,
}) => {
  test.skip(!KUBECONFIG, NEEDS_KUBECONFIG);
  test.skip(
    process.env.AGENTLAB_CREDENTIALS_MODE === 'platform',
    'requires organizations',
  );
  test.setTimeout(8 * 60_000);
  const namespace = await labOrganizationNamespace();
  if (!namespace)
    throw new Error(`Missing organization ${lab.organization.name}`);
  const checkPortalTraffic = await trackPortalTraffic(admin);
  let secret = '';
  try {
    await test.step('create with a value entered in the credential window', async () => {
      await prepareModel(admin, firstModel, await organizationLabel());
      await admin.getByRole('button', { name: 'Save and enter key' }).click();
      await saveKey(admin, initialValue);
      await expect(
        admin.getByText(`Model "${firstModel}" connected`),
      ).toBeVisible({ timeout: 60_000 });
      secret = await modelSecret(namespace, firstModel);
      expect(secret).toMatch(/^tenant-credential-/);
      await expectStoredValue(namespace, secret, initialValue);
      await kubectl([
        'wait',
        '-n',
        namespace,
        `modelconfig/${firstModel}`,
        '--for=condition=ResolvedRefs=True',
        '--timeout=60s',
      ]);
    });

    await test.step('reuse the same credential without opening a page', async () => {
      await prepareModel(admin, secondModel, await organizationLabel());
      await admin.getByRole('button', { name: /API key$/ }).click();
      await admin.getByRole('option', { name: new RegExp(firstModel) }).click();
      const pageCount = admin.context().pages().length;
      await admin
        .getByRole('button', { name: 'Add model', exact: true })
        .click();
      await expect(
        admin.getByText(`Model "${secondModel}" connected`),
      ).toBeVisible({ timeout: 60_000 });
      await expect(
        admin.getByRole('dialog', { name: consentName }),
      ).toBeHidden();
      expect(admin.context().pages()).toHaveLength(pageCount);
      expect(await modelSecret(namespace, secondModel)).toBe(secret);
    });

    await test.step('show uses to the member and hide the row from the non-member', async () => {
      const editor = await signInAs(lab.users.dev);
      await open(editor, '/customize/credentials', lab.users.dev);
      const row = credentialsRow(editor, secret);
      await expect(row.getByText(firstModel, { exact: true })).toBeVisible();
      await expect(row.getByText(secondModel, { exact: true })).toBeVisible();
      await expect(
        row.getByText(`Key ${keyName}`, { exact: true }),
      ).toBeVisible();
      await expect(
        editor.getByRole('button', {
          name: /^(?:Add (?:key|credential)|Rotate|Replace credential)/i,
        }),
      ).toHaveCount(0);
      expect(containsValue(await editor.locator('body').innerText())).toBe(
        false,
      );
      await expect(
        row.getByText('Organization admins replace it'),
      ).toBeVisible();
      const modelPath = await row
        .getByRole('link', { name: firstModel })
        .getAttribute('href');
      expect(modelPath).toBeTruthy();
      await open(editor, `${modelPath}/edit`, lab.users.dev);
      await expect(
        editor.getByText('You do not have permission to change this model.'),
      ).toBeVisible();
      await open(editor, '/customize/agents/new', lab.users.dev);
      await openWizardMoreOptions(editor);
      const models = editor.getByRole('radiogroup', { name: 'Model' });
      await expect(
        models.getByRole('radio', { name: new RegExp(firstModel) }),
      ).toBeVisible();
      await expect(
        editor.getByRole('textbox', { name: /API key|credential/i }),
      ).toHaveCount(0);

      await test.step('show a server-side refusal when model access is revoked before Save', async () => {
        const role = `e2e-model-editor-${stamp}`;
        try {
          await kubectl([
            '-n',
            namespace,
            'create',
            'role',
            role,
            '--verb=update',
            '--resource=modelconfigs.api.kagent.dev',
            `--resource-name=${firstModel}`,
          ]);
          await kubectl([
            '-n',
            namespace,
            'create',
            'rolebinding',
            role,
            `--role=${role}`,
            `--user=oidc:${lab.users.dev.email}`,
          ]);
          const editing = await signInAs(lab.users.dev);
          await open(editing, `${modelPath}/edit`, lab.users.dev);
          await editing
            .getByRole('textbox', { name: /^Model/ })
            .fill('claude-haiku-4-5');
          await kubectl(['-n', namespace, 'delete', 'rolebinding', role]);
          await editing
            .getByRole('button', { name: 'Save changes', exact: true })
            .click();
          await expect(
            editing.getByText('Not permitted', { exact: true }),
          ).toBeVisible();
          const { stdout } = await kubectl([
            '-n',
            namespace,
            'get',
            'modelconfig',
            firstModel,
            '-o',
            'jsonpath={.spec.model}',
          ]);
          expect(stdout).toBe('claude-sonnet-4-6');
        } finally {
          await kubectl([
            '-n',
            namespace,
            'delete',
            'rolebinding',
            role,
            '--ignore-not-found',
          ]);
          await kubectl([
            '-n',
            namespace,
            'delete',
            'role',
            role,
            '--ignore-not-found',
          ]);
        }
      });

      const outsider = await signInAs(lab.users.viewer);
      await open(outsider, '/customize/credentials', lab.users.viewer);
      await expect(
        outsider.getByRole('tab', { name: 'Credentials', selected: true }),
      ).toBeVisible();
      await expect(
        outsider.getByText('Reading your credentials…'),
      ).toBeHidden();
      await expect(credentialsRow(outsider, secret)).toHaveCount(0);
    });

    const sharedSecret = secret;
    for (const action of ['cancel', 'rotate'] as const) {
      await test.step(`${action} from the shared credential row`, async () => {
        await open(admin, '/customize/credentials');
        await credentialsRow(admin, sharedSecret)
          .getByRole('button', { name: /Replace the credential/ })
          .click();
        await admin
          .getByRole('dialog', { name: /^Replace credentials in Secret/ })
          .getByRole('button', { name: 'Continue' })
          .click();
        if (action === 'cancel') {
          const window = await openKeyPage(admin);
          await window.close();
          await admin
            .getByRole('dialog', { name: /^Finish on the page for / })
            .getByRole('button', { name: 'Cancel' })
            .click();
          await expect(
            admin.getByRole('dialog', {
              name: /^Replace credentials in Secret/,
            }),
          ).toContainText(
            'Credential request cancelled. No changes were made.',
          );
          await expectStoredValue(namespace, sharedSecret, initialValue);
          return;
        }
        await saveKey(admin, rotatedValue);
        await expect(
          admin.getByRole('dialog', { name: /^Replace credentials in Secret/ }),
        ).toBeHidden({ timeout: 60_000 });
        await expectStoredValue(namespace, sharedSecret, rotatedValue);
        expect(await modelSecret(namespace, firstModel)).toBe(sharedSecret);
        expect(await modelSecret(namespace, secondModel)).toBe(sharedSecret);
      });
    }
    await checkPortalTraffic();
    await expectNoValuesInLogs();
  } finally {
    const writtenSecret = secret || (await modelSecret(namespace, firstModel));
    await kubectl([
      '-n',
      namespace,
      'delete',
      'modelconfig',
      firstModel,
      secondModel,
      '--ignore-not-found',
    ]);
    if (writtenSecret) {
      await kubectl([
        '-n',
        namespace,
        'delete',
        'secret',
        writtenSecret,
        '--ignore-not-found',
      ]);
    }
  }
});

test('egress policies that share a credential see its portal rotation', async ({
  admin,
}) => {
  test.skip(!KUBECONFIG, NEEDS_KUBECONFIG);
  test.skip(
    process.env.AGENTLAB_CREDENTIALS_MODE === 'platform',
    'requires organizations',
  );
  test.setTimeout(5 * 60_000);
  const namespace = await labOrganizationNamespace();
  if (!namespace)
    throw new Error(`Missing organization ${lab.organization.name}`);
  const secret = `tenant-credential-egresspolicy-${stamp}`;
  const policies = [`e2e-egress-a-${stamp}`, `e2e-egress-b-${stamp}`];
  const policy = (name: string) => ({
    apiVersion: 'api.kagent.dev/v1alpha3',
    kind: 'EgressPolicy',
    metadata: { name, namespace },
    spec: {
      destinations: [
        {
          origin: 'https://example.com',
          authentication: {
            header: 'X-Api-Key',
            secretKeyRef: { name: secret, key: 'token' },
          },
        },
      ],
    },
  });
  const fixture = {
    apiVersion: 'v1',
    kind: 'List',
    items: [
      {
        apiVersion: 'v1',
        kind: 'Secret',
        metadata: { name: secret, namespace },
        type: 'Opaque',
        stringData: { token: initialValue },
      },
      ...policies.map(policy),
    ],
  };
  const checkPortalTraffic = await trackPortalTraffic(admin);
  try {
    await kubectl(['create', '-f', '-'], JSON.stringify(fixture));
    await open(admin, '/customize/credentials');
    const row = credentialsRow(admin, secret);
    for (const name of policies) {
      await expect(row).toContainText(name);
    }
    await open(admin, '/customize/netpolicies');
    await admin
      .getByRole('button', {
        name: `Replace the credential of ${policies[0]}`,
        exact: true,
      })
      .click();
    const replacement = admin.getByRole('dialog', {
      name: `Replace the credential of ${policies[0]}?`,
    });
    await replacement.getByRole('button', { name: 'Continue' }).click();
    await saveKey(admin, rotatedValue);
    await expect(replacement).toBeHidden({ timeout: 60_000 });
    await expectStoredValue(namespace, secret, rotatedValue, 'token');
    for (const name of policies) {
      const { stdout } = await kubectl([
        '-n',
        namespace,
        'get',
        'egresspolicy',
        name,
        '-o',
        'jsonpath={.spec.destinations[0].authentication.secretKeyRef}',
      ]);
      expect(JSON.parse(stdout)).toEqual({ name: secret, key: 'token' });
    }
    await checkPortalTraffic();
    await expectNoValuesInLogs();
  } finally {
    await kubectl([
      '-n',
      namespace,
      'delete',
      'egresspolicy',
      ...policies,
      '--ignore-not-found',
    ]);
    await kubectl([
      '-n',
      namespace,
      'delete',
      'secret',
      secret,
      '--ignore-not-found',
    ]);
  }
});

test('with organizations disabled a model takes its key in the popup and the credentials page is read-only', async ({
  admin,
}) => {
  test.skip(!KUBECONFIG, NEEDS_KUBECONFIG);
  test.skip(
    process.env.AGENTLAB_CREDENTIALS_MODE !== 'platform',
    'requires a lab configured with organizations disabled',
  );
  const namespace = 'kagent';
  const model = `e2e-platform-${stamp}`;
  test.setTimeout(5 * 60_000);
  expect(await labOrganizationNamespace()).toBeUndefined();
  const checkPortalTraffic = await trackPortalTraffic(admin);
  try {
    await prepareModel(admin, model);
    await admin.getByRole('button', { name: 'Save and enter key' }).click();
    await saveKey(admin, initialValue);
    await expect(admin.getByText(`Model "${model}" connected`)).toBeVisible({
      timeout: 60_000,
    });
    const secret = await modelSecret(namespace, model);
    expect(secret).toBeTruthy();
    await expectStoredValue(namespace, secret, initialValue);
    await open(admin, '/customize/credentials');
    const row = credentialsRow(admin, secret);
    await expect(row.getByText(model, { exact: true })).toBeVisible();
    await expect(row.getByText('Managed by the platform')).toBeVisible();
    await expect(
      admin.getByRole('button', { name: /^Replace the credential/ }),
    ).toHaveCount(0);
    await checkPortalTraffic();
    await expectNoValuesInLogs();
  } finally {
    const secret = await modelSecret(namespace, model);
    await kubectl([
      '-n',
      namespace,
      'delete',
      'modelconfig',
      model,
      '--ignore-not-found',
    ]);
    if (secret) {
      await kubectl([
        '-n',
        namespace,
        'delete',
        'secret',
        secret,
        '--ignore-not-found',
      ]);
    }
  }
});
