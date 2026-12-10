import { PropsWithChildren } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  musterApiRef,
  type MusterApi,
} from '@giantswarm/backstage-plugin-muster-react';

import { type MargeResult } from '../../lib/marge';
import { SweepDialog } from './SweepDialog';

const callTool = jest.fn();
const listServers = jest.fn();
// A sweep streams its progress; the stand-in answers it as callTool does.
const callToolWithProgress = (
  name: string,
  args: Record<string, unknown>,
  { installation }: { installation?: string },
) => callTool(name, args, installation);
const musterApi = {
  callTool,
  callToolWithProgress,
  listServers,
} as unknown as MusterApi;

const summary = {
  total: 1,
  merged: 0,
  auto_merge: 0,
  remedied: 0,
  failed: 0,
  security_failures: 0,
  ci_unavailable: 0,
  ci_no_verdict: 0,
  stale: 0,
  refreshed: 0,
  cancelled: 0,
  retried: 0,
  obsolete: 0,
  waiting: 0,
  skipped: 0,
  eligible: 1,
  unclassified: 0,
};

const previewOf = (repo: string, number: number): MargeResult => ({
  summary,
  eligible: [
    {
      owner: 'giantswarm',
      repo,
      number,
      title: 'chore(deps): update dependency typescript to v5.9.3',
      url: `https://github.com/giantswarm/${repo}/pull/${number}`,
      status: 'Eligible',
      kind: 'renovate',
      detail: 'dry-run: would approve, merge (squash)',
      policy: {
        sweep: true,
        update_types: { renovate: ['patch'] },
        rescue: {
          enabled: true,
          weekly: 5,
          budget_enforced: false,
          rescues_dispatched: false,
          confirm: 'per-sweep',
        },
        concurrency: { per_team: 1, per_repo: 1 },
      },
    },
  ],
});

/** What Chrome's fetch rejects with when the connection closes under it. */
const connectionLost = () =>
  new TypeError('Failed to fetch (devportal.giantswarm.io)');

const sweepsOf = (team: string) =>
  callTool.mock.calls.filter(([, args]) => args.team === team);

function renderDialog(prsByTeam: Record<string, string[]>) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: PropsWithChildren<{}>) => (
    <TestApiProvider apis={[[musterApiRef, musterApi]]}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </TestApiProvider>
  );
  render(
    <SweepDialog
      installation="gazelle"
      prsByTeam={prsByTeam}
      isOpen
      onOpenChange={jest.fn()}
    />,
    { wrapper },
  );
}

beforeEach(() => {
  callTool.mockReset();
  listServers.mockReset();
});

