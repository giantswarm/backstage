import type { ToolSummary } from '@giantswarm/backstage-plugin-muster-react';
import type { ToolsetCarrier } from './toolset';
import {
  connectionOf,
  shownConnection,
  bindsGateway,
  bucketLabel,
  buildCatalogue,
  connectorLabels,
  connectorName,
  connectorOfTool,
  catalogueInventory,
  countNoun,
  declaredToolset,
  groupWorkflows,
  isDestructive,
  isReadOnly,
  isToolsetRefusal,
  isUnknownPresetError,
  normalizeSelection,
  offeredPresets,
  orderPresets,
  OTHER_WORKFLOWS_KEY,
  parseSelector,
  parseToolsetHeader,
  labelOfPresetSelector,
  localToolName,
  rowToolNamePrefixes,
  shownToolNames,
  presetLabel,
  selectorLabel,
  selectorForTool,
  selectorProblem,
  selectionForTenant,
  serverOfTool,
  ServerInfo,
  toggleSelector,
  describeToolset,
  gatewayBindings,
  isGatewayBinding,
  toolsetOfAgent,
  toolsetProblems,
  toolsetHasTools,
  toolsetShape,
  toolsetWasEvaluated,
  unsignedServerSelectors,
  withBuiltInPresets,
} from './toolset';

describe('selector grammar', () => {
  it('parses the four inline kinds with exact names', () => {
    expect(parseSelector('preset:read-only')).toEqual({
      kind: 'preset',
      name: 'read-only',
    });
    expect(parseSelector('server:mcp-kubernetes')).toEqual({
      kind: 'server',
      name: 'mcp-kubernetes',
    });
    expect(parseSelector('workflow:incident-triage')).toEqual({
      kind: 'workflow',
      name: 'incident-triage',
    });
    expect(parseSelector('tool:x_kubernetes_get_pods')).toEqual({
      kind: 'tool',
      name: 'x_kubernetes_get_pods',
    });
  });

  it('refuses the reserved and preset-only shapes with a reason', () => {
    expect(selectorProblem('toolset:shared')).toMatch(/reserved/);
    expect(selectorProblem('label:tier=x')).toMatch(/presets only/);
    expect(selectorProblem('read-only')).toMatch(/not a selector/);
    expect(selectorProblem('tool:has space')).toMatch(/not a selector/);
    expect(selectorProblem('tool:a,b')).toMatch(/not a selector/);
    expect(selectorProblem('')).toMatch(/Enter a selector/);
    expect(selectorProblem('preset:none')).toBeUndefined();
  });

  it('caps a toolset at 128 inline selectors and says what to reduce', () => {
    const fine = Array.from({ length: 128 }, (_, i) => `tool:x_srv_t${i}`);
    expect(toolsetProblems(fine, undefined, 128)).toEqual([]);
    const problems = toolsetProblems(
      [...fine, 'tool:x_srv_one_more'],
      undefined,
      128,
    );
    expect(problems).toEqual([
      'This toolset needs 129 selectors but may list at most 128, so choose fewer connectors or tools.',
    ]);
    // Where the catalogue can say more, the caller words it.
    expect(
      toolsetProblems(
        [...fine, 'tool:x_srv_one_more'],
        s => `${s.length}!`,
        128,
      ),
    ).toEqual(['129!']);
  });

  it('leaves the count to the server when no schema cap is available', () => {
    expect(toolsetProblems(Array(129).fill('tool:x'))).toEqual([]);
  });

  it('splits a rendered header back into selectors', () => {
    expect(
      parseToolsetHeader(' preset:read-only, workflow:incident-triage ,,'),
    ).toEqual(['preset:read-only', 'workflow:incident-triage']);
  });
});

