import { renderInTestApp } from '@backstage/frontend-test-utils';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { EgressPolicyTarget } from '../../hooks/useEgressPolicyAccess';
import type { NetworkPolicyRow } from '../../hooks/useNetworkPolicies';
import type { CommitResult } from '../../lib/resourceResults';
import { EgressPolicyDialog } from './EgressPolicyDialog';

const mockMutate = jest.fn();
let mockCommit: CommitResult | undefined;
jest.mock('../../hooks/useSaveEgressPolicy', () => ({
  useSaveEgressPolicy: () => ({
    data: mockCommit ? { commit: mockCommit } : undefined,
    isPending: false,
    mutate: mockMutate,
    reset: jest.fn(),
  }),
}));
jest.mock('../../hooks/useOrganizationContentMode', () => ({
  useOrganizationContentModeOf: () => (mockCommit ? 'commit' : 'apply'),
}));

const TARGET: EgressPolicyTarget = {
  installation: 'meadow',
  namespace: 'agents-payments',
  kind: 'organization',
  owner: 'agents-payments',
  ownerName: 'Payments',
  organization: { organization: 'payments', namespace: 'agents-payments' },
};

const POLICY: NetworkPolicyRow = {
  name: 'outbound',
  id: 'outbound',
  installation: TARGET.installation,
  namespace: TARGET.namespace,
  source: TARGET,
  destinations: [
    { origin: 'https://docs.example.com' },
    {
      origin: 'https://api.example.com',
      credentialHeader: 'Authorization',
      credentialPrefix: 'Bearer ',
      credentialSecret: 'tenant-credential-payments',
      credentialKey: 'token',
    },
    { origin: 'tls://db.example.com:5432' },
  ],
};

function renderDialog(policy?: NetworkPolicyRow) {
  renderInTestApp(
    <EgressPolicyDialog
      targets={[TARGET]}
      policy={policy}
      onClose={jest.fn()}
    />,
  );
  return within(screen.getByRole('dialog'));
}

beforeEach(() => {
  mockMutate.mockReset();
  mockCommit = undefined;
});

it('reveals missing fields on submit and sends a create using only names', async () => {
  const user = userEvent.setup();
  const dialog = renderDialog();
  const name = dialog.getByRole('textbox', { name: 'Name' });
  await user.tab();
  expect(dialog.queryByText('Enter a policy name.')).toBeNull();
  await user.click(dialog.getByRole('button', { name: 'Save network policy' }));
  expect(dialog.getByText('Enter a policy name.')).toBeVisible();
  expect(dialog.getByText('Enter an origin.')).toBeVisible();
  expect(name).toHaveFocus();
  await user.type(name, 'outbound');
  expect(dialog.queryByText('Enter a policy name.')).toBeNull();
  await user.type(
    dialog.getByRole('textbox', { name: 'Origin 1' }),
    'https://api.example.com',
  );
  await user.click(
    dialog.getByRole('checkbox', { name: 'Send a credential to this origin' }),
  );
  await user.type(
    dialog.getByRole('textbox', { name: 'Credential header' }),
    'Authorization',
  );
  await user.click(dialog.getByRole('button', { name: 'Save network policy' }));
  expect(mockMutate).toHaveBeenCalledWith(
    {
      target: TARGET,
      name: 'outbound',
      original: undefined,
      destinations: [
        {
          origin: 'https://api.example.com',
          credentialHeader: 'Authorization',
        },
      ],
    },
    expect.anything(),
  );
});

it('retains the untouched credential reference, prefix and TLS origin on edit', async () => {
  const user = userEvent.setup();
  const dialog = renderDialog(POLICY);
  const origin = dialog.getByRole('textbox', { name: 'Origin 1' });
  await user.clear(origin);
  await user.type(origin, 'http://other.example.com');
  await user.click(dialog.getByRole('button', { name: 'Save network policy' }));
  expect(mockMutate).toHaveBeenCalledWith(
    {
      target: TARGET,
      name: POLICY.name,
      original: POLICY.destinations,
      destinations: [
        { origin: 'http://other.example.com' },
        ...POLICY.destinations.slice(1),
      ],
    },
    expect.anything(),
  );
});

it('shows the opened pull request', () => {
  mockCommit = {
    pullRequest: 'https://github.com/example/proof/pull/42',
    number: 42,
  };
  const dialog = renderDialog(POLICY);
  expect(
    dialog.getByRole('link', { name: /Review pull request/ }),
  ).toHaveAttribute('href', mockCommit.pullRequest);
  expect(
    dialog.queryByRole('button', { name: 'Save network policy' }),
  ).toBeNull();
});
