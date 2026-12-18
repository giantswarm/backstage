import {
  chartComposesPlatformTools,
  platformToolsSelection,
  platformToolsStatus,
  runsCurrentRevision,
  selectionMatchesSettings,
} from './platformTools';
import type { AgentToolEntry } from './agentManager';
import type { DeclaredToolset } from './toolset';

const declared = (selectors: string[]): DeclaredToolset => ({
  state: 'declared',
  selectors,
  carrier: 'agent',
});

describe('platformToolsStatus', () => {
  const status = (
    selectors: string[],
    entries?: AgentToolEntry[],
    defaultApproval?: string,
  ) => platformToolsStatus(declared(selectors), entries, defaultApproval);
  const implicitFull = {
    state: 'implicit-full',
    carrier: 'agent',
  } as DeclaredToolset;

  it('is on where a covering preset is selected and nothing else sets a Block', () => {
    expect(status(['preset:agent-platform'])).toBe('on');
    expect(
      status(['preset:agent-platform'], [{ 'preset:agent-platform': 'Ask' }]),
    ).toBe('on');
    expect(
      status(
        ['preset:agent-platform'],
        [{ 'preset:agent-platform': 'Ask' }],
        'Block',
      ),
    ).toBe('on');
    // Plain selectors and settings that open nothing leave it on.
    expect(
      status(
        ['preset:agent-platform', 'server:github', 'tool:x_github_merge'],
        [
          'preset:agent-platform',
          'server:github',
          { 'tool:x_github_merge': 'Ask' },
        ],
      ),
    ).toBe('on');
    expect(
      status(
        ['preset:full', 'preset:agent-platform'],
        ['preset:full', { 'preset:agent-platform': 'Ask' }],
        'Block',
      ),
    ).toBe('on');
  });

  it('says full only for every tool with no Block anywhere', () => {
    expect(status(['preset:full'])).toBe('full');
    expect(status(['preset:full'], [{ 'preset:full': 'Ask' }])).toBe('full');
    expect(platformToolsStatus(implicitFull, undefined)).toBe('full');
    expect(platformToolsStatus(implicitFull, undefined, 'Block')).toBe('off');
  });

  it('is off where the preset is Blocked and no other setting could reopen a platform tool', () => {
    expect(
      status(['preset:agent-platform'], [{ 'preset:agent-platform': 'Block' }]),
    ).toBe('off');
    expect(
      status(['preset:agent-platform'], ['preset:agent-platform'], 'Block'),
    ).toBe('off');
    expect(status(['preset:full'], [{ 'preset:full': 'Block' }])).toBe('off');
    expect(
      status(
        ['preset:agent-platform', 'server:agent-manager'],
        [{ 'preset:agent-platform': 'Block' }, 'server:agent-manager'],
      ),
    ).toBe('off');
    // Equal rank: the covering preset's own Block wins over another's Ask.
    expect(
      status(
        ['preset:agent-platform', 'preset:read-only'],
        [{ 'preset:agent-platform': 'Block' }, { 'preset:read-only': 'Ask' }],
      ),
    ).toBe('off');
    expect(
      status(
        ['preset:full', 'preset:agent-platform'],
        [{ 'preset:full': 'Ask' }, { 'preset:agent-platform': 'Block' }],
      ),
    ).toBe('off');
  });

  it('is off where nothing could select a platform tool', () => {
    expect(status([])).toBe('off');
    expect(status(['preset:read-only'], undefined, 'Block')).toBe('off');
    expect(
      status(['server:github'], [{ 'server:github': 'Block' }], 'Block'),
    ).toBe('off');
  });

  it('says no gateway tools without a gateway, unknown while unread', () => {
    expect(
      platformToolsStatus(
        { state: 'no-gateway' } as DeclaredToolset,
        undefined,
      ),
    ).toBe('no-gateway');
    expect(
      platformToolsStatus(
        { state: 'unresolved' } as DeclaredToolset,
        undefined,
      ),
    ).toBe('unknown');
  });

  it('says nothing where a setting may reach a platform tool against the preset', () => {
    const cases: [string[], AgentToolEntry[], string?][] = [
      // A Block under an open preset, on any server or tool: the page cannot
      // tell a platform name, alias or prefix from another server's.
      [
        ['preset:agent-platform', 'tool:x_agent-manager_get_agent'],
        [
          'preset:agent-platform',
          { 'tool:x_agent-manager_get_agent': 'Block' },
        ],
      ],
      [
        ['preset:agent-platform', 'server:github'],
        ['preset:agent-platform', { 'server:github': 'Block' }],
      ],
      [
        ['preset:full', 'tool:x_mm_platform_get_model'],
        ['preset:full', { 'tool:x_mm_platform_get_model': 'Block' }],
      ],
      [
        ['preset:agent-platform', 'preset:read-only'],
        ['preset:agent-platform', { 'preset:read-only': 'Block' }],
      ],
      // A more specific setting over the preset's Block.
      [
        ['preset:agent-platform', 'server:agent-manager'],
        [
          { 'preset:agent-platform': 'Block' },
          { 'server:agent-manager': 'Ask' },
        ],
      ],
      [
        ['preset:agent-platform', 'tool:x_am_get_agent'],
        [
          { 'preset:agent-platform': 'Block' },
          { 'tool:x_am_get_agent': 'Ask' },
        ],
      ],
      // Another preset's or a server's setting over the default's Block.
      [
        ['preset:agent-platform', 'preset:read-only'],
        ['preset:agent-platform', { 'preset:read-only': 'Ask' }],
        'Block',
      ],
      [
        ['preset:agent-platform', 'server:agent-manager'],
        ['preset:agent-platform', { 'server:agent-manager': 'Ask' }],
        'Block',
      ],
      [['server:agent-manager'], [{ 'server:agent-manager': 'Ask' }], 'Block'],
    ];
    for (const [selectors, entries, defaultApproval] of cases) {
      expect(status(selectors, entries, defaultApproval)).toBe('unknown');
    }
  });

  it('says nothing where a selector may select a platform tool without the preset', () => {
    expect(status(['preset:read-only'])).toBe('unknown');
    expect(status(['server:agent-manager'])).toBe('unknown');
    expect(status(['server:github'])).toBe('unknown');
    expect(status(['tool:x_am_get_agent'])).toBe('unknown');
  });
});