describe('presets', () => {
  it('orders read-only, none, infrastructure, agent-platform, others, full last', () => {
    const ordered = orderPresets([
      { name: 'full' },
      { name: 'zeta' },
      { name: 'agent-platform' },
      { name: 'none' },
      { name: 'alpha' },
      { name: 'infrastructure' },
      { name: 'read-only' },
    ]);
    expect(ordered.map(p => p.name)).toEqual([
      'read-only',
      'none',
      'infrastructure',
      'agent-platform',
      'alpha',
      'zeta',
      'full',
    ]);
  });

  it('always knows the three built-ins, letting muster describe them', () => {
    const merged = withBuiltInPresets([
      { name: 'read-only', description: 'from muster', built_in: true },
      { name: 'infrastructure', description: 'label-selected' },
    ]);
    expect(merged.map(p => p.name)).toEqual([
      'read-only',
      'none',
      'infrastructure',
      'full',
    ]);
    expect(merged[0].description).toBe('from muster');
    expect(merged[1].description).toMatch(/No tools at all/);
  });

  it('offers every preset but none as a card — no tools is the empty selection', () => {
    const offered = offeredPresets(
      withBuiltInPresets([{ name: 'infrastructure' }]),
    );
    expect(offered.map(p => p.name)).toEqual([
      'read-only',
      'infrastructure',
      'full',
    ]);
  });

  it('declares the empty selection as preset:none and anything else as selected', () => {
    expect(declaredToolset([])).toEqual(['preset:none']);
    expect(declaredToolset(['preset:read-only', 'server:pro'])).toEqual([
      'preset:read-only',
      'server:pro',
    ]);
    expect(normalizeSelection(['preset:none'])).toEqual([]);
    expect(normalizeSelection(['preset:none', 'server:pro'])).toEqual([
      'server:pro',
    ]);
    expect(toolsetShape(declaredToolset([]))).toBe('none');
  });

  it('labels the shipped presets for people', () => {
    expect(presetLabel('read-only')).toBe('Read-only tools');
    expect(presetLabel('none')).toBe('No tools');
    expect(presetLabel('full')).toBe('Full gateway');
    expect(presetLabel('custom-thing')).toBe('custom-thing');
  });

  it('shows a labelled preset selector by its label and any other as written', () => {
    expect(selectorLabel('preset:read-only')).toBe('Read-only tools');
    expect(selectorLabel('server:pro')).toBe('server:pro');
    expect(selectorLabel('not a selector')).toBe('not a selector');
    // An installation's own preset stays recognisable as a preset.
    expect(selectorLabel('preset:custom-thing')).toBe('preset:custom-thing');
    expect(selectorLabel('preset:Read-only')).toBe('preset:Read-only');
    expect(selectorLabel('preset:server:pro')).toBe('preset:server:pro');
  });

  it('labels only the preset selectors that have a label', () => {
    expect(labelOfPresetSelector('preset:full')).toBe('Full gateway');
    expect(labelOfPresetSelector('preset:custom-thing')).toBeUndefined();
    expect(labelOfPresetSelector('server:pro')).toBeUndefined();
  });

  it('keeps full exclusive when toggling, and none clears the selection', () => {
    expect(toggleSelector([], 'preset:read-only')).toEqual([
      'preset:read-only',
    ]);
    expect(
      toggleSelector(['preset:read-only'], 'workflow:incident-triage'),
    ).toEqual(['preset:read-only', 'workflow:incident-triage']);
    expect(toggleSelector(['preset:read-only'], 'preset:none')).toEqual([]);
    expect(toggleSelector([], 'preset:none')).toEqual([]);
    expect(toggleSelector(['preset:none'], 'server:pro')).toEqual([
      'server:pro',
    ]);
    expect(toggleSelector(['server:pro'], 'preset:full')).toEqual([
      'preset:full',
    ]);
    expect(toggleSelector(['preset:full'], 'preset:full')).toEqual([]);
  });

  it('names the shape of a toolset for the loud labels', () => {
    expect(toolsetShape(['preset:none'])).toBe('none');
    expect(toolsetShape(['preset:full'])).toBe('full');
    expect(toolsetShape(['preset:read-only', 'server:pro'])).toBe('composed');
  });
});

describe('toolsetOfAgent', () => {
  const binding = (name: string) => ({
    server: { kind: 'RemoteMCPServer', name },
  });
  const agent = (...servers: string[]) => ({
    getName: () => 'pr-reviewer',
    getNamespace: () => 'kagent',
    getMcpBindings: () => servers.map(binding),
  });
  const carrier = (name: string, toolset?: string, namespace = 'kagent') => ({
    getName: () => name,
    getNamespace: () => namespace,
    getHeaderValue: (header: string) =>
      header === 'X-Muster-Toolset' ? toolset : undefined,
  });

  it('leaves a toolset header sourced from a ConfigMap unresolved, not full', () => {
    const sourced = {
      getName: () => 'pr-reviewer',
      getNamespace: () => 'kagent',
      getHeaderValue: () => undefined,
      getHeader: (header: string) =>
        header === 'X-Muster-Toolset'
          ? {
              name: header,
              valueFrom: {
                type: 'ConfigMap',
                name: 'agent-tools',
                key: 'toolset',
              },
            }
          : undefined,
    };
    expect(
      toolsetOfAgent(agent('pr-reviewer'), 'muster', [
        sourced as unknown as ToolsetCarrier,
      ]),
    ).toEqual({ state: 'unresolved', carrier: 'pr-reviewer', sourced: true });
  });

  // The Generic chart renders the gateway into a RemoteMCPServer named after
  // the agent; a hand-written template may bind a shared gateway by name.
  it('recognises the agent’s own carrier and the shared gateway as gateway bindings', () => {
    expect(isGatewayBinding(agent(), binding('pr-reviewer'), 'muster')).toBe(
      true,
    );
    expect(isGatewayBinding(agent(), binding('muster'), 'muster')).toBe(true);
    expect(isGatewayBinding(agent(), binding('grafana'), 'muster')).toBe(false);
    expect(
      gatewayBindings(agent('grafana', 'pr-reviewer'), 'muster').map(
        b => b.server.name,
      ),
    ).toEqual(['pr-reviewer']);
  });

  it('reads the declared toolset off the carrier the gateway binding names', () => {
    expect(
      toolsetOfAgent(agent('pr-reviewer'), 'muster', [
        carrier('pr-reviewer', 'preset:read-only,workflow:incident-triage'),
      ]),
    ).toEqual({
      state: 'declared',
      selectors: ['preset:read-only', 'workflow:incident-triage'],
      carrier: 'pr-reviewer',
    });
  });

  it('reports implicit full access for a carrier without the header', () => {
    expect(
      toolsetOfAgent(agent('pr-reviewer'), 'muster', [carrier('pr-reviewer')]),
    ).toEqual({ state: 'implicit-full', carrier: 'pr-reviewer' });
  });

  it('reports no gateway when no binding reaches it (what preset:none renders to)', () => {
    expect(
      toolsetOfAgent(agent('grafana'), 'muster', [carrier('grafana', 'x')]),
    ).toEqual({ state: 'no-gateway' });
    expect(toolsetOfAgent(agent(), 'muster', [])).toEqual({
      state: 'no-gateway',
    });
  });

  // An unreadable carrier is not evidence of anything, least of all full access.
  it('leaves the toolset unresolved while the carrier cannot be read', () => {
    expect(toolsetOfAgent(agent('pr-reviewer'), 'muster', undefined)).toEqual({
      state: 'unresolved',
      carrier: 'pr-reviewer',
    });
    expect(toolsetOfAgent(agent('pr-reviewer'), 'muster', [])).toEqual({
      state: 'unresolved',
      carrier: 'pr-reviewer',
    });
    // A same-named server in another namespace is not the carrier.
    expect(
      toolsetOfAgent(agent('pr-reviewer'), 'muster', [
        carrier('pr-reviewer', 'preset:full', 'elsewhere'),
      ]),
    ).toEqual({ state: 'unresolved', carrier: 'pr-reviewer' });
  });

  // The agent page's Tools tab: the same rule as the toolset read, from the
  // agent alone and then from what its carrier declares.
  it('says whether the agent binds the gateway by the same rule', () => {
    expect(bindsGateway(agent('pr-reviewer'))).toBe(true);
    expect(bindsGateway(agent('grafana', 'muster'))).toBe(true);
    expect(bindsGateway(agent('grafana'))).toBe(false);
    expect(bindsGateway(agent())).toBe(false);
  });

  it('gives the agent tools unless it has no gateway or declares preset:none', () => {
    const hasTools = (...carriers: ReturnType<typeof carrier>[]) =>
      toolsetHasTools(toolsetOfAgent(agent('pr-reviewer'), 'muster', carriers));
    expect(hasTools(carrier('pr-reviewer', 'preset:read-only'))).toBe(true);
    expect(hasTools(carrier('pr-reviewer'))).toBe(true);
    expect(hasTools(carrier('pr-reviewer', 'preset:none'))).toBe(false);
    // Not read yet, or not there: the tab stays, and says why on it.
    expect(hasTools()).toBe(true);
    expect(
      toolsetHasTools(
        toolsetOfAgent(agent('pr-reviewer'), 'muster', undefined),
      ),
    ).toBe(true);
    expect(
      toolsetHasTools(toolsetOfAgent(agent('grafana'), 'muster', [])),
    ).toBe(false);
  });

  it('prefers a declaring carrier over an unreadable one when several bindings reach the gateway', () => {
    expect(
      toolsetOfAgent(agent('muster', 'pr-reviewer'), 'muster', [
        carrier('pr-reviewer', 'preset:read-only'),
      ]),
    ).toEqual({
      state: 'declared',
      selectors: ['preset:read-only'],
      carrier: 'pr-reviewer',
    });
  });
});

