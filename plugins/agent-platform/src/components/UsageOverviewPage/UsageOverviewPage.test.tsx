import { screen, within } from '@testing-library/react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { usageRouteRef } from '../../routes';
import type { LlmUsage } from '../../lib/llmUsage';
import { formatDayWithYear } from '../../lib/formatDay';
import type { LlmUsageViewModel } from '../../hooks/useLlmUsageView';
import { UsageOverviewPage } from './UsageOverviewPage';
import { SHELL_CONTENT_MAX_WIDTH } from '@giantswarm/backstage-plugin-ui-react';

// The organizations agent-manager names for the person
// (`list_organizations`).
jest.mock('../OrganizationDirectoryProvider', () => ({
  ...jest.requireActual('../OrganizationDirectoryProvider'),
  useOrganizationDirectory: () =>
    jest.requireActual('../../lib/__fixtures__/organizations')
      .TEST_ORGANIZATION_DIRECTORY,
}));

/**
 * Enough of an `LlmUsage` for the tiles, the token trend, the top-agents card
 * and the health card.
 */
function usage(overrides: Partial<LlmUsage['totals']> = {}): LlmUsage {
  return {
    windowDays: 30,
    totals: {
      costUsd: 10,
      previousCostUsd: 8,
      tokens: 5_000_000,
      calls: 1_234,
      agents: 4,
      models: 2,
      usdPerMillion: 2,
      avgTokensPerCall: 100,
      cacheReadSharePct: 10,
      ...overrides,
    },
    byAgent: [
      {
        id: 'org|writer',
        namespace: 'org',
        agent: 'writer',
        kind: 'agent',
        label: 'Release Notes Writer',
        tokens: 4_000_000,
        calls: 1_000,
        costUsd: 8,
        sharePct: 80,
      },
      {
        id: 'org|triage',
        namespace: 'org',
        agent: 'triage',
        kind: 'agent',
        label: 'Support Triage',
        tokens: 1_000_000,
        calls: 234,
        costUsd: 2,
        sharePct: 20,
      },
    ],
    byModel: [
      {
        id: 'sonnet',
        model: 'sonnet-4-5',
        tokens: 5_000_000,
        calls: 1_234,
        costUsd: 10,
        usdPerMillion: 2,
        avgTokensPerCall: 100,
        sharePct: 100,
      },
    ],
    tokensPerDay: { rows: [], series: [] },
    callsPerDay: {
      series: ['calls'],
      rows: [
        { day: '2026-10-09', calls: 40 },
        { day: '2026-10-10', calls: 0 },
        { day: '2026-10-11', calls: 12 },
      ],
    },
    partialDay: '2026-10-11',
    reliability: {
      totalRequests: 1_234,
      errorRequests: 5,
      errorRatePct: 0.4,
      rateLimited: 12,
      p50Seconds: 1.8,
      p95Seconds: 7.2,
      outputTokensPerSecond: 86,
    },
    unpricedModels: [],
  } as unknown as LlmUsage;
}

const view: LlmUsageViewModel & { usage: LlmUsage | undefined } = {
  state: 'ready',
  usage: usage(),
  installation: 'gazelle',
  isResolvedFromAll: false,
  notReachable: [],
};

/** What the page last asked the usage view for: the window and the scope. */
let viewOptions: Record<string, unknown> | undefined;

jest.mock('../../hooks/useLlmUsageView', () => ({
  useLlmUsageView: (options: Record<string, unknown>) => {
    viewOptions = options;
    return view;
  },
}));

/** Enough of a `SessionUsageResponse` for the sessions tile and the fallback. */
function sessionUsage(overrides: Record<string, unknown> = {}) {
  return {
    totals: {
      sessions: 37,
      turns: 120,
      inputTokens: 8_000_000,
      outputTokens: 400_000,
      totalTokens: 8_400_000,
      toolCalls: 300,
    },
    windowDays: 30,
    daily: [],
    byAgent: [
      { agentId: 'kagent__NS__writer', sessions: 30, turns: 100 },
      { agentId: 'kagent__NS__triage', sessions: 7, turns: 20 },
      // The row kagent could not attribute: not an agent, so not counted.
      { agentId: null, sessions: 1, turns: 1 },
    ],
    topTools: [],
    topMcpServers: [],
    undatedTurns: 0,
    unreadable: [],
    skipped: 0,
    ...overrides,
  };
}

const sessionUsageState = {
  usage: sessionUsage() as ReturnType<typeof sessionUsage> | undefined,
  isLoading: false,
  isError: false,
  isNotDeployed: false,
  refetch: () => {},
};