describe('platformToolsSelection', () => {
  const draft = { settings: { 'preset:agent-platform': 'Block' as const } };

  it('keeps an opt-out where an edit removes the preset on a 4.x agent', () => {
    expect(
      platformToolsSelection(['server:github'], draft, {
        composes: true,
        seeded: true,
      }),
    ).toEqual({
      saved: ['server:github', 'preset:agent-platform'],
      reported: ['server:github', 'preset:agent-platform'],
      draft: { settings: { 'preset:agent-platform': 'Block' } },
    });
  });

  it('writes a Block where an edit removes a plain preset', () => {
    const got = platformToolsSelection(
      ['server:github'],
      { settings: {} },
      { composes: true, seeded: true },
    );
    expect(got.saved).toEqual(['server:github', 'preset:agent-platform']);
    expect(got.draft.settings).toEqual({ 'preset:agent-platform': 'Block' });
  });

  it('reports a new custom list as the 4.x chart renders it, and saves it as chosen', () => {
    expect(
      platformToolsSelection(
        ['server:github'],
        { settings: {} },
        { composes: true, seeded: false },
      ),
    ).toEqual({
      saved: ['server:github'],
      reported: ['server:github', 'preset:agent-platform'],
      draft: { settings: {} },
    });
  });

  it('leaves 3.x, chat-only and lists naming the preset alone', () => {
    for (const [selection, wizard] of [
      [['server:github'], { composes: false, seeded: true }],
      [['preset:none'], { composes: true, seeded: true }],
      [['preset:agent-platform'], { composes: true, seeded: true }],
    ] as const) {
      const got = platformToolsSelection(selection, { settings: {} }, wizard);
      expect(got.saved).toEqual(selection);
      expect(got.reported).toEqual(selection);
    }
  });
});

describe('chartComposesPlatformTools', () => {
  it('is true from agent chart 4.0', () => {
    expect(chartComposesPlatformTools('4.0.0')).toBe(true);
    expect(chartComposesPlatformTools('v4.1.0-rc.1')).toBe(true);
    expect(chartComposesPlatformTools('3.9.0')).toBe(false);
    expect(chartComposesPlatformTools(undefined)).toBe(false);
  });
});

describe('selectionMatchesSettings', () => {
  const declaredOf = (selectors: string[]) =>
    ({ state: 'declared', carrier: 'agent', selectors }) as DeclaredToolset;
  const implicitFull = {
    state: 'implicit-full',
    carrier: 'agent',
  } as DeclaredToolset;

  it('holds where the rendered selection is the list, with or without the composed preset', () => {
    expect(selectionMatchesSettings(declaredOf(['preset:x']), undefined)).toBe(
      true,
    );
    expect(selectionMatchesSettings(implicitFull, [])).toBe(true);
    expect(
      selectionMatchesSettings(declaredOf(['preset:full']), [
        { 'preset:full': 'Ask' },
      ]),
    ).toBe(true);
    expect(
      selectionMatchesSettings(
        declaredOf(['preset:full', 'preset:agent-platform']),
        [{ 'preset:full': 'Block' }],
        true,
      ),
    ).toBe(true);
  });

  it('takes the composed preset only from a chart that composes it', () => {
    const rendered = declaredOf(['server:github', 'preset:agent-platform']);
    const entries: AgentToolEntry[] = [{ 'server:github': 'Ask' }];
    expect(selectionMatchesSettings(rendered, entries)).toBe(false);
    expect(selectionMatchesSettings(rendered, entries, true)).toBe(true);
  });

  it('fails where the carrier was edited away from the list', () => {
    const cases: [DeclaredToolset, AgentToolEntry[]][] = [
      [declaredOf(['preset:agent-platform']), [{ 'preset:full': 'Block' }]],
      [implicitFull, [{ 'preset:full': 'Block' }]],
      [declaredOf(['preset:full']), [{ 'preset:agent-platform': 'Ask' }]],
      [declaredOf(['preset:agent-platform']), [{ 'preset:full': 'Ask' }]],
      [implicitFull, [{ 'preset:full': 'Ask' }]],
    ];
    for (const [toolset, entries] of cases) {
      expect(selectionMatchesSettings(toolset, entries)).toBe(false);
    }
  });
});

describe('runsCurrentRevision', () => {
  const current = {
    generation: 3,
    observedGeneration: 3,
    desiredRevision: 'r3',
    latestSuccessfulRevision: 'r3',
  };

  it('holds only where new sessions run the desired revision', () => {
    expect(runsCurrentRevision(current)).toBe(true);
    expect(runsCurrentRevision(undefined)).toBe(false);
    expect(
      runsCurrentRevision({ ...current, latestSuccessfulRevision: 'r2' }),
    ).toBe(false);
    expect(runsCurrentRevision({ ...current, observedGeneration: 2 })).toBe(
      false,
    );
    expect(
      runsCurrentRevision({
        ...current,
        desiredRevision: undefined,
        latestSuccessfulRevision: undefined,
      }),
    ).toBe(false);
  });
});