describe('describeToolset', () => {
  it('summarises every state for a table cell', () => {
    expect(describeToolset(undefined)).toEqual({
      summary: '—',
      detail: 'carrier not read',
    });
    expect(describeToolset({ state: 'unresolved', carrier: 'a' })).toEqual({
      summary: '—',
      detail: 'a not readable',
    });
    expect(describeToolset({ state: 'no-gateway' })).toEqual({
      summary: 'No tools',
      inactive: true,
    });
    expect(describeToolset({ state: 'implicit-full', carrier: 'a' })).toEqual({
      summary: 'Full gateway access',
      detail: 'no toolset declared',
    });
    expect(
      describeToolset({
        state: 'declared',
        selectors: ['preset:none'],
        carrier: 'a',
      }),
    ).toEqual({ summary: 'No tools', detail: 'preset:none', inactive: true });
    expect(
      describeToolset({
        state: 'declared',
        selectors: ['preset:full'],
        carrier: 'a',
      }),
    ).toEqual({ summary: 'Full gateway access', detail: 'preset:full' });
    expect(
      describeToolset({
        state: 'declared',
        selectors: ['preset:read-only', 'server:pro'],
        carrier: 'a',
      }),
    ).toEqual({
      summary: 'Read-only tools, server:pro',
      detail: '2 selectors',
    });
    expect(
      describeToolset({
        state: 'declared',
        selectors: ['preset:read-only'],
        carrier: 'a',
      }),
    ).toEqual({ summary: 'Read-only tools', detail: 'preset:read-only' });
    expect(
      describeToolset({
        state: 'declared',
        selectors: ['server:pro'],
        carrier: 'a',
      }),
    ).toEqual({ summary: 'server:pro', detail: '1 selector' });
    expect(
      describeToolset({
        state: 'declared',
        selectors: ['preset:ops'],
        carrier: 'a',
      }),
    ).toEqual({ summary: 'preset:ops', detail: '1 selector' });
  });
});

const SERVERS: ServerInfo[] = [
  {
    name: 'kubernetes-gazelle',
    family: 'kubernetes',
    group: 'infrastructure',
    toolNamePrefix: 'x_kubernetes',
    state: 'Connected',
    oauth: false,
  },
  {
    name: 'kubernetes-golem',
    family: 'kubernetes',
    group: 'infrastructure',
    toolNamePrefix: 'x_kubernetes',
    state: 'Failed',
    oauth: false,
  },
  {
    name: 'agent-manager',
    group: 'agent-platform',
    toolNamePrefix: 'x_agent-manager',
    state: 'Connected',
    oauth: false,
  },
  {
    name: 'pro',
    group: 'registered',
    toolNamePrefix: 'x_pro',
    state: 'Auth Required',
    oauth: true,
  },
];

function tool(name: string, extra: Partial<ToolSummary> = {}): ToolSummary {
  return { name, ...extra };
}

describe('serverOfTool', () => {
  it("prefers muster's server field, falling back to the longest prefix", () => {
    expect(serverOfTool(tool('anything', { server: 'pro' }), SERVERS)).toBe(
      'pro',
    );
    expect(serverOfTool(tool('x_kubernetes_get_pods'), SERVERS)).toBe(
      'kubernetes',
    );
    expect(serverOfTool(tool('x_agent-manager_create_agent'), SERVERS)).toBe(
      'agent-manager',
    );
    expect(serverOfTool(tool('x_unknown_thing'), SERVERS)).toBeUndefined();
  });
});