describe('SweepDialog', () => {
  it('previews every team in view, one call each, and applies to the previewed PRs', async () => {
    callTool.mockImplementation((_tool, args: { team: string }) =>
      Promise.resolve(
        args.team === 'bumblebee'
          ? previewOf('backstage', 2250)
          : previewOf('happa', 7),
      ),
    );

    renderDialog({
      bumblebee: ['giantswarm/backstage#2250'],
      planeteers: ['giantswarm/happa#7'],
    });

    // A person in two teams gets both previewed: a sweep runs under one
    // team's policy, so two teams are two calls.
    await waitFor(() => expect(callTool).toHaveBeenCalledTimes(2));
    // The preview is narrowed to the PRs the page handed over, so a filtered
    // view is previewed as it reads and not as the whole team.
    expect(callTool).toHaveBeenCalledWith(
      'x_marge_sweep',
      expect.objectContaining({
        team: 'bumblebee',
        prs: ['giantswarm/backstage#2250'],
        dry_run: true,
      }),
      'gazelle',
    );
    expect(callTool).toHaveBeenCalledWith(
      'x_marge_sweep',
      expect.objectContaining({
        team: 'planeteers',
        prs: ['giantswarm/happa#7'],
        dry_run: true,
      }),
      'gazelle',
    );
    expect(await screen.findByText('bumblebee')).toBeInTheDocument();
    expect(await screen.findByText('planeteers')).toBeInTheDocument();

    const confirm = await screen.findByRole('button', { name: 'Apply sweep' });
    await waitFor(() => expect(confirm).toBeEnabled());
    await userEvent.click(confirm);

    await waitFor(() =>
      expect(callTool).toHaveBeenCalledWith(
        'x_marge_sweep',
        expect.objectContaining({
          team: 'planeteers',
          prs: ['giantswarm/happa#7'],
          dry_run: false,
        }),
        'gazelle',
      ),
    );
    expect(await screen.findByText('Applied')).toBeInTheDocument();
  });

  it('keeps one team’s refusal to that team', async () => {
    callTool.mockImplementation((_tool, args: { team: string }) =>
      args.team === 'planeteers'
        ? Promise.reject(new Error('no team file for "planeteers"'))
        : Promise.resolve(previewOf('backstage', 2250)),
    );

    renderDialog({
      bumblebee: ['giantswarm/backstage#2250'],
      planeteers: ['giantswarm/happa#7'],
    });

    expect(
      await screen.findByText('marge refused the run for planeteers'),
    ).toBeInTheDocument();
    // The team that answered is still previewed and still applicable.
    const confirm = await screen.findByRole('button', { name: 'Apply sweep' });
    await waitFor(() => expect(confirm).toBeEnabled());
  });

  it('previews again only the team whose answer was lost', async () => {
    let lost = true;
    callTool.mockImplementation((_tool, args: { team: string }) => {
      if (args.team === 'planeteers' && lost) {
        lost = false;
        return Promise.reject(connectionLost());
      }
      return Promise.resolve(
        args.team === 'bumblebee'
          ? previewOf('backstage', 2250)
          : previewOf('happa', 7),
      );
    });

    renderDialog({
      bumblebee: ['giantswarm/backstage#2250'],
      planeteers: ['giantswarm/happa#7'],
    });

    expect(
      await screen.findByText(
        'The connection dropped before marge answered for planeteers',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('It was only a preview, so nothing changed.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/marge refused/)).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: '#2250 (opens in a new tab)' }),
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Preview again' }),
    );

    expect(
      await screen.findByRole('link', { name: '#7 (opens in a new tab)' }),
    ).toBeInTheDocument();
    expect(sweepsOf('planeteers')).toHaveLength(2);
    expect(sweepsOf('bumblebee')).toHaveLength(1);
    expect(
      screen.getByRole('link', { name: '#2250 (opens in a new tab)' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/The connection dropped/),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/Apply runs exactly this, on the 2 PRs listed/),
    ).toBeInTheDocument();
  });

  it('reports an apply whose answer was lost as an unknown outcome', async () => {
    callTool.mockImplementation((_tool, args: { dry_run: boolean }) =>
      args.dry_run
        ? Promise.resolve(previewOf('backstage', 2250))
        : Promise.reject(connectionLost()),
    );

    renderDialog({ bumblebee: ['giantswarm/backstage#2250'] });

    const confirm = await screen.findByRole('button', {
      name: 'Apply to this PR',
    });
    await waitFor(() => expect(confirm).toBeEnabled());
    await userEvent.click(confirm);

    expect(
      await screen.findByText(
        'The connection dropped before marge answered for bumblebee',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/The outcome is unknown/)).toBeInTheDocument();
    expect(screen.queryByText('Applied')).not.toBeInTheDocument();
    expect(screen.queryByText(/nothing changed/)).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', {
        name: 'giantswarm/backstage#2250 (opens in a new tab)',
      }),
    ).toHaveAttribute(
      'href',
      'https://github.com/giantswarm/backstage/pull/2250',
    );
  });
  it('reports a preview stopped at the rate limit, and holds Apply until the reset', async () => {
    const resetAt = new Date(Date.now() + 30 * 60_000);
    const stopped = previewOf('backstage', 2250);
    callTool.mockImplementation(() =>
      Promise.resolve({
        ...stopped,
        summary: { ...summary, total: 2, not_reached: 1 },
        not_reached: [
          {
            ...stopped.eligible![0],
            number: 2251,
            url: 'https://github.com/giantswarm/backstage/pull/2251',
            status: 'Pending',
          },
        ],
        rate_limit: { reset_at: resetAt.toISOString() },
      } satisfies MargeResult),
    );

    renderDialog({
      bumblebee: ['giantswarm/backstage#2250', 'giantswarm/backstage#2251'],
    });

    expect(
      await screen.findByText(/^Your GitHub API budget is spent until /),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/left 1 PR undecided; they keep the class they had/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply sweep' })).toBeDisabled();
  });
});
