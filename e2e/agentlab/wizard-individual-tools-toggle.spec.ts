import {
  expect,
  expectWizardStep,
  fillAgentDetails,
  open,
  test,
} from './fixtures';

/**
 * The Tools step's "Choose individual tools instead" link opens the
 * individual tools right below it, and "Hide individual tools" closes them.
 * How it asks (the approval settings) comes after them, so it never pushes
 * the opened catalogue out of view.
 */
test('the individual tools open right below their link and close again', async ({
  admin,
}) => {
  test.setTimeout(180_000);
  await open(admin, '/customize/agents/new');
  await fillAgentDetails(admin, {
    name: 'E2E Individual Tools',
    description: 'Toggle check of the Playwright suite; never created.',
    instructions: 'You are a test agent.',
  });
  await admin.getByRole('button', { name: 'Continue' }).first().click();
  await expectWizardStep(admin, 'Skills');
  await admin.getByRole('button', { name: 'Continue' }).first().click();
  await expectWizardStep(admin, 'Tools');

  await admin
    .getByRole('radio', { name: 'Only the tools I choose below', exact: true })
    .check();
  // A selection, so How it asks shows below the connectors as well.
  await admin
    .getByRole('radiogroup', { name: 'Access to Agent Manager' })
    .getByRole('radio', { name: 'Read-only', exact: true })
    .check();
  const choose = admin.getByRole('button', {
    name: 'Choose individual tools instead',
    exact: true,
  });
  await choose.click();

  const heading = admin.getByRole('heading', {
    name: 'Individual tools',
    exact: true,
  });
  await expect(heading).toBeInViewport();
  await admin.screenshot({
    path: test.info().outputPath('individual-tools-open.png'),
  });

  const approval = admin.getByRole('heading', {
    name: 'How it asks',
    exact: true,
  });
  if (await approval.count()) {
    const [toolsBox, approvalBox] = await Promise.all([
      heading.boundingBox(),
      approval.boundingBox(),
    ]);
    expect(toolsBox!.y).toBeLessThan(approvalBox!.y);
  }

  await admin
    .getByRole('button', { name: 'Hide individual tools', exact: true })
    .click();
  await expect(heading).toHaveCount(0);
  await expect(choose).toBeVisible();
});