describe('localToolName', () => {
  it('drops the connector’s prefix', () => {
    expect(localToolName('x_tcp-tools_dns_domain_ready', ['x_tcp-tools'])).toBe(
      'dns_domain_ready',
    );
  });

  it('takes a server name holding `-` and `_` whole, by its longest prefix', () => {
    expect(
      localToolName('x_public-agents-demo_org_postfach_reply_email', [
        'x_public-agents-demo',
        'x_public-agents-demo_org',
      ]),
    ).toBe('postfach_reply_email');
  });

  it('leaves a name without the prefix, or nothing after it, as it is', () => {
    expect(localToolName('core_service_list', ['x_kubernetes'])).toBe(
      'core_service_list',
    );
    expect(localToolName('x_kubernetes_get_pods', undefined)).toBe(
      'x_kubernetes_get_pods',
    );
    expect(localToolName('x_kubernetes', ['x_kubernetes'])).toBe(
      'x_kubernetes',
    );
    expect(localToolName('x_kubernetes_', ['x_kubernetes'])).toBe(
      'x_kubernetes_',
    );
    // A prefix only counts up to its `_`: `x_kube` is not `x_kubernetes`'s.
    expect(localToolName('x_kubernetes_get_pods', ['x_kube'])).toBe(
      'x_kubernetes_get_pods',
    );
  });
});

describe('rowToolNamePrefixes', () => {
  const bucketOf = (
    name: string,
    tools: ToolSummary[],
    toolNamePrefixes?: string[],
  ) => ({ name, tools, toolNamePrefixes });

  it('takes the CRs’ prefixes where there are any', () => {
    expect(
      rowToolNamePrefixes(
        bucketOf('kubernetes', [tool('x_k8s_get_pods')], ['x_k8s']),
      ),
    ).toEqual(['x_k8s']);
  });

  it('reads it off muster’s key for a server no CR describes', () => {
    expect(
      rowToolNamePrefixes(
        bucketOf('github', [tool('x_github_get_pr', { server: 'github' })]),
      ),
    ).toEqual(['x_github']);
    expect(
      rowToolNamePrefixes(
        bucketOf('public-agents-demo/hand_book', [
          tool('x_public-agents-demo_hand_book_read', {
            server: 'public-agents-demo/hand_book',
          }),
        ]),
      ),
    ).toEqual(['x_public-agents-demo_hand_book']);
  });

  it('does not guess one where muster named no server', () => {
    expect(
      rowToolNamePrefixes(bucketOf('github', [tool('x_github_get_pr')])),
    ).toBeUndefined();
  });
});

describe('shownToolNames', () => {
  it('shows a connector’s tools without its prefix', () => {
    const shown = shownToolNames(
      [tool('x_tcp-tools_dns_domain_ready'), tool('core_service_list')],
      ['x_tcp-tools'],
    );
    expect(shown.get('x_tcp-tools_dns_domain_ready')).toBe('dns_domain_ready');
    expect(shown.get('core_service_list')).toBe('core_service_list');
  });

  it('keeps the full names of tools that would read the same', () => {
    const shown = shownToolNames(
      [
        tool('x_kubernetes-a_get_pods'),
        tool('x_kubernetes-b_get_pods'),
        tool('x_kubernetes-a_list_nodes'),
      ],
      ['x_kubernetes-a', 'x_kubernetes-b'],
    );
    expect([...shown.values()]).toEqual([
      'x_kubernetes-a_get_pods',
      'x_kubernetes-b_get_pods',
      'list_nodes',
    ]);
  });
});

describe('connector display names', () => {
  const named: ServerInfo[] = [
    { ...SERVERS[0], displayName: 'Kubernetes' },
    SERVERS[1],
    { ...SERVERS[3], displayName: 'Planning' },
    SERVERS[2],
  ];

  it('names a surface by the display name its CRs agree on, else its name', () => {
    const labels = connectorLabels(named);
    expect(labels.get('kubernetes')).toBe('Kubernetes');
    expect(labels.get('pro')).toBe('Planning');
    expect(labels.get('agent-manager')).toBe('agent-manager');
  });

  it('names connectors that would read the same by their own names', () => {
    const labels = connectorLabels([
      { ...SERVERS[2], displayName: 'Manager' },
      { ...SERVERS[3], displayName: 'Manager' },
    ]);
    expect(labels.get('agent-manager')).toBe('agent-manager');
    expect(labels.get('pro')).toBe('pro');
  });

  it('sorts the catalogue by what people read', () => {
    const [registered] = buildCatalogue(
      [],
      [
        { ...SERVERS[3], name: 'zz-github', displayName: 'GitHub' },
        { ...SERVERS[3], name: 'jira' },
      ],
      [],
    );
    expect(registered.servers.map(bucketLabel)).toEqual(['GitHub', 'jira']);
  });

  it('names the connector of a tool and of a usage row by its display name', () => {
    expect(connectorOfTool('x_kubernetes_get_pods', named)).toEqual({
      connector: 'Kubernetes',
      tool: 'get_pods',
    });
    expect(connectorName('kubernetes-golem', named)).toBe('Kubernetes');
    expect(connectorName('pro', named)).toBe('Planning');
    expect(connectorName('unknown', named)).toBe('unknown');
  });

  it('labels the catalogue buckets, keeping the name selectors use', () => {
    const buckets = buildCatalogue([], named, []).flatMap(g => g.servers);
    const kubernetes = buckets.find(b => b.name === 'kubernetes')!;
    expect(bucketLabel(kubernetes)).toBe('Kubernetes');
    const manager = buckets.find(b => b.name === 'agent-manager')!;
    expect(manager.displayName).toBeUndefined();
    expect(bucketLabel(manager)).toBe('agent-manager');
  });
});