jest.mock('../../hooks/useSessionUsage', () => ({
  useSessionUsage: () => sessionUsageState,
}));

// The installation currency config (O3): gazelle shows EUR at 0.5 per USD
// when the test flips it on.
let currencyFor: Record<string, unknown> = {};
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useSignedInConfig: () => ({
    config: {
      getOptional: (key: string) =>
        key === 'gs.installations' ? currencyFor : undefined,
    },
  }),
}));

function renderPage(path = '/usage') {
  return renderInTestApp(<UsageOverviewPage />, {
    initialRouteEntries: [path],
    mountedRoutes: { '/usage': usageRouteRef },
  });
}

// The formatters read the reader's locale; the assertions below are English,
// so the default locale is pinned rather than left to the machine's LANG.
const pinnedLocale = 'en-US';
let localeSpies: jest.SpyInstance[] = [];

beforeAll(() => {
  const pin = (proto: any, method: string) => {
    const original = proto[method];
    localeSpies.push(
      jest.spyOn(proto, method).mockImplementation(function pinned(
        this: unknown,
        locale?: any,
        ...rest: any[]
      ) {
        return original.call(this, locale ?? pinnedLocale, ...rest);
      }),
    );
  };
  pin(Date.prototype, 'toLocaleDateString');
  pin(Date.prototype, 'toLocaleString');
  pin(Number.prototype, 'toLocaleString');
});

afterAll(() => {
  localeSpies.forEach(spy => spy.mockRestore());
  localeSpies = [];
});

