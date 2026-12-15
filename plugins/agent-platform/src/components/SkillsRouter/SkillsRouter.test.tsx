import type { ReactNode } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { screen } from '@testing-library/react';
// The NFS test app: `useRouteRef` from `@backstage/frontend-plugin-api` resolves
// against the new route-resolution API, which the classic test app lacks.
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { skillsRouteRef } from '../../routes';
import { SkillsRouter } from './SkillsRouter';

// The pages are irrelevant here — this is about which route claims which URL.
jest.mock('../SkillDetailPage', () => ({
  SkillDetailPage: () => <div>skill-detail</div>,
}));
jest.mock('../EditSkillPage', () => ({
  EditSkillPage: ({ splat }: { splat: string }) => (
    <div>{`skill-edit ${splat}`}</div>
  ),
}));
jest.mock('../AddSkillPage', () => ({
  AddSkillPage: () => <div>new-skill</div>,
}));

function mockPassThrough({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
jest.mock('../QueryClientProvider', () => ({
  QueryClientProvider: mockPassThrough,
}));
jest.mock('../AgentPlatformCookieAuth', () => ({
  AgentPlatformCookieAuth: mockPassThrough,
}));
jest.mock('../ModelConfigsProvider', () => ({
  ModelConfigsProvider: mockPassThrough,
}));
jest.mock('../AgentsDataProvider', () => ({
  AgentsDataProvider: mockPassThrough,
}));

let mockSkills: { repoUrl: string; path: string }[] = [];
jest.mock('../../hooks/useSkillCatalog', () => ({
  useSkillCatalog: () => ({ skills: mockSkills, isLoading: false }),
}));

function LocationProbe() {
  const { pathname, search, hash } = useLocation();
  return <div>{`at ${pathname}${search}${hash}`}</div>;
}

function renderTab(path: string) {
  return renderInTestApp(
    <Routes>
      <Route path="/customize/skills" element={<LocationProbe />} />
      <Route
        path="/customize/skills/*"
        element={
          <>
            <SkillsRouter />
            <LocationProbe />
          </>
        }
      />
    </Routes>,
    {
      initialRouteEntries: [path],
      mountedRoutes: { '/customize/skills': skillsRouteRef },
    },
  );
}

const SKILL = 'acme/skills/ticket-triage';

beforeEach(() => {
  mockSkills = [
    { repoUrl: 'https://github.com/acme/skills', path: 'ticket-triage' },
  ];
});

describe('SkillsRouter', () => {
  it('renders the add form at new', async () => {
    renderTab('/customize/skills/new');

    expect(await screen.findByText('new-skill')).toBeInTheDocument();
  });

  it.each(['', '/instructions', '/used-by'])(
    'renders the detail page at the skill + "%s"',
    async tab => {
      renderTab(`/customize/skills/${SKILL}${tab}`);

      expect(await screen.findByText('skill-detail')).toBeInTheDocument();
    },
  );

  it.each([
    [SKILL, SKILL],
    // A skill at the repository's root.
    ['acme/skills', 'acme/skills'],
    // A skill outside github.com.
    [
      '-/gitea.lab.local/lab/skills/-/ticket-triage',
      '-/gitea.lab.local/lab/skills/-/ticket-triage',
    ],
  ])('renders the edit form at %s/edit', async (path, splat) => {
    renderTab(`/customize/skills/${path}/edit`);

    expect(await screen.findByText(`skill-edit ${splat}`)).toBeInTheDocument();
    expect(screen.queryByText('skill-detail')).not.toBeInTheDocument();
  });

  it('keeps the page of a skill whose directory is named edit', async () => {
    mockSkills = [
      ...mockSkills,
      { repoUrl: 'https://github.com/acme/skills', path: 'ticket-triage/edit' },
    ];
    renderTab(`/customize/skills/${SKILL}/edit`);

    expect(await screen.findByText('skill-detail')).toBeInTheDocument();
    expect(screen.queryByText(/skill-edit/)).not.toBeInTheDocument();
  });

  it('reads <owner>/edit as the repository named edit, not an edit', async () => {
    renderTab('/customize/skills/acme/edit');

    expect(await screen.findByText('skill-detail')).toBeInTheDocument();
  });

  it.each([
    [`/customize/skills/edit/${SKILL}`, `/customize/skills/${SKILL}/edit`],
    [
      `/customize/skills/edit/${SKILL}?from=chat#top`,
      `/customize/skills/${SKILL}/edit?from=chat#top`,
    ],
    [
      '/customize/skills/edit/-/gitea.lab.local/lab/skills/-/ticket-triage/',
      '/customize/skills/-/gitea.lab.local/lab/skills/-/ticket-triage/edit',
    ],
    // The encoding of a segment stays as written.
    [
      '/customize/skills/edit/acme/skills/ticket%20triage',
      '/customize/skills/acme/skills/ticket%20triage/edit',
    ],
  ])('redirects the former edit address %s to %s', async (path, target) => {
    renderTab(path);

    expect(await screen.findByText(`at ${target}`)).toBeInTheDocument();
  });

  it('sends a former edit address that names no repository to the list', async () => {
    renderTab('/customize/skills/edit/acme');

    expect(await screen.findByText('at /customize/skills')).toBeInTheDocument();
  });
});