describe('buildCatalogue', () => {
  it('sorts a connector’s tools by the name its rows show', () => {
    const [infra] = buildCatalogue(
      [
        tool('x_kubernetes-b_alpha', { server: 'kubernetes' }),
        tool('x_kubernetes-a_beta', { server: 'kubernetes' }),
      ],
      [
        { ...SERVERS[0], toolNamePrefix: 'x_kubernetes-a' },
        { ...SERVERS[1], toolNamePrefix: 'x_kubernetes-b' },
      ],
      [],
    );
    expect(infra.servers[0].tools.map(t => t.name)).toEqual([
      'x_kubernetes-b_alpha',
      'x_kubernetes-a_beta',
    ]);
  });

  it('gives a bucket its server’s tags, a family every member’s', () => {
    const [infra, , registered] = buildCatalogue(
      [],
      [
        { ...SERVERS[0], tags: ['clusters'] },
        { ...SERVERS[1], tags: ['ops', 'clusters'] },
        SERVERS[2],
        { ...SERVERS[3], tags: ['projects'] },
      ],
      [],
    );
    expect(infra.servers[0].tags).toEqual(['clusters', 'ops']);
    expect(registered.servers[0].tags).toEqual(['projects']);
  });

  it('groups by the tool-group label, with core tools and workflows set apart', () => {
    const groups = buildCatalogue(
      [
        tool('x_kubernetes_get_pods', {
          server: 'kubernetes',
          kind: 'tool',
          annotations: { readOnlyHint: true },
        }),
        tool('x_agent-manager_create_agent', {
          server: 'agent-manager',
          kind: 'tool',
        }),
        tool('core_service_list', { kind: 'core' }),
        tool('workflow_incident-triage', { kind: 'workflow' }),
        tool('x_thirdparty_do', { server: 'thirdparty', kind: 'tool' }),
      ],
      SERVERS,
      ['pro'],
    );

    expect(groups.map(g => g.key)).toEqual([
      'infrastructure',
      'agent-platform',
      'registered',
      'workflows',
    ]);

    const [infra, platform, registered, workflows] = groups;
    expect(infra.servers.map(s => s.name)).toEqual(['kubernetes']);
    expect(infra.servers[0].isFamily).toBe(true);
    expect(infra.servers[0].tools.map(t => t.name)).toEqual([
      'x_kubernetes_get_pods',
    ]);
    // The family's worst member state is what the row reports.
    expect(infra.servers[0].state).toBe('Failed');

    expect(platform.servers.map(s => s.name)).toEqual(['agent-manager']);
    expect(platform.platformAdministration.map(t => t.name)).toEqual([
      'core_service_list',
    ]);

    // Every registered CR is listed even when its tools are not; a server
    // muster named without any CR is listed too.
    expect(registered.servers.map(s => s.name)).toEqual(['pro', 'thirdparty']);
    expect(registered.servers[0]).toMatchObject({
      needsSignIn: true,
      canSignIn: true,
      tools: [],
    });
    expect(registered.servers[1]).toMatchObject({
      unknownServer: true,
      needsSignIn: false,
    });

    expect(workflows.workflows.map(t => t.name)).toEqual([
      'workflow_incident-triage',
    ]);
  });

  it("names a public namespace's server by its organization, not as the organization's own, whether a CR, a tool or the sign-in list names it", () => {
    const quince = { organization: 'quince', member: false };
    // The directory names `shared-zz9` public; its name says nothing.
    const publicOwnerOf = (key: string) =>
      key.startsWith('shared-zz9/') ? quince : undefined;
    const registered = buildCatalogue(
      [
        tool('x_shared-zz9_notes_read', {
          server: 'shared-zz9/notes',
          kind: 'tool',
        }),
        tool('x_agents-acme_wiki_read', {
          server: 'agents-acme/wiki',
          kind: 'tool',
        }),
      ],
      [
        {
          name: 'shared-zz9/handbook',
          group: 'registered',
          toolNamePrefix: 'x_shared-zz9_handbook',
          oauth: false,
        },
      ],
      ['shared-zz9/calendar'],
      publicOwnerOf,
    ).flatMap(group => group.servers);

    expect(
      registered.map(({ name, publicOwner, organizationOwn }) => ({
        name,
        publicOwner,
        organizationOwn,
      })),
    ).toEqual([
      {
        name: 'agents-acme/wiki',
        publicOwner: undefined,
        organizationOwn: true,
      },
      {
        name: 'shared-zz9/calendar',
        publicOwner: quince,
        organizationOwn: undefined,
      },
      {
        name: 'shared-zz9/handbook',
        publicOwner: quince,
        organizationOwn: undefined,
      },
      {
        name: 'shared-zz9/notes',
        publicOwner: quince,
        organizationOwn: undefined,
      },
    ]);
  });

  it('attributes tools by prefix on an aggregator that reports no server field', () => {
    const groups = buildCatalogue(
      [tool('x_kubernetes_get_pods'), tool('core_service_list')],
      SERVERS,
      [],
    );
    expect(
      groups.find(g => g.key === 'infrastructure')?.servers[0].tools,
    ).toEqual([tool('x_kubernetes_get_pods')]);
    expect(
      groups.find(g => g.key === 'agent-platform')?.platformAdministration,
    ).toEqual([tool('core_service_list')]);
  });

  it('stops offering the sign-in once the session lists a server’s tools', () => {
    const groups = buildCatalogue(
      [tool('x_pro_list_boards', { server: 'pro' })],
      SERVERS,
      [],
    );
    const pro = groups
      .find(g => g.key === 'registered')
      ?.servers.find(s => s.name === 'pro');
    expect(pro?.needsSignIn).toBe(false);
    expect(pro?.tools).toHaveLength(1);
  });

  it('keeps a family member muster names in servers_requiring_auth on the family row, not as a server of its own', () => {
    const groups = buildCatalogue(
      [],
      [
        {
          name: 'kubernetes-lab-01',
          family: 'kubernetes',
          group: 'infrastructure',
          toolNamePrefix: 'x_kubernetes',
          state: 'Auth Required',
          oauth: true,
        },
        {
          name: 'kubernetes-lab-02',
          family: 'kubernetes',
          group: 'infrastructure',
          toolNamePrefix: 'x_kubernetes',
          state: 'Auth Required',
          oauth: true,
        },
      ],
      ['kubernetes-lab-01', 'kubernetes-lab-02', 'somewhere-else'],
    );
    expect(
      groups.map(group => [
        group.key,
        group.servers.map(bucket => [bucket.name, bucket.needsSignIn]),
      ]),
    ).toEqual([
      ['infrastructure', [['kubernetes', true]]],
      ['registered', [['somewhere-else', true]]],
    ]);
  });

  it('flags server: selectors whose server the caller cannot see', () => {
    const groups = buildCatalogue([], SERVERS, ['pro']);
    expect(
      unsignedServerSelectors(
        ['server:pro', 'server:kubernetes', 'tool:x_pro_x'],
        groups,
      ),
    ).toEqual(['server:pro']);
  });
});