describe('UsageOverviewPage', () => {
  beforeEach(() => {
    view.state = 'ready';
    view.usage = usage();
    currencyFor = {};
    sessionUsageState.usage = sessionUsage();
    sessionUsageState.isNotDeployed = false;
    sessionUsageState.isError = false;
  });

  it('narrows to the organization the URL names, says so, and keeps the scope on the Cost link', async () => {
    renderPage('/usage?organization=org-acme&window=7d');

    expect(
      await screen.findByText(
        /Shows the model use of the acme organization on/,
      ),
    ).toBeInTheDocument();
    expect(viewOptions).toMatchObject({ days: 7, org: 'org-acme' });
    expect(screen.getByRole('link', { name: 'see Cost' })).toHaveAttribute(
      'href',
      '/usage/cost?organization=org-acme&window=7d',
    );
    // The request metric carries no organization: the two figures from it
    // say they are every organization's.
    expect(screen.getAllByText('all organizations')).toHaveLength(2);
  });

  it('asks for every organization by default, with nothing of the kind on the strip', async () => {
    renderPage();

    expect(await screen.findByText('Spend')).toBeInTheDocument();
    expect(viewOptions).toMatchObject({ days: 30, org: undefined });
    expect(screen.queryByText('all organizations')).toBeNull();
  });

  it('renders the KPI tiles from the gateway totals', async () => {
    renderPage();

    expect(await screen.findByText('Spend')).toBeInTheDocument();
    expect(screen.getByText('$10.00')).toBeInTheDocument();
    expect(screen.getByText('5.0M')).toBeInTheDocument();
    expect(screen.getByText('Active agents')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(
      screen.getByText("every user's, 2 models answered"),
    ).toBeInTheDocument();
  });

  // Live round L4.
  it('says "1 model answered" for a single model', async () => {
    view.usage = usage({ models: 1 });
    renderPage();

    expect(
      await screen.findByText("every user's, 1 model answered"),
    ).toBeInTheDocument();
  });

  it('carries exactly one spend number, a teaser pointing to Cost', async () => {
    // T35: money has one home, the Cost tab. The Overview keeps the total as
    // a teaser — no change against the previous window, no breakdown.
    view.usage = usage();

    renderPage();

    expect(await screen.findByText('$10.00')).toBeInTheDocument();
    expect(screen.queryByText(/vs previous/)).toBeNull();
    expect(screen.getByRole('link', { name: 'see Cost' })).toHaveAttribute(
      'href',
      '/usage/cost',
    );
    // No other money on the page: not the per-agent or per-model spend.
    expect(screen.queryByText('$8.00')).toBeNull();
    expect(screen.queryByText('$2.00')).toBeNull();
    expect(screen.queryByText('By model')).toBeNull();
  });

  it('leaves the unpriced-models warning to the Cost tab', async () => {
    view.usage = {
      ...usage(),
      unpricedModels: [
        {
          id: 'mystery',
          requestModel: 'mystery',
          responseModel: 'mystery',
          status: 'Missing',
          lookups: 3,
        },
      ],
    } as unknown as LlmUsage;

    renderPage();

    expect(await screen.findByText('Spend')).toBeInTheDocument();
    expect(screen.queryByText(/no usable price/)).toBeNull();
  });

  it('shows the reader their own session count beside the platform figures', async () => {
    renderPage();

    expect(await screen.findByText('Your sessions')).toBeInTheDocument();
    expect(screen.getByText('37')).toBeInTheDocument();
  });

  it("counts the sessions tile over the selected window, not kagent's", async () => {
    // QA round 1: at 7 days the tile still read "over the last 30 days".
    const today = new Date().toISOString().slice(0, 10);
    sessionUsageState.usage = sessionUsage({
      daily: [
        {
          day: '2000-01-01',
          inputTokens: 0,
          outputTokens: 0,
          turns: 9,
          toolCalls: 0,
          lastActiveSessions: 33,
        },
        {
          day: today,
          inputTokens: 0,
          outputTokens: 0,
          turns: 6,
          toolCalls: 2,
          lastActiveSessions: 6,
        },
      ],
    });

    renderPage('/usage?window=7d');

    expect(await screen.findByText('Your sessions')).toBeInTheDocument();
    expect(screen.getByText('6')).toBeInTheDocument();
    expect(
      screen.getByText('yours, over the last 7 days — see Your sessions'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/over the last 30 days/)).toBeNull();
  });

  it('omits the sessions tile where kagent is not deployed', async () => {
    sessionUsageState.isNotDeployed = true;

    renderPage();

    expect(await screen.findByText('Spend')).toBeInTheDocument();
    expect(screen.queryByText('Your sessions')).toBeNull();
  });

  it('converts the spend to the installation currency and labels it estimated', async () => {
    // O3/G19: convert via the per-installation currency config where set.
    currencyFor = { gazelle: { currency: { code: 'EUR', usdRate: 0.5 } } };

    renderPage();

    expect(await screen.findByText('Est. spend')).toBeInTheDocument();
    expect(screen.getByText('€5.00')).toBeInTheDocument();
    expect(screen.queryByText('$10.00')).toBeNull();
  });

  it('ranks the top agents by model calls, not by spend', async () => {
    renderPage();

    expect(await screen.findByText('Top agents')).toBeInTheDocument();
    expect(screen.getByText('Release Notes Writer')).toBeInTheDocument();
    expect(screen.getByText('1,000')).toBeInTheDocument();
    // Live round L3: the count and the share are read apart, not as "100081%".
    expect(screen.getByText('1,000').textContent).toBe(
      '1,000 model calls, 81%',
    );
    // 1,000 of 1,234 calls.
    expect(
      screen.getByRole('img', {
        name: 'Release Notes Writer: 81% of model calls',
      }),
    ).toBeInTheDocument();
    // The per-model breakdown is the Cost tab's.
    expect(screen.queryByText('sonnet-4-5')).toBeNull();
  });

  it('shows the gateway health and the token trend, nothing folded away', async () => {
    renderPage();

    expect(await screen.findByText('Gateway health')).toBeInTheDocument();
    expect(screen.getByText('Call duration p95')).toBeInTheDocument();
    expect(screen.getByText('Rate limited')).toBeInTheDocument();
    expect(screen.queryByText(/Technical details/)).toBeNull();
    expect(screen.queryByText(/counts model calls only/)).toBeNull();

    // The token trend is a card like the others, open from the start, under
    // its own title only.
    expect(screen.getByText('Tokens per day, by type')).toBeInTheDocument();
    expect(screen.queryByText('Token breakdown by type')).toBeNull();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
  });

  it('draws model calls per day as an activity heatmap', async () => {
    renderPage();

    const grid = await screen.findByRole('group', {
      name: /^Model calls per day:/,
    });
    // The day is formatted in the reader's locale, so only its parts are
    // pinned here.
    expect(grid).toHaveAccessibleName(
      /^Model calls per day: 52 model calls over 3 days, on 2 of them\. Busiest: Fri, .*9.*, 40 model calls\.$/,
    );
    expect(grid.querySelectorAll('rect[data-day]')).toHaveLength(3);
    // The last day is today, still filling up — its cell says so.
    expect(
      within(grid).getByRole('button', {
        name: /^Sun, .*11.* \(today, so far\): 12 model calls$/,
      }),
    ).toBeInTheDocument();
  });

  it('calls no day partial in a window that has ended', async () => {
    // A past month: its last day is whole, and nothing is "so far".
    const ended = usage();
    delete ended.partialDay;
    view.usage = ended;

    renderPage();

    const grid = await screen.findByRole('group', {
      name: /^Model calls per day:/,
    });
    expect(
      within(grid).getByRole('button', {
        name: /^Sun, .*11.*: 12 model calls$/,
      }),
    ).toBeInTheDocument();
    expect(within(grid).queryByRole('button', { name: /so far/ })).toBeNull();
    expect(screen.queryByText(/today's so far/)).toBeNull();
    expect(
      screen.getByText("Every user's calls through the gateway, by UTC day."),
    ).toBeInTheDocument();
  });

  it('says the daily figures failed rather than drawing idle days', async () => {
    view.usage = { ...usage(), callsPerDay: null } as unknown as LlmUsage;

    renderPage();

    expect(
      await screen.findByText(/could not be loaded from the metrics store/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('group', { name: /^Model calls per day:/ }),
    ).toBeNull();
    // The rest of the view is still true without them.
    expect(screen.getByText('Gateway health')).toBeInTheDocument();
  });

  it('says since when the gateway has recorded calls when that cuts the window short', async () => {
    view.usage = {
      ...usage(),
      windowDays: 90,
      dataStart: { day: '2026-09-09', coveredDays: 36 },
    };

    renderPage('/usage?window=90d');

    expect(
      await screen.findByText(
        `The gateway has recorded model calls only since ${formatDayWithYear('2026-09-09')}, so its figures cover 36 of the 90 days.`,
      ),
    ).toBeInTheDocument();
  });

  it('says nothing about the records when they cover the window', async () => {
    renderPage();

    expect(await screen.findByText('Spend')).toBeInTheDocument();
    expect(screen.queryByText(/recorded model calls only since/)).toBeNull();
  });

  it('reads the window from the URL', async () => {
    renderPage('/usage?window=7d');

    // The caption and the sessions tile both follow it.
    expect(await screen.findAllByText(/over the last 7 days/)).toHaveLength(2);
  });

  it('lays its content out in the platform content column', async () => {
    // The Usage views used to fill the whole content area; they follow the
    // rest of the platform now (the ShellPage idiom: a centered max-width
    // column).
    const { container } = await renderPage();

    expect(await screen.findByText('Spend')).toBeInTheDocument();
    expect(
      container.querySelector(
        `[style*="max-width: ${SHELL_CONTENT_MAX_WIDTH}px"]`,
      ),
    ).not.toBeNull();
  });

  describe('without gateway metrics (mimirEnabled: false)', () => {
    beforeEach(() => {
      view.state = 'unavailable';
      view.usage = undefined;
    });

    it('shows the kagent-derived tiles instead of a mostly-empty page', async () => {
      renderPage();

      // What kagent alone can answer: the reader's own figures.
      expect(await screen.findByText('Your sessions')).toBeInTheDocument();
      expect(screen.getByText('37')).toBeInTheDocument();
      expect(screen.getByText('Your tokens')).toBeInTheDocument();
      expect(screen.getByText('8.4M')).toBeInTheDocument();
      // Two agents attributed; the null row is not an agent.
      expect(screen.getByText('Your agents')).toBeInTheDocument();
      expect(screen.getByText('2')).toBeInTheDocument();
      // And why the fleet-wide figures are missing, in one note.
      expect(
        screen.getByText(/need the gateway's gen_ai metrics/i),
      ).toBeInTheDocument();
      // No gateway tiles, and nothing invented: no spend figure at all.
      expect(screen.queryByText('Spend')).toBeNull();
      expect(screen.queryByText('Top agents')).toBeNull();
    });

    it('shows no cost even when a runtime reported one', async () => {
      // T35: the reported cost is the reader's own — its home is Your
      // sessions (and the Cost tab's gateway-less state), not the Overview.
      sessionUsageState.usage = sessionUsage({
        totals: {
          ...sessionUsage().totals,
          costUsd: 12.5,
        },
      });

      renderPage();

      expect(await screen.findByText('Your sessions')).toBeInTheDocument();
      expect(screen.queryByText('Reported cost')).toBeNull();
      expect(screen.queryByText('$12.50')).toBeNull();
    });

    it('keeps the plain unavailable state when kagent is absent too', async () => {
      sessionUsageState.isNotDeployed = true;
      sessionUsageState.usage = undefined;

      renderPage();

      expect(
        await screen.findByText(/has no observability stack/),
      ).toBeInTheDocument();
      expect(screen.queryByText('Your tokens')).toBeNull();
    });
  });
});
