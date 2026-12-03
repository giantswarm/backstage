import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShellScopeProvider } from '@giantswarm/backstage-plugin-ui-react';
import type { LlmUsageLine } from '../../../lib/llmUsage';
import { LlmByLineTable } from './LlmByLineTable';

const LINES: LlmUsageLine[] = [
  {
    id: 'private',
    kind: 'private',
    namespace: 'agents-acme',
    tokens: 3_000_000,
    calls: 60,
    costUsd: 3,
    sharePct: 75,
  },
  {
    id: 'public',
    kind: 'public',
    namespace: 'public-agents-acme',
    tokens: 1_000_000,
    calls: 20,
    costUsd: 1,
    sharePct: 25,
  },
];

describe('LlmByLineTable', () => {
  it('shows the private and the public line with their spend, and the Public badge on the public line only', async () => {
    render(
      <LlmByLineTable
        lines={LINES}
        owner={{ organization: 'acme', displayName: 'Acme' }}
      />,
      // The agent shell, whose info icons open their text on a press.
      { wrapper: ShellScopeProvider },
    );

    const [privateRow, publicRow] = screen.getAllByRole('row').slice(1);
    expect(within(privateRow).getByText('Private')).toBeInTheDocument();
    expect(within(privateRow).getByText('agents-acme')).toBeInTheDocument();
    expect(within(privateRow).getByText('$3.00')).toBeInTheDocument();
    expect(within(privateRow).getByText('75%')).toBeInTheDocument();
    expect(within(privateRow).queryByText('Public')).toBeNull();

    expect(within(publicRow).getByText('$1.00')).toBeInTheDocument();
    expect(within(publicRow).getByText('25%')).toBeInTheDocument();
    await userEvent.click(
      within(publicRow).getByRole('button', { name: 'What Public means' }),
    );
    expect(
      await screen.findByRole('dialog', { name: 'What Public means' }),
    ).toHaveTextContent(
      "Public: what the agents Acme shares with everyone on the environment spent, whoever ran them. It counts toward Acme's spend.",
    );
  });
});
