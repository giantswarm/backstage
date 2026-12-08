import { ReactNode, useEffect } from 'react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, screen, within } from '@testing-library/react';
import userEvent, {
  PointerEventsCheckLevel,
} from '@testing-library/user-event';

import { agentsRouteRef } from '../../routes';
import { canonicalSkillId, type DiscoveredSkill } from '../../lib/skills';
import { pluginEntryOf, type DiscoveredPlugin } from '../../lib/plugins';
import { NewAgentFormProvider, useNewAgentForm } from '../NewAgentFormProvider';
import { NewAgentSkillsPage } from './NewAgentSkillsPage';

// Header actions land in the shared plugin header, outside this tree; the page
// renders the same actions in its footer card.
jest.mock('@giantswarm/backstage-plugin-ui-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-ui-react'),
  useProvidePageHeaderActions: jest.fn(),
}));

const HEAD = 'cb1fb768ba1d1b1e62c6e0b32c39a6b4bd3b58a1';
const OTHER = '9f2c1a7e0b4d6c8a2e1f3b5d7c9a1b3d5e7f9a1b';

const SKILLS: DiscoveredSkill[] = [
  {
    name: 'Incident responder',
    description: 'Triage an incident.',
    repoUrl: 'https://github.com/giantswarm/agent-skills',
    path: 'incident',
    ref: 'main',
    commit: HEAD,
  },
  {
    name: 'PR review',
    description: 'Review pull requests.',
    repoUrl: 'https://github.com/giantswarm/claude-code',
    path: 'plugins/gs-base/skills/pr-review',
    ref: 'master',
    commit: OTHER,
  },
];

const PLUGINS: DiscoveredPlugin[] = [
  {
    name: 'review',
    repoUrl: 'https://github.com/giantswarm/agent-skills',
    path: 'plugins/review',
    ref: 'main',
    commit: HEAD,
    format: 'agent-plugins',
    skills: [
      { name: 'go-review', description: 'Reviews Go.' },
      { name: 'Incident responder', description: '' },
    ],
  },
  {
    name: 'commits',
    repoUrl: 'https://github.com/giantswarm/claude-code',
    path: 'plugins/commits',
    ref: 'master',
    commit: OTHER,
    format: 'claude-code',
    skills: [],
  },
];

const RESOLVED = {
  skills: SKILLS,
  plugins: [] as DiscoveredPlugin[],
  isLoading: false,
  error: null,
  hasRepositories: true,
  failedRepositories: [],
  failureMessages: {} as Record<string, string>,
  truncated: false,
  privateRepositories: new Set<string>() as ReadonlySet<string>,
};

// Mutable so a test can flip it to loading. The `mock` prefix is what lets
// jest.mock's factory reference it.
const mockCatalog = { ...RESOLVED };

jest.mock('../../hooks/useSkillCatalog', () => ({
  useSkillCatalog: () => mockCatalog,
}));

// The agents the Usage filter reads: rows carry the canonical ids of the
// skills they mount. Loaded and empty unless a test says otherwise.
const mockAgents: {
  rows: { skillIds?: string[] }[];
  isLoading: boolean;
} = { rows: [], isLoading: false };

jest.mock('../AgentsDataProvider', () => ({
  ...jest.requireActual('../AgentsDataProvider'),
  AgentsDataProvider: ({ children }: { children: ReactNode }) => children,
  useAgents: () => mockAgents,
}));

// get_info of the installation's agent-manager: what the private-skills note
// reads. Undefined (not read) unless a test sets it.
let mockAgentManagerInfo: Record<string, unknown> | undefined;
jest.mock('../../hooks/useAgentManager', () => ({
  ...jest.requireActual('../../hooks/useAgentManager'),
  useAgentManagerInfo: () => ({
    info: mockAgentManagerInfo,
    isLoading: false,
    error: null,
    canRead: true,
    refetch: jest.fn(),
  }),
}));

// The runtime of the agent's Harness, which decides the plugins offered.
// Claude Code unless a test says otherwise; `setRuntime` re-renders the step.
const mockRuntime: {
  value: string | undefined;
  listeners: Set<() => void>;
} = { value: 'claude', listeners: new Set() };
jest.mock('../../hooks/useFormHarnessRuntime', () => ({
  useFormHarnessRuntime: () => {
    const { useEffect: useMountEffect, useReducer } =
      jest.requireActual('react');
    const [, rerender] = useReducer((n: number) => n + 1, 0);
    useMountEffect(() => {
      mockRuntime.listeners.add(rerender);
      return () => {
        mockRuntime.listeners.delete(rerender);
      };
    }, []);
    return { runtime: mockRuntime.value };
  },
}));
function setRuntime(runtime: string | undefined) {
  act(() => {
    mockRuntime.value = runtime;
    mockRuntime.listeners.forEach(listener => listener());
  });
}

