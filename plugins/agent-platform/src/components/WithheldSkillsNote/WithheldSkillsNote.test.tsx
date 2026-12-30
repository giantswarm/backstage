import type { PropsWithChildren } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MusterInputNotAcceptedError } from '@giantswarm/backstage-plugin-muster-react';

import { useSkillCatalog } from '../../hooks/useSkillCatalog';
import { useSkillSource, type SkillSource } from '../../hooks/useSkillSource';
import type { SkillManagerListing } from '../../lib/skillManager';
import { WithheldSkillsNote } from './WithheldSkillsNote';

jest.mock('../../hooks/useSkillSource', () => ({ useSkillSource: jest.fn() }));
jest.mock('@backstage/core-plugin-api', () => ({
  ...jest.requireActual('@backstage/core-plugin-api'),
  useApi: jest.fn(),
}));
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useSignedInConfig: () => ({ config: undefined, isLoading: false }),
}));

const NOTE = 'Connect GitLab (gitlab.example.com) to see private skills.';
const withheldListing: SkillManagerListing = {
  repositories: [],
  withheld: 1,
  grantRequired: { app: 'gitlab-example' },
  note: NOTE,
};
const fullListing: SkillManagerListing = {
  repositories: [
    {
      repoUrl: 'https://gitlab.example.com/platform/ai/team/skills',
      private: true,
      truncated: false,
      skills: [{ name: 'nested', description: '', path: 'skills/nested' }],
    },
  ],
};

const listSkills = jest.fn();
const connectAndListSkills = jest.fn();

/** The note over the catalog a page reads. */
function Page() {
  const { skills, withheld } = useSkillCatalog('graveler');
  return (
    <>
      <WithheldSkillsNote withheld={withheld} installation="graveler" />
      <ul>
        {skills.map(skill => (
          <li key={skill.name}>{skill.name}</li>
        ))}
      </ul>
    </>
  );
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<Page />, {
    wrapper: ({ children }: PropsWithChildren<{}>) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

beforeEach(() => {
  listSkills.mockReset().mockResolvedValue(withheldListing);
  connectAndListSkills.mockReset();
  jest.mocked(useSkillSource).mockReturnValue({
    kind: 'skill-manager',
    installation: 'graveler',
    client: { installation: 'graveler', listSkills, connectAndListSkills },
  } as unknown as SkillSource);
});

describe('WithheldSkillsNote', () => {
  it('lists the private skills once the person connected, asking only on their click', async () => {
    connectAndListSkills.mockResolvedValue(fullListing);
    renderPage();
    expect(await screen.findByText(NOTE)).toBeInTheDocument();
    expect(connectAndListSkills).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));

    expect(await screen.findByText('nested')).toBeInTheDocument();
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
    expect(listSkills).toHaveBeenCalledTimes(1);
  });

  it('keeps the note when the person cancels', async () => {
    connectAndListSkills.mockRejectedValue(
      new MusterInputNotAcceptedError('cancel'),
    );
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect' }),
    );
    await waitFor(() => expect(connectAndListSkills).toHaveBeenCalled());
    expect(
      await screen.findByRole('button', { name: 'Connect' }),
    ).toBeEnabled();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it('says why connecting failed and offers it again', async () => {
    connectAndListSkills.mockRejectedValue(new Error('GitLab answered 502'));
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect' }),
    );
    expect(await screen.findByText('GitLab answered 502')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Try again' }),
    ).toBeInTheDocument();
  });

  it('says so when skill-manager lists as before and asked for nothing', async () => {
    connectAndListSkills.mockResolvedValue(withheldListing);
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect' }),
    );
    expect(
      await screen.findByText(/graveler did not ask for the sign-in/),
    ).toBeInTheDocument();
  });

  it('asks for the next host once one is connected', async () => {
    const next = 'Connect GitLab (git.example.org) to see private skills.';
    connectAndListSkills.mockResolvedValue({
      ...fullListing,
      withheld: 1,
      grantRequired: { app: 'gitlab-other' },
      note: next,
    });
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect' }),
    );
    expect(await screen.findByText(next)).toBeInTheDocument();
    expect(screen.getByText('nested')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect' })).toBeEnabled();
  });

  it('offers nothing to connect where the person has no access', async () => {
    listSkills.mockResolvedValue({
      repositories: [],
      withheld: 1,
      note: 'You cannot read them.',
    });
    renderPage();
    expect(
      await screen.findByText('You cannot read them.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