describe('markers', () => {
  it('lets read-only win over the MCP default destructive hint', () => {
    // Live shape from agent-manager through muster 5.11.0: both hints true.
    expect(
      isDestructive({
        annotations: { readOnlyHint: true, destructiveHint: true },
      }),
    ).toBe(false);
    expect(isDestructive({ annotations: { destructiveHint: true } })).toBe(
      true,
    );
    expect(
      isReadOnly({
        annotations: { readOnlyHint: true, destructiveHint: true },
      }),
    ).toBe(true);
    expect(isDestructive({})).toBe(false);
  });
});

describe('selectorForTool', () => {
  it('uses workflow: for workflows and tool: for everything else', () => {
    expect(selectorForTool(tool('workflow_incident-triage'))).toBe(
      'workflow:incident-triage',
    );
    expect(selectorForTool(tool('run', { kind: 'workflow' }))).toBe(
      'workflow:run',
    );
    expect(selectorForTool(tool('x_kubernetes_get_pods'))).toBe(
      'tool:x_kubernetes_get_pods',
    );
    expect(selectorForTool(tool('core_service_list'))).toBe(
      'tool:core_service_list',
    );
  });
});

describe('muster answers', () => {
  it('tells an evaluated toolset from an ignored one by the echo', () => {
    expect(toolsetWasEvaluated({ toolset: ['preset:read-only'] })).toBe(true);
    expect(toolsetWasEvaluated({ toolset: [] })).toBe(true);
    expect(toolsetWasEvaluated({})).toBe(false);
  });

  it('recognises the unknown-preset refusal', () => {
    expect(
      isUnknownPresetError(
        'toolset [preset:foo] names unknown preset "foo"; known presets: read-only, none, full',
      ),
    ).toBe(true);
    expect(isUnknownPresetError('Muster request failed with status 503')).toBe(
      false,
    );
  });
});

describe('groupWorkflows', () => {
  const wf = (name: string): ToolSummary => ({
    name: `workflow_${name}`,
    kind: 'workflow',
  });

  it('leaves a short catalogue ungrouped', () => {
    expect(groupWorkflows(['a-1', 'a-2', 'b-1'].map(wf))).toBeUndefined();
    expect(groupWorkflows([])).toBeUndefined();
  });

  it('groups by the leading name segment, labels with the longest shared prefix, gathers singletons last', () => {
    const groups = groupWorkflows(
      [
        'mc-etcd-space-low',
        'mc-node-not-ready',
        'mc-api-down',
        'wc-pod-pending',
        'wc-node-taint',
        'cert-manager-down',
        'cert-manager-too-many-requests',
        'certificate-expiring',
        'kube-api-latency',
        'kube-controller-down',
        'kube_scheduler_down',
        'flux-helm-release-failed',
        'flux-kustomization-failed',
        'lonely-one',
        'another-single',
      ].map(wf),
    );
    expect(
      groups?.map(group => [
        group.key,
        group.label,
        group.workflows.map(entry => entry.name),
      ]),
    ).toEqual([
      [
        'cert',
        'cert-manager',
        [
          'workflow_cert-manager-down',
          'workflow_cert-manager-too-many-requests',
        ],
      ],
      [
        'flux',
        'flux',
        [
          'workflow_flux-helm-release-failed',
          'workflow_flux-kustomization-failed',
        ],
      ],
      [
        'kube',
        'kube',
        [
          'workflow_kube_scheduler_down',
          'workflow_kube-api-latency',
          'workflow_kube-controller-down',
        ],
      ],
      [
        'mc',
        'mc',
        [
          'workflow_mc-api-down',
          'workflow_mc-etcd-space-low',
          'workflow_mc-node-not-ready',
        ],
      ],
      ['wc', 'wc', ['workflow_wc-node-taint', 'workflow_wc-pod-pending']],
      [
        OTHER_WORKFLOWS_KEY,
        'Other workflows',
        [
          'workflow_another-single',
          'workflow_certificate-expiring',
          'workflow_lonely-one',
        ],
      ],
    ]);
  });
});