jest.mock('../ModelConfigsProvider', () => ({
  ...jest.requireActual('../ModelConfigsProvider'),
  ModelConfigsProvider: ({ children }: { children: ReactNode }) => children,
}));

beforeEach(() => {
  mockAgentManagerInfo = undefined;
  mockRuntime.value = 'claude';
  Object.assign(mockCatalog, RESOLVED);
  Object.assign(mockAgents, { rows: [], isLoading: false });
});

/** A filter's dropdown; `hidden` keeps it readable while its list is open. */
function filterDropdown(field: string) {
  return screen.getByRole('button', {
    name: new RegExp(`Filter by ${field}`),
    hidden: true,
  });
}

/** A filter dropdown's options, as "label count", read and closed again. */
async function filterOptions(field: string) {
  await userEvent.click(filterDropdown(field));
  const options = within(await screen.findByRole('listbox'))
    .getAllByRole('option')
    .map(option => option.textContent);
  await userEvent.keyboard('{Escape}');
  return options;
}

/** Toggles one option of a filter dropdown. */
async function pickFilter(field: string, option: string) {
  await userEvent.click(filterDropdown(field));
  await userEvent.click(await screen.findByRole('option', { name: option }));
  await userEvent.keyboard('{Escape}');
}

/** Fills the step-1 fields the skills step requires, then renders its child. */
function Seed({ children }: { children: ReactNode }) {
  const {
    setName,
    setInstallation,
    setTenantChoices,
    selectModelConfig,
    isComplete,
  } = useNewAgentForm();
  useEffect(() => {
    setName('Reviewer');
    setInstallation('gazelle');
    setTenantChoices(['kagent']);
    selectModelConfig('opus', 'kagent');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return isComplete ? <>{children}</> : null;
}

/** Exposes the selected skills' pins for assertions on the step's output. */
function SelectionProbe() {
  const { state } = useNewAgentForm();
  return (
    <output data-testid="selection">
      {state.selectedSkills
        .map(skill => `${skill.path}@${skill.commit}`)
        .join(' | ')}
    </output>
  );
}

/** Exposes the picked plugins as agent-manager receives them. */
function PluginProbe() {
  const { state } = useNewAgentForm();
  return (
    <output data-testid="plugins">
      {JSON.stringify(state.selectedPlugins.map(pluginEntryOf))}
    </output>
  );
}

async function renderStep() {
  return renderInTestApp(
    <QueryClientProvider client={new QueryClient()}>
      <NewAgentFormProvider>
        <Seed>
          <NewAgentSkillsPage />
          <SelectionProbe />
          <PluginProbe />
        </Seed>
      </NewAgentFormProvider>
    </QueryClientProvider>,
    { mountedRoutes: { '/customize/agents': agentsRouteRef } },
  );
}

describe('NewAgentSkillsPage', () => {
  describe('a private skill repository', () => {
    beforeEach(() => {
      mockCatalog.privateRepositories = new Set([
        'https://github.com/giantswarm/claude-code',
      ]);
    });

    it('marks the private repository and its skills', async () => {
      await renderStep();

      expect(
        await screen.findByRole('checkbox', { name: 'Skill PR review' }),
      ).toHaveTextContent('giantswarm/claude-code · private');
      expect(
        screen.getByRole('checkbox', { name: 'Skill Incident responder' }),
      ).not.toHaveTextContent('private');
    });

    it('names the installation credential once a private skill is picked', async () => {
      mockAgentManagerInfo = { skillsGitAuthSecretName: 'skills-token' };
      const user = userEvent.setup();
      await renderStep();

      await user.click(
        await screen.findByRole('checkbox', {
          name: 'Skill Incident responder',
        }),
      );
      expect(screen.queryByText('Private skills')).not.toBeInTheDocument();

      await user.click(
        screen.getByRole('checkbox', { name: 'Skill PR review' }),
      );
      expect(screen.getByText('Private skills')).toBeInTheDocument();
      expect(
        screen.getByText(/credential Secret skills-token/),
      ).toBeInTheDocument();
    });

    it('warns, and lets the person go on, when the installation has no credential', async () => {
      mockAgentManagerInfo = {};
      const user = userEvent.setup();
      await renderStep();

      await user.click(
        await screen.findByRole('checkbox', { name: 'Skill PR review' }),
      );

      expect(
        screen.getByText('No credential for private skills'),
      ).toBeInTheDocument();
      expect(screen.getByTestId('selection')).toHaveTextContent(
        'plugins/gs-base/skills/pr-review',
      );
    });
  });

  it('shows the commit each skill is pinned to, next to its branch', async () => {
    await renderStep();

    const incident = await screen.findByRole('checkbox', {
      name: 'Skill Incident responder',
    });
    expect(incident).toHaveTextContent('main @cb1fb76');
    expect(
      screen.getByLabelText('Pinned to commit cb1fb76 of main'),
    ).toBeInTheDocument();

    const review = screen.getByRole('checkbox', { name: 'Skill PR review' });
    expect(review).toHaveTextContent('master @9f2c1a7');
  });

  it('carries the full commit into the form model when a skill is picked', async () => {
    const user = userEvent.setup();
    await renderStep();

    await user.click(
      await screen.findByRole('checkbox', { name: 'Skill Incident responder' }),
    );

    expect(screen.getByTestId('selection')).toHaveTextContent(
      `incident@${HEAD}`,
    );
    // A branch name is never what is selected.
    expect(screen.getByTestId('selection')).not.toHaveTextContent('main');
    // At two skills every card shows its own state; no count above them.
    expect(
      screen.getByRole('checkbox', { name: 'Skill Incident responder' }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByText(/selected$/)).not.toBeInTheDocument();
  });

  it('shows a progress bar while the catalogue is being discovered', async () => {
    Object.assign(mockCatalog, { skills: [], isLoading: true });
    await renderStep();

    expect(await screen.findByText('Discovering skills…')).toBeInTheDocument();
    // `Progress` renders a hidden placeholder for its first 250ms, so the bar
    // itself is what has to be waited for -- a `progress` test id matches either.
    expect(
      await screen.findByRole('progressbar', { name: 'Discovering skills…' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('leaves a description that fits alone', async () => {
    await renderStep();

    await screen.findByRole('checkbox', { name: 'Skill Incident responder' });
    expect(
      screen.queryByRole('button', { name: /Show more of/ }),
    ).not.toBeInTheDocument();
  });

  describe('when a description is cut off by the clamp', () => {
    // The shim in setupTests is a no-op, so nothing would ever be re-measured.
    // A controllable one lets a test do what a browser does when the clamp is
    // lifted and the paragraph changes height.
    const resizeCallbacks = new Set<(entries: ResizeObserverEntry[]) => void>();
    // With an (empty) entry list, as a browser calls them: react-aria's own
    // observers (the filter dropdowns') read it.
    const flushResizeObservers = () =>
      act(() => {
        resizeCallbacks.forEach(callback => callback([]));
      });
    const RealResizeObserver = globalThis.ResizeObserver;

    beforeEach(() => {
      globalThis.ResizeObserver = class {
        constructor(
          private readonly callback: (entries: ResizeObserverEntry[]) => void,
        ) {}
        observe() {
          resizeCallbacks.add(this.callback);
        }
        unobserve() {}
        disconnect() {
          resizeCallbacks.delete(this.callback);
        }
      } as unknown as typeof ResizeObserver;
    });

    afterEach(() => {
      resizeCallbacks.clear();
      globalThis.ResizeObserver = RealResizeObserver;
    });

    // jsdom lays nothing out, so the measurement `useIsTruncated` makes always
    // comes back "fits". Overflow is what the toggle exists for. Only a clamped
    // element overflows, which is what makes expanding measurable: it is the
    // state the toggle has to survive to still be there for *Show less*.
    beforeEach(() => {
      Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
        configurable: true,
        get(this: HTMLElement) {
          const className = this.getAttribute('class') ?? '';
          return className.includes('clamped') ? 120 : 40;
        },
      });
      Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
        configurable: true,
        value: 40,
      });
    });

    afterEach(() => {
      // @ts-expect-error -- restores jsdom's own getter on Element.prototype.
      delete HTMLElement.prototype.scrollHeight;
      // @ts-expect-error -- ditto.
      delete HTMLElement.prototype.clientHeight;
    });

    it("reveals the rest on click, from outside the card's checkbox", async () => {
      // The toggle is `pointer-events: none` until its card is hovered, and
      // jsdom applies no `:hover` state -- so the check has to come off, or
      // every click on it is refused for a reason that only exists in the test.
      const user = userEvent.setup({
        pointerEventsCheck: PointerEventsCheckLevel.Never,
      });
      await renderStep();

      const toggle = await screen.findByRole('button', {
        name: 'Show more of Incident responder',
      });
      // A control inside the checkbox would be invalid markup, and
      // role="checkbox" would make it presentational to assistive tech.
      const card = screen.getByRole('checkbox', {
        name: 'Skill Incident responder',
      });
      expect(card).not.toContainElement(toggle);

      await user.click(toggle);
      // What the browser does next: the text is no longer clamped, so the
      // paragraph grows and measures as fitting.
      flushResizeObservers();

      const collapse = await screen.findByRole('button', {
        name: 'Show less of Incident responder',
      });
      expect(collapse).toHaveAttribute('aria-expanded', 'true');
      // Revealing a description must not select the skill.
      expect(screen.getByTestId('selection')).toHaveTextContent('');

      // The toggle has to survive that measurement, or it is pulled out from
      // under the pointer -- and from under the keyboard focus that is on it --
      // until the clamp is back and the observer has fired again.
      await user.click(collapse);

      expect(
        await screen.findByRole('button', {
          name: 'Show more of Incident responder',
        }),
      ).toBeInTheDocument();
    });

    it("points the card's description at the text it describes", async () => {
      await renderStep();

      const card = await screen.findByRole('checkbox', {
        name: 'Skill Incident responder',
      });
      const describedBy = card.getAttribute('aria-describedby');
      expect(describedBy).toBeTruthy();
      expect(document.getElementById(describedBy!)).toHaveTextContent(
        'Triage an incident.',
      );
    });
  });

  describe('at the scale of the catalogue', () => {
    const REPO_A = 'https://github.com/giantswarm/agent-skills';
    const REPO_B = 'https://github.com/giantswarm/claude-code';
    const REPO_C = 'https://github.com/giantswarm/more-skills';

    /** `count` loose skills in `repoUrl`, named `<prefix> 001` and on. */
    const skillsIn = (repoUrl: string, count: number, prefix: string) =>
      Array.from({ length: count }, (_, i): DiscoveredSkill => ({
        name: `${prefix} ${String(i + 1).padStart(3, '0')}`,
        description: `Skill number ${i + 1}.`,
        repoUrl,
        path: `${prefix.toLowerCase()}-${i + 1}`,
        ref: 'main',
        commit: HEAD,
      }));

    it('shows two skills of one repository as a plain grid', async () => {
      Object.assign(mockCatalog, { skills: skillsIn(REPO_A, 2, 'Alpha') });
      await renderStep();

      expect(
        await screen.findAllByRole('checkbox', { name: /^Skill Alpha/ }),
      ).toHaveLength(2);
      // No search, no count, no accordion around the only repository, and
      // no paging chrome.
      expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
      expect(screen.queryByText(/selected$/)).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /agent-skills/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /^Show \d+ more/ }),
      ).not.toBeInTheDocument();
      expect(screen.queryByText(/skills shown/)).not.toBeInTheDocument();
    });

    it('opens every repository of a short catalogue', async () => {
      await renderStep();

      // Two repositories, two skills: both open, both cards on screen.
      expect(
        await screen.findByRole('checkbox', {
          name: 'Skill Incident responder',
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('checkbox', { name: 'Skill PR review' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    });

    it('windows 300 skills of one repository, with search', async () => {
      const user = userEvent.setup();
      Object.assign(mockCatalog, { skills: skillsIn(REPO_A, 300, 'Alpha') });
      await renderStep();

      expect(
        await screen.findAllByRole('checkbox', { name: /^Skill Alpha/ }),
      ).toHaveLength(20);
      expect(screen.getByRole('searchbox')).toBeInTheDocument();
      expect(screen.getByText('0 selected')).toBeInTheDocument();
      // Still flat: one repository needs no accordion, however long.
      expect(
        screen.queryByRole('button', { name: /agent-skills/ }),
      ).not.toBeInTheDocument();
      expect(screen.getByText('20 skills shown, 280 more')).toBeInTheDocument();

      await user.click(
        screen.getByRole('button', { name: 'Show 20 more skills' }),
      );
      expect(
        screen.getAllByRole('checkbox', { name: /^Skill Alpha/ }),
      ).toHaveLength(40);

      // A search starts the matches at their first page.
      await user.type(screen.getByRole('searchbox'), 'Alpha 25');
      expect(
        screen.getByRole('checkbox', { name: 'Skill Alpha 250' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('checkbox', { name: 'Skill Alpha 001' }),
      ).not.toBeInTheDocument();
    });

    it('opens 300 skills across repositories as their counts', async () => {
      const user = userEvent.setup();
      Object.assign(mockCatalog, {
        skills: [
          ...skillsIn(REPO_A, 100, 'Alpha'),
          ...skillsIn(REPO_B, 100, 'Beta'),
          ...skillsIn(REPO_C, 100, 'Gamma'),
        ],
      });
      await renderStep();

      const alpha = await screen.findByRole('button', {
        name: /giantswarm\/agent-skills \(100\)/,
      });
      expect(
        screen.getByRole('button', { name: /giantswarm\/claude-code \(100\)/ }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /giantswarm\/more-skills \(100\)/ }),
      ).toBeInTheDocument();
      // Collapsed, and a collapsed repository mounts none of its cards.
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
      expect(screen.getByRole('searchbox')).toBeInTheDocument();

      // Opening one shows its first page only.
      await user.click(alpha);
      expect(
        screen.getAllByRole('checkbox', { name: /^Skill Alpha/ }),
      ).toHaveLength(20);
      expect(
        screen.getByRole('button', { name: 'Show 20 more skills' }),
      ).toBeInTheDocument();

      // A pick is counted on the repository's trigger, so a collapsed one
      // still says it holds part of the selection.
      await user.click(
        screen.getByRole('checkbox', { name: 'Skill Alpha 001' }),
      );
      expect(screen.getByText('1 selected')).toBeInTheDocument();
      await user.click(alpha);
      expect(
        screen.getByRole('button', {
          name: /giantswarm\/agent-skills \(100 · 1 selected\)/,
        }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

      // A search opens every repository it matched in.
      await user.type(screen.getByRole('searchbox'), 'Gamma 042');
      expect(
        await screen.findByRole('checkbox', { name: 'Skill Gamma 042' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /agent-skills/ }),
      ).not.toBeInTheDocument();
    });

    describe('filters, as on Customize → Skills (T49, T64)', () => {
      it('offers no filters over three unused skills of one repository', async () => {
        Object.assign(mockCatalog, { skills: skillsIn(REPO_A, 3, 'Alpha') });
        await renderStep();

        await screen.findAllByRole('checkbox', { name: /^Skill Alpha/ });
        // One source and one usage for all: nothing to choose.
        expect(
          screen.queryByRole('group', { name: 'Filters' }),
        ).not.toBeInTheDocument();
        expect(
          screen.getAllByRole('checkbox', { name: /^Skill Alpha/ }),
        ).toHaveLength(3);
      });

      it('filters three skills by usage, and clears', async () => {
        const user = userEvent.setup();
        const skills = skillsIn(REPO_A, 3, 'Alpha');
        Object.assign(mockCatalog, { skills });
        Object.assign(mockAgents, {
          rows: [{ skillIds: [canonicalSkillId(skills[0])] }],
        });
        await renderStep();

        await screen.findAllByRole('checkbox', { name: /^Skill Alpha/ });
        expect(await filterOptions('usage')).toEqual([
          'Used by agents 1',
          'Not used 2',
        ]);
        // One repository: no Source dropdown.
        expect(
          screen.queryByRole('button', { name: /Filter by source/ }),
        ).not.toBeInTheDocument();

        await user.click(
          screen.getByRole('checkbox', { name: 'Skill Alpha 001' }),
        );
        await pickFilter('usage', 'Not used 2');
        expect(
          screen.getAllByRole('checkbox', { name: /^Skill Alpha/ }),
        ).toHaveLength(2);
        // The pick is out of sight now, so the step says it is still there.
        expect(screen.getByText('1 selected')).toBeInTheDocument();
        expect(screen.getByTestId('selection')).toHaveTextContent('alpha-1@');

        await user.click(
          within(screen.getByRole('group', { name: 'Filters' })).getByRole(
            'button',
            { name: 'Clear filters' },
          ),
        );
        expect(
          screen.getAllByRole('checkbox', { name: /^Skill Alpha/ }),
        ).toHaveLength(3);
        expect(screen.getByTestId('selection')).toHaveTextContent('alpha-1@');
      });

      it('offers no filters over two skills', async () => {
        const skills = skillsIn(REPO_A, 2, 'Alpha');
        Object.assign(mockCatalog, { skills });
        Object.assign(mockAgents, {
          rows: [{ skillIds: [canonicalSkillId(skills[0])] }],
        });
        await renderStep();

        await screen.findAllByRole('checkbox', { name: /^Skill Alpha/ });
        expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
        expect(
          screen.queryByRole('group', { name: 'Filters' }),
        ).not.toBeInTheDocument();
      });

      it('holds the Usage dropdown back while the agents load', async () => {
        Object.assign(mockAgents, { isLoading: true });
        Object.assign(mockCatalog, {
          skills: [
            ...skillsIn(REPO_A, 2, 'Alpha'),
            ...skillsIn(REPO_B, 1, 'Beta'),
          ],
        });
        await renderStep();

        await screen.findByRole('checkbox', { name: 'Skill Beta 001' });
        expect(await filterOptions('source')).toEqual([
          'giantswarm/agent-skills 2',
          'giantswarm/claude-code 1',
        ]);
        expect(
          screen.queryByRole('button', { name: /Filter by usage/ }),
        ).not.toBeInTheDocument();
      });

      it('narrows 300 skills across repositories by source and usage', async () => {
        const user = userEvent.setup();
        const skills = [
          ...skillsIn(REPO_A, 100, 'Alpha'),
          ...skillsIn(REPO_B, 100, 'Beta'),
          ...skillsIn(REPO_C, 100, 'Gamma'),
        ];
        Object.assign(mockCatalog, { skills });
        Object.assign(mockAgents, {
          rows: [{ skillIds: skills.slice(100, 130).map(canonicalSkillId) }],
        });
        await renderStep();

        await screen.findByRole('button', {
          name: /giantswarm\/agent-skills \(100\)/,
        });
        expect(await filterOptions('usage')).toEqual([
          'Used by agents 30',
          'Not used 270',
        ]);
        expect(await filterOptions('source')).toEqual([
          'giantswarm/agent-skills 100',
          'giantswarm/claude-code 100',
          'giantswarm/more-skills 100',
        ]);
        // Collapsed until something narrows the list.
        expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

        // A pick opens the repositories that hold a match, windowed.
        await pickFilter('usage', 'Used by agents 30');
        expect(
          screen.getByRole('button', {
            name: /giantswarm\/claude-code \(30\)/,
          }),
        ).toBeInTheDocument();
        expect(
          screen.queryByRole('button', { name: /agent-skills \(/ }),
        ).not.toBeInTheDocument();
        expect(
          screen.getAllByRole('checkbox', { name: /^Skill Beta/ }),
        ).toHaveLength(20);
        expect(
          screen.getByRole('button', { name: 'Show 10 more skills' }),
        ).toBeInTheDocument();
        // The source counts follow the usage pick.
        expect(await filterOptions('source')).toEqual([
          'giantswarm/agent-skills 0',
          'giantswarm/claude-code 30',
          'giantswarm/more-skills 0',
        ]);

        // Unused skills from two of the sources: any of them.
        await pickFilter('usage', 'Used by agents 30');
        await pickFilter('usage', 'Not used 270');
        await pickFilter('source', 'giantswarm/agent-skills 100');
        await pickFilter('source', 'giantswarm/more-skills 100');
        expect(
          screen.getByRole('button', {
            name: /giantswarm\/agent-skills \(100\)/,
          }),
        ).toBeInTheDocument();
        expect(
          screen.getByRole('button', {
            name: /giantswarm\/more-skills \(100\)/,
          }),
        ).toBeInTheDocument();
        expect(
          screen.queryByRole('button', { name: /claude-code \(/ }),
        ).not.toBeInTheDocument();

        // Search and filter together can empty the list; the way back is
        // offered.
        await user.type(screen.getByRole('searchbox'), 'Beta');
        expect(
          screen.getByText('No skills match “Beta” with these filters.'),
        ).toBeInTheDocument();
        const [, emptyStateClear] = screen.getAllByRole('button', {
          name: 'Clear filters',
        });
        await user.click(emptyStateClear);
        expect(
          screen.getAllByRole('checkbox', { name: /^Skill Beta/ }),
        ).toHaveLength(20);
      });
    });
  });

  describe('plugins', () => {
    beforeEach(() => {
      mockCatalog.plugins = PLUGINS;
    });

    /** The plugins agent-manager would receive. */
    function pickedPlugins() {
      return JSON.parse(screen.getByTestId('plugins').textContent!);
    }

    it('lists Claude Code plugins and Agent Plugins packages apart', async () => {
      await renderStep();

      expect(
        await screen.findByRole('heading', {
          name: 'Select skills and plugins',
        }),
      ).toBeInTheDocument();
      const claude = screen.getByRole('list', { name: 'Claude Code plugins' });
      const packages = screen.getByRole('list', {
        name: 'Agent Plugins packages',
      });
      expect(
        within(claude).getByRole('checkbox', { name: 'Plugin commits' }),
      ).toBeInTheDocument();
      expect(within(claude).getByText(/^master/)).toHaveTextContent(
        'master @9f2c1a7',
      );
      expect(
        within(packages).getByRole('checkbox', { name: 'Plugin review' }),
      ).toBeInTheDocument();
      expect(
        within(packages).getByText('Agent Plugins · 2 skills'),
      ).toBeInTheDocument();
      // A package's skills are folded until its row is opened.
      expect(
        screen.queryByRole('group', { name: 'Skills of plugin review' }),
      ).not.toBeInTheDocument();
    });

    it('picks a Claude Code plugin whole and an Agent Plugins package by its skills', async () => {
      const user = userEvent.setup();
      await renderStep();

      await user.click(
        await screen.findByRole('checkbox', { name: 'Plugin commits' }),
      );
      await user.click(screen.getByRole('button', { name: /^review / }));
      const review = screen.getByRole('group', {
        name: 'Skills of plugin review',
      });
      await user.click(
        within(review).getByRole('checkbox', { name: 'go-review' }),
      );

      expect(pickedPlugins()).toEqual([
        {
          path: 'plugins/commits',
          git: {
            url: 'https://github.com/giantswarm/claude-code',
            commit: OTHER,
          },
        },
        {
          path: 'plugins/review',
          git: {
            url: 'https://github.com/giantswarm/agent-skills',
            commit: HEAD,
          },
          skills: ['go-review'],
        },
      ]);
      expect(
        screen.getByRole('checkbox', { name: 'Plugin review' }),
      ).toBePartiallyChecked();
      expect(
        screen.getByText('Agent Plugins · 1 of 2 skills selected'),
      ).toBeInTheDocument();

      // A package with nothing enabled loads nothing: unpicking its last skill
      // unpicks it.
      await user.click(
        within(review).getByRole('checkbox', { name: 'go-review' }),
      );
      expect(pickedPlugins()).toEqual([
        expect.objectContaining({ path: 'plugins/commits' }),
      ]);
    });

    it("picks every skill of a package at this commit with the package's checkbox", async () => {
      const user = userEvent.setup();
      await renderStep();

      const review = await screen.findByRole('checkbox', {
        name: 'Plugin review',
      });
      await user.click(review);
      expect(review).toBeChecked();
      expect(pickedPlugins()).toEqual([
        expect.objectContaining({
          path: 'plugins/review',
          skills: ['go-review', 'Incident responder'],
        }),
      ]);
      expect(
        screen.getByText('Agent Plugins · All 2 skills at this commit'),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          'Skills added to the plugin later are not included until you pick them.',
        ),
      ).toBeInTheDocument();

      // Unpicking one skill leaves it mixed; the checkbox picks them all again.
      await user.click(screen.getByRole('button', { name: /^review / }));
      await user.click(
        within(
          screen.getByRole('group', { name: 'Skills of plugin review' }),
        ).getByRole('checkbox', { name: 'go-review' }),
      );
      expect(review).toBePartiallyChecked();
      await user.click(review);
      expect(pickedPlugins()[0].skills).toEqual([
        'go-review',
        'Incident responder',
      ]);

      // Checked, it takes the package off the agent.
      await user.click(review);
      expect(pickedPlugins()).toEqual([]);
    });

    it("shows a Claude Code plugin's skills without checkboxes", async () => {
      mockCatalog.skills = [
        ...SKILLS,
        {
          name: 'commit-style',
          description: 'Writes conventional commits.',
          repoUrl: 'https://github.com/giantswarm/claude-code',
          path: 'plugins/commits/skills/commit-style',
          ref: 'master',
          commit: OTHER,
        },
      ];
      const user = userEvent.setup();
      await renderStep();

      expect(
        await screen.findByText(
          'Claude Code plugin · Loads whole: 1 skill, plus its commands, hooks and subagents',
        ),
      ).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /^commits / }));
      const skills = screen.getByRole('list', {
        name: 'Skills of plugin commits',
      });
      expect(within(skills).getByText('commit-style')).toBeInTheDocument();
      expect(
        within(skills).getByText('Writes conventional commits.'),
      ).toBeInTheDocument();
      expect(within(skills).queryByRole('checkbox')).not.toBeInTheDocument();
    });

    it('searches plugins and their skills, opening the plugins with a matching skill', async () => {
      const user = userEvent.setup();
      await renderStep();

      await user.type(
        await screen.findByRole('searchbox', { name: 'Search plugins' }),
        'go',
      );
      const review = screen.getByRole('group', {
        name: 'Skills of plugin review',
      });
      expect(
        within(review).getByRole('checkbox', { name: 'go-review' }),
      ).toBeInTheDocument();
      expect(
        within(review).queryByRole('checkbox', { name: 'Incident responder' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('checkbox', { name: 'Plugin commits' }),
      ).not.toBeInTheDocument();
      // The counts stay the package's own, not the matches'.
      expect(screen.getByText('Agent Plugins · 2 skills')).toBeInTheDocument();

      await user.clear(
        screen.getByRole('searchbox', { name: 'Search plugins' }),
      );
      await user.type(
        screen.getByRole('searchbox', { name: 'Search plugins' }),
        'zzz',
      );
      expect(
        screen.getByText('No plugins or skills match “zzz”.'),
      ).toBeInTheDocument();
    });

    it('warns when a skill name is picked twice', async () => {
      const user = userEvent.setup();
      await renderStep();

      await user.click(
        await screen.findByRole('checkbox', {
          name: 'Skill Incident responder',
        }),
      );
      await user.click(screen.getByRole('button', { name: /^review / }));
      await user.click(
        within(
          screen.getByRole('group', { name: 'Skills of plugin review' }),
        ).getByRole('checkbox', { name: 'Incident responder' }),
      );
      expect(
        screen.getByText('A skill name is used twice'),
      ).toBeInTheDocument();
    });

    it('offers Agent Plugins packages alone off the Claude Code runtime', async () => {
      mockRuntime.value = 'kagent';
      await renderStep();

      expect(
        await screen.findByRole('checkbox', { name: 'Plugin review' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('checkbox', { name: 'Plugin commits' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('list', { name: 'Claude Code plugins' }),
      ).not.toBeInTheDocument();
    });

    it('offers no plugins, and keeps the plain title, when the runtime takes none of them', async () => {
      mockCatalog.plugins = [PLUGINS[1]];
      mockRuntime.value = 'codex';
      await renderStep();

      expect(
        await screen.findByRole('heading', { name: 'Select skills' }),
      ).toBeInTheDocument();
      expect(screen.queryByText('Plugins')).not.toBeInTheDocument();
    });

    it('drops a picked Claude Code plugin when the runtime is no longer Claude Code', async () => {
      const user = userEvent.setup();
      await renderStep();
      await user.click(
        await screen.findByRole('checkbox', { name: 'Plugin commits' }),
      );
      await user.click(screen.getByRole('checkbox', { name: 'Plugin review' }));
      expect(pickedPlugins()).toHaveLength(2);

      setRuntime('kagent');

      expect(pickedPlugins()).toEqual([
        expect.objectContaining({ path: 'plugins/review' }),
      ]);
    });

    it('keeps the picks while the runtime is not read yet', async () => {
      const user = userEvent.setup();
      await renderStep();
      await user.click(
        await screen.findByRole('checkbox', { name: 'Plugin commits' }),
      );

      setRuntime(undefined);

      expect(pickedPlugins()).toEqual([
        expect.objectContaining({ path: 'plugins/commits' }),
      ]);
    });

    it('keeps the plain title without plugins', async () => {
      mockCatalog.plugins = [];
      await renderStep();
      expect(
        await screen.findByRole('heading', { name: 'Select skills' }),
      ).toBeInTheDocument();
      expect(screen.queryByText('Plugins')).not.toBeInTheDocument();
    });
  });

  it('says why a repository was skipped', async () => {
    Object.assign(mockCatalog, {
      failedRepositories: [
        'https://github.com/giantswarm/agent-skills-internal',
      ],
      failureMessages: {
        'https://github.com/giantswarm/agent-skills-internal':
          'skill repository not readable: connect GitHub in muster',
      },
    });
    await renderStep();
    expect(
      screen.getByText(
        /agent-skills-internal: skill repository not readable: connect GitHub in muster/,
      ),
    ).toBeInTheDocument();
  });

  it('says that skills stay on their pinned commit', async () => {
    await renderStep();
    expect(
      await screen.findByText(/pinned to the commit shown on its card/),
    ).toBeInTheDocument();
  });
});