describe('groupWorkflows key collisions', () => {
  it('keeps the singleton bucket distinct from a real "other" prefix', () => {
    // Two groups sharing a key are one React key and one accordion id: the
    // pair then opens and closes together. A leading segment never contains a
    // hyphen, which is what keeps OTHER_WORKFLOWS_KEY out of their space.
    const workflows = [
      ...['other-alpha', 'other-beta'].map(name => ({
        name: `workflow_${name}`,
        kind: 'workflow' as const,
      })),
      ...Array.from({ length: 12 }, (_, index) => ({
        name: `workflow_lonely${index}-thing`,
        kind: 'workflow' as const,
      })),
    ];

    const groups = groupWorkflows(workflows);

    expect(groups).toBeDefined();
    const keys = groups!.map(group => group.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('other');
    expect(keys).toContain(OTHER_WORKFLOWS_KEY);
  });
});

describe('catalogueInventory', () => {
  it('counts servers, their tools, core tools and workflows across the groups', () => {
    const groups = buildCatalogue(
      [
        { name: 'x_kubernetes_get_pods', server: 'kubernetes', kind: 'tool' },
        { name: 'x_kubernetes_get_nodes', server: 'kubernetes', kind: 'tool' },
        { name: 'core_service_list', kind: 'core' },
        { name: 'workflow_triage', kind: 'workflow' },
      ],
      [
        {
          name: 'kubernetes-a',
          family: 'kubernetes',
          group: 'infrastructure',
          toolNamePrefix: 'x_kubernetes',
          oauth: false,
        },
        {
          name: 'pro',
          group: 'registered',
          toolNamePrefix: 'x_pro',
          state: 'Auth Required',
          oauth: true,
        },
      ],
      ['pro'],
    );
    expect(catalogueInventory(groups)).toEqual({
      servers: 2,
      tools: 2,
      platformAdministration: 1,
      workflows: 1,
    });
    expect(countNoun(1, 'tool')).toBe('1 tool');
    expect(countNoun(2, 'tool')).toBe('2 tools');
  });
});

describe('connectionOf', () => {
  it('reads a server as the Customize page does', () => {
    expect(connectionOf([{ state: 'Connected' }], false)).toBeUndefined();
    expect(connectionOf([{ state: 'Auth Required' }], false)).toBeUndefined();
    for (const state of [
      'Disconnected',
      'Failed',
      'Stopped',
      'Starting',
      'Connecting',
      undefined,
    ]) {
      expect(connectionOf([{ state }], false)).toBe('not-connected');
    }
    expect(
      connectionOf([{ state: 'Disconnected', suspended: true }], false),
    ).toBe('deactivated');
  });

  it('reads a family partly connected while some member is', () => {
    expect(
      connectionOf([{ state: 'Awaiting Session' }, { state: 'Failed' }], true),
    ).toBe('partial');
    expect(
      connectionOf([{ state: 'Stopped' }, { state: 'Disconnected' }], true),
    ).toBe('not-connected');
    expect(
      connectionOf([{ state: 'Connected' }, { state: 'Running' }], true),
    ).toBeUndefined();
  });
});

describe('shownConnection', () => {
  const bucket = (
    extra: { needsSignIn?: boolean; tools?: ToolSummary[] } = {},
  ) => ({
    connection: 'not-connected' as const,
    needsSignIn: false,
    tools: [],
    ...extra,
  });

  it('shows the connection of a connector that lists nothing', () => {
    expect(shownConnection(bucket())).toBe('not-connected');
  });

  it('leaves a signing-in or listing connector to its own line', () => {
    expect(shownConnection(bucket({ needsSignIn: true }))).toBeUndefined();
    expect(
      shownConnection(bucket({ tools: [{ name: 'x_jira_search' }] })),
    ).toBeUndefined();
  });
});

describe('buildCatalogue connections', () => {
  it('carries each connector’s connection and tool-name prefixes', () => {
    const [infra, , registered] = buildCatalogue(
      [],
      [
        ...SERVERS,
        {
          name: 'jira',
          group: 'registered',
          toolNamePrefix: 'x_jira',
          state: 'Disconnected',
          suspended: true,
          oauth: false,
        },
      ],
      [],
    );
    expect(infra.servers[0]).toMatchObject({
      connection: 'partial',
      toolNamePrefixes: ['x_kubernetes'],
    });
    const byName = new Map(registered.servers.map(b => [b.name, b]));
    expect(byName.get('jira')?.connection).toBe('deactivated');
    expect(byName.get('pro')?.connection).toBeUndefined();
  });
});

describe('isToolsetRefusal', () => {
  it.each([
    [
      'unknown preset',
      Object.assign(
        new Error('toolset [preset:foo] names unknown preset "foo"'),
        { status: 422 },
      ),
      true,
    ],
    [
      'count',
      Object.assign(
        new Error(
          'toolset [a] has 129 selectors, more than the 128 allowed inline; define a preset',
        ),
        { status: 422 },
      ),
      true,
    ],
    [
      'bytes',
      Object.assign(
        new Error(
          'toolset encodes to 9000 bytes, more than the 8192 allowed inline; define a preset',
        ),
        { status: 422 },
      ),
      true,
    ],
    ['422', Object.assign(new Error('refused'), { status: 422 }), true],
    [
      '500 with refusal text',
      Object.assign(
        new Error('toolset [preset:foo] names unknown preset "foo"'),
        { status: 500 },
      ),
      false,
    ],
    ['400', Object.assign(new Error('refused'), { status: 400 }), false],
    [
      '401',
      Object.assign(new Error('session expired'), { status: 401 }),
      false,
    ],
    ['403', Object.assign(new Error('forbidden'), { status: 403 }), false],
    ['429', Object.assign(new Error('slow down'), { status: 429 }), false],
    ['503', Object.assign(new Error('unavailable'), { status: 503 }), false],
    ['no status', new Error('fetch failed'), false],
    ['not an error', 'toolset [', false],
  ])('%s', (_case, error, refused) => {
    expect(isToolsetRefusal(error)).toBe(refused);
  });
});

describe('selectionForTenant', () => {
  const selection = [
    'server:github',
    'server:agents-payments-x7k2q/wiki',
    'server:agents-risk-p3m9z/wiki',
    'tool:x_agents-payments-x7k2q_wiki_search',
    'tool:x_kagent_list_agents',
    'tool:x_public-agents_notes_read',
    'preset:read-only',
  ];

  // `platform`: the platform's namespace get_info names on the installation,
  // `kagent` before the change-over, `public-agents` after it.
  it.each([
    [
      'another organization',
      'agents-payments-x7k2q',
      'agents-risk-p3m9z',
      'kagent',
      [
        'server:github',
        'server:agents-risk-p3m9z/wiki',
        'tool:x_kagent_list_agents',
        'tool:x_public-agents_notes_read',
        'preset:read-only',
      ],
    ],
    [
      // A shared server's tools may start with the platform's namespace.
      'an organization, from the platform',
      'kagent',
      'agents-payments-x7k2q',
      'kagent',
      [
        'server:github',
        'server:agents-payments-x7k2q/wiki',
        'tool:x_agents-payments-x7k2q_wiki_search',
        'tool:x_kagent_list_agents',
        'tool:x_public-agents_notes_read',
        'preset:read-only',
      ],
    ],
    [
      'an organization, from the platform after the change-over',
      'public-agents',
      'agents-payments-x7k2q',
      'public-agents',
      [
        'server:github',
        'server:agents-payments-x7k2q/wiki',
        'tool:x_agents-payments-x7k2q_wiki_search',
        'tool:x_kagent_list_agents',
        'tool:x_public-agents_notes_read',
        'preset:read-only',
      ],
    ],
    [
      // The namespace left may be the platform's: no tool goes by its name.
      'another organization, with no platform namespace named',
      'agents-payments-x7k2q',
      'agents-risk-p3m9z',
      undefined,
      [
        'server:github',
        'server:agents-risk-p3m9z/wiki',
        'tool:x_agents-payments-x7k2q_wiki_search',
        'tool:x_kagent_list_agents',
        'tool:x_public-agents_notes_read',
        'preset:read-only',
      ],
    ],
    [
      'another installation',
      'agents-payments-x7k2q',
      null,
      'kagent',
      [
        'server:github',
        'tool:x_kagent_list_agents',
        'tool:x_public-agents_notes_read',
        'preset:read-only',
      ],
    ],
    [
      'no namespace yet',
      'agents-payments-x7k2q',
      undefined,
      'kagent',
      selection,
    ],
  ])(
    'keeps for %s only what the agent there is offered',
    (_, leaving, tenant, platform, kept) => {
      expect(selectionForTenant(selection, leaving, tenant, platform)).toEqual(
        kept,
      );
    },
  );

  // A public namespace's name says nothing of its organization: the
  // directory names it public, from agent-manager's answers.
  const isPublicNamespace = (namespace: string) => namespace === 'shared-zz9';

  // A public connector's All, another's Read-only (its tools one by one), an
  // organization's own connector and a tool of one of muster's own.
  const withPublic = [
    'server:shared-zz9/handbook',
    'tool:x_shared-zz9_notes_read',
    'server:agents-payments-x7k2q/wiki',
    'tool:x_kubernetes_get_pods',
  ];
  const publicKept = [
    'server:shared-zz9/handbook',
    'tool:x_shared-zz9_notes_read',
    'tool:x_kubernetes_get_pods',
  ];

  it.each([
    [
      'another organization',
      'agents-payments-x7k2q',
      'agents-risk-p3m9z',
      publicKept,
    ],
    [
      'the organization first picked',
      undefined,
      'agents-risk-p3m9z',
      publicKept,
    ],
    [
      'an organization, from the public namespace',
      'shared-zz9',
      'agents-risk-p3m9z',
      publicKept,
    ],
    [
      'another installation',
      'agents-payments-x7k2q',
      null,
      ['tool:x_kubernetes_get_pods'],
    ],
  ])(
    "keeps a public namespace's connectors, All and Read-only, for %s only while the installation stays",
    (_, leaving, tenant, kept) => {
      expect(
        selectionForTenant(
          withPublic,
          leaving,
          tenant,
          'kagent',
          isPublicNamespace,
        ),
      ).toEqual(kept);
    },
  );
});

it('keeps connecting family members and unknown servers pending without sign-in offers', () => {
  const servers: ServerInfo[] = [
    {
      name: 'kubernetes-a',
      family: 'kubernetes',
      toolNamePrefix: 'x_kubernetes',
      group: 'infrastructure',
      oauth: true,
      state: 'Connected',
    },
  ];
  const groups = buildCatalogue([], servers, ['kubernetes-a'], undefined, [
    'kubernetes-a',
    'org-example/wiki',
  ]);
  const buckets = groups.flatMap(group => group.servers);
  for (const name of ['kubernetes', 'org-example/wiki']) {
    expect(buckets.find(bucket => bucket.name === name)).toMatchObject({
      connection: 'connecting',
      needsSignIn: false,
      tools: [],
    });
  }
});
