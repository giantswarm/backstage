// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- Mimir sample types are owned by the GS plugin.
import type {
  MimirMatrixSample,
  MimirMetricSample,
} from '@giantswarm/backstage-plugin-gs';
import type { AgentRow } from '../components/AgentsDataProvider';
import {
  deriveTokenRates,
  isCacheTokenType,
  type TokenRates,
} from './costEstimate';
import { WINDOW_DAYS } from './llmUsageQueries';
import {
  EMPTY_ORGANIZATION_DIRECTORY,
  type OrganizationDirectory,
} from './organizations';
import {
  namespacesSharingAName,
  tenantKindOf,
  tenantOf,
  type TenantKind,
} from './tenants';
import {
  chargedNamespaces,
  NO_PUBLIC_NAMESPACES,
  type PublicNamespaces,
  type UsageLineNamespaces,
} from './usageOrganization';
import {
  usageDataStart,
  type UsageDataStart,
  type UsageWindow,
} from './usageWindow';

/**
 * Reducers turning Mimir's answers into the rows the LLM usage views render.
 *
 * Every one of these is **total**: an unparseable sample is skipped, never
 * thrown on. A metrics page that breaks outright because one series carried a
 * value Prometheus calls `NaN` is worse than one that renders the rest — and
 * `NaN` is exactly what `histogram_quantile` answers for an empty histogram.
 * The same policy `normalizeSessionUsage` follows on the kagent wire.
 */

/** The gateway's own value for a call it could attribute to no caller at all. */
export const UNKNOWN_AGENT_LABEL = 'unknown';

export type TokenTypeTotals = {
  input: number;
  output: number;
  inputCacheRead: number;
  inputCacheWrite: number;
  /** Anything the gateway starts reporting that we do not know a name for. */
  other: number;
};

/**
 * What a row of the by-agent table is, so a reader is told rather than left
 * to guess: an agent the portal knows, one it knew once, or traffic the
 * gateway could attribute to no caller.
 */
export type LlmAgentRowKind = 'agent' | 'removed' | 'unattributed';

export type LlmAgentRow = {
  id: string;
  namespace: string;
  /** The raw `agent` label. */
  agent: string;
  kind: LlmAgentRowKind;
  /**
   * What to show: a known agent's display name; a removed agent's
   * `namespace/name`, the technical identity that is all that is left of it;
   * the caller's word for unattributed traffic.
   */
  label: string;
  /** Only an `agent` row has a page to link to. */
  href?: string;
  tokens: number;
  calls: number;
  /**
   * Priced spend, or `undefined` when the gateway recorded no cost for this
   * agent at all.
   *
   * The gateway records **nothing** for a model missing from its price
   * catalogue, so "no cost series" and "genuinely free" are one state in the
   * metric — and `$0.00` would assert the second. `undefined` renders as `—`;
   * the unpriced-models table is what resolves the ambiguity.
   */
  costUsd: number | undefined;
  /** Percentage of the window's total spend. `undefined` when nothing was priced. */
  sharePct: number | undefined;
};

export type LlmModelRow = {
  id: string;
  model: string;
  tokens: number;
  calls: number;
  /** As {@link LlmAgentRow.costUsd}: `undefined` when nothing was priced. */
  costUsd: number | undefined;
  /** Blended price of a million tokens of this model's traffic. */
  usdPerMillion: number | undefined;
  avgTokensPerCall: number | undefined;
  sharePct: number | undefined;
};

/** One agent's traffic on one model: the finest split the gateway reports. */
export type LlmAgentModelRow = {
  id: string;
  /** The raw `agent_namespace` label: the agent's organization. */
  namespace: string;
  /** The raw `agent` label. */
  agent: string;
  /** The raw `gen_ai_response_model` label, empty when the gateway had none. */
  model: string;
  tokens: number;
  calls: number;
  /** As {@link LlmAgentRow.costUsd}: `undefined` when nothing was priced. */
  costUsd: number | undefined;
};

/**
 * What a row of the by-organization table is: an Organization's tenant, the
 * platform tenant (the shared agents, no organization), another namespace
 * agents run in, or traffic attributed to no namespace at all.
 */
export type LlmOrganizationRowKind = TenantKind | 'unattributed';

/**
 * One organization's traffic: every agent of its namespace, the cost centre
 * of giantswarm/giantswarm#36698 (D8). Reduced from the same vectors as the
 * by-agent rows, so the two tables cannot disagree.
 */
export type LlmOrganizationRow = {
  id: string;
  /** The raw `agent_namespace` label; empty for unattributed traffic. */
  namespace: string;
  kind: LlmOrganizationRowKind;
  /**
   * What to show under the label "Organization": the organization's name,
   * `None` for the platform, `namespace <name>` for another namespace, the
   * caller's word for unattributed traffic.
   */
  label: string;
  /** The line under the label: the namespace, where the label is not it. */
  description?: string;
  /**
   * The organization's public namespace, when the row's figures include its
   * spend: the organization is the cost centre of both its lines.
   */
  publicNamespace?: string;
  tokens: number;
  calls: number;
  /** As {@link LlmAgentRow.costUsd}: `undefined` when nothing was priced. */
  costUsd: number | undefined;
  /** Percentage of the window's total spend. `undefined` when nothing was priced. */
  sharePct: number | undefined;
};

/**
 * An organization's two lines of spend: `private`, its organization
 * namespace, and `public`, the public namespace where it shares agents with
 * everyone on the installation.
 */
export type LlmUsageLineKind = 'private' | 'public';

/**
 * One line of an organization's spend, over the same vectors as the rest of
 * the page narrowed to it, so the two lines add up to its tiles.
 */
export type LlmUsageLine = {
  id: LlmUsageLineKind;
  kind: LlmUsageLineKind;
  /** The line's namespace, the gateway's `agent_namespace`. */
  namespace: string;
  tokens: number;
  calls: number;
  /** As {@link LlmAgentRow.costUsd}: `undefined` when nothing was priced. */
  costUsd: number | undefined;
  /** Percentage of the organization's spend. `undefined` when nothing was priced. */
  sharePct: number | undefined;
  /** The line's spend by person, when the view asked for the by-person rows. */
  byPerson?: LlmPersonRow[];
};

/** A person the gateway named, or the calls it named nobody for. */
export type LlmPersonRowKind = 'person' | 'unknown';

/**
 * One person's traffic: the gateway's `user` label, an email where the
 * runtime knew the person. The monthly view's chargeback rows beside the
 * agents' (giantswarm/backstage#2672).
 */
export type LlmPersonRow = {
  id: string;
  /** The raw `user` label; empty for calls the gateway named nobody for. */
  user: string;
  kind: LlmPersonRowKind;
  label: string;
  tokens: number;
  /** As {@link LlmAgentRow.costUsd}: `undefined` when nothing was priced. */
  costUsd: number | undefined;
  /** Percentage of the window's total spend. `undefined` when nothing was priced. */
  sharePct: number | undefined;
};

export type UnpricedModelRow = {
  id: string;
  requestModel: string;
  responseModel: string;
  status: string;
  lookups: number;
};

/**
 * One day of a stacked series: the day key, plus one numeric key per series.
 *
 * An index signature admitting `string | number` rather than an intersection
 * with `Record<string, number>` — that intersection is uninhabitable, because
 * `day` contradicts the index signature and TypeScript rejects every literal.
 * Read a series value through {@link seriesValue}, which narrows it back.
 */
export type LlmDailyEntry = { day: string; [series: string]: string | number };

/** One series' value for a day, or `0` — never the `day` string. */
function seriesValue(row: LlmDailyEntry, key: string): number {
  const value = row[key];
  return typeof value === 'number' ? value : 0;
}

export type LlmDailySeries = {
  rows: LlmDailyEntry[];
  /** The data keys present in `rows`, ranked by total so stacks read sensibly. */
  series: string[];
};

/** The one series key of {@link LlmUsage.callsPerDay}. */
export const CALLS_SERIES = 'calls';

export type LlmReliability = {
  totalRequests: number;
  errorRequests: number;
  errorRatePct: number | undefined;
  rateLimited: number;
  p50Seconds: number | undefined;
  p95Seconds: number | undefined;
  /**
   * Output speed of the median streamed call, from the per-output-token
   * histogram.
   *
   * `undefined` when nothing streamed: the quantile of an empty histogram is
   * `NaN`, and a gateway that observed no token cannot be said to have
   * produced them at any rate.
   */
  outputTokensPerSecond: number | undefined;
};

export type LlmUsageTotals = {
  /** As {@link LlmAgentRow.costUsd}: `undefined` when nothing was priced. */
  costUsd: number | undefined;
  tokens: number;
  calls: number;
  agents: number;
  models: number;
  usdPerMillion: number | undefined;
  avgTokensPerCall: number | undefined;
  /** Cache reads over all cache-eligible input tokens, as a percentage. */
  cacheReadSharePct: number | undefined;
  /**
   * The spend over the window before this one, when it was asked for:
   * `undefined` when nothing was priced then, or when the data does not reach
   * back to that window's start.
   */
  previousCostUsd?: number | undefined;
};

export type LlmUsage = {
  windowDays: number;
  /** The window the vectors cover, when the view named one; `windowDays` alone otherwise. */
  window?: UsageWindow;
  /**
   * The day still being written, whose row of the daily series is partial;
   * none for a window that has ended, whose last row is a whole day.
   */
  partialDay?: string;
  totals: LlmUsageTotals;
  tokenTypes: TokenTypeTotals;
  byAgent: LlmAgentRow[];
  byModel: LlmModelRow[];
  /** The same traffic rolled up by the namespace the agents run in. */
  byOrganization: LlmOrganizationRow[];
  /** The same traffic by the person behind the calls, when the view asked for it. */
  byPerson?: LlmPersonRow[];
  /**
   * The organization's private and public line, in that order, when the
   * view is narrowed to an organization with a public namespace.
   */
  lines?: LlmUsageLine[];
  /** Every agent and model pair, for a breakdown of one agent or one model. */
  byAgentModel: LlmAgentModelRow[];
  costPerDay: LlmDailySeries;
  tokensPerDay: LlmDailySeries;
  /**
   * Model calls per day — one series, keyed {@link CALLS_SERIES} — for the
   * Overview's activity heatmap. Absent unless the view asked for it
   * (`dailyCalls`); `null` when its query failed, so the heatmap can say so
   * rather than draw a calendar of empty days under a non-zero call total.
   */
  callsPerDay?: LlmDailySeries | null;
  reliability: LlmReliability;
  unpricedModels: UnpricedModelRow[];
  rates: TokenRates;
  /**
   * Where the gateway's records start, when that is after the window's first
   * day and it recorded nothing in the week before the window either: every
   * figure then covers fewer days than the window names. `undefined`
   * otherwise, and when there are no records at all.
   */
  dataStart?: UsageDataStart;
};

/**
 * A Prometheus sample value, or `undefined`.
 *
 * Values arrive as strings and include `NaN`, `+Inf` and `-Inf` — all three of
 * which `Number()` happily produces, and any of which would poison a running
 * total. Only a finite number counts.
 */
function sampleValue(raw: string | undefined): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function instantValue(sample: MimirMetricSample): number | undefined {
  return sampleValue(sample.value?.[1]);
}

/** Sum an instant vector, grouping by whatever `key` reads off each sample. */
function sumBy(
  samples: MimirMetricSample[] | undefined,
  key: (labels: Record<string, string>) => string,
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const sample of samples ?? []) {
    const value = instantValue(sample);
    if (value === undefined) {
      continue;
    }
    const labels = sample.metric ?? {};
    const group = key(labels);
    totals.set(group, (totals.get(group) ?? 0) + value);
  }
  return totals;
}

/**
 * Sum a token vector by `key`, counting each token once: the gateway counts
 * both cache types inside `input` as well as on their own, so they are left
 * out of every total (`isCacheTokenType`).
 */
function sumTokensBy(
  samples: MimirMetricSample[] | undefined,
  key: (labels: Record<string, string>) => string,
): Map<string, number> {
  return sumBy(
    samples?.filter(
      sample => !isCacheTokenType(sample.metric?.gen_ai_token_type),
    ),
    key,
  );
}

function sumValues(totals: Map<string, number>): number {
  let sum = 0;
  for (const value of totals.values()) {
    sum += value;
  }
  return sum;
}

function toRecord(totals: Map<string, number>): Record<string, number> {
  return Object.fromEntries(totals);
}

/**
 * A total, or `undefined` when the vector held no series at all.
 *
 * The distinction only matters for cost: zero is a real answer for a counter
 * that was observed, and no answer at all is what an unpriced model produces.
 */
function optionalTotal(
  totals: Map<string, number>,
  key: string,
): number | undefined {
  return totals.has(key) ? totals.get(key) : undefined;
}

function optionalSum(totals: Map<string, number>): number | undefined {
  return totals.size === 0 ? undefined : sumValues(totals);
}

function percent(
  part: number | undefined,
  whole: number | undefined,
): number | undefined {
  if (part === undefined || whole === undefined) {
    return undefined;
  }
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) {
    return undefined;
  }
  return (part / whole) * 100;
}

function perMillion(
  costUsd: number | undefined,
  tokens: number,
): number | undefined {
  if (costUsd === undefined || tokens <= 0 || costUsd <= 0) {
    return undefined;
  }
  return (costUsd / tokens) * 1_000_000;
}

function ratePerCall(tokens: number, calls: number): number | undefined {
  if (calls <= 0) {
    return undefined;
  }
  return tokens / calls;
}

/** `agent_namespace|agent`, the key both the cost and token vectors share. */
function agentKey(labels: Record<string, string>): string {
  return `${labels.agent_namespace ?? ''}|${labels.agent ?? ''}`;
}

function modelKey(labels: Record<string, string>): string {
  return labels.gen_ai_response_model ?? '';
}

function tokenTypeKey(labels: Record<string, string>): string {
  // An empty string is meaningful: it is what a metric *without* the
  // `gen_ai_token_type` label reduces to, which is how `deriveTokenRates`
  // detects that only a blended rate is available.
  return labels.gen_ai_token_type ?? '';
}

export function reduceTokenTypes(
  totals: Record<string, number>,
): TokenTypeTotals {
  const known = {
    input: totals.input ?? 0,
    output: totals.output ?? 0,
    inputCacheRead: totals.input_cache_read ?? 0,
    inputCacheWrite: totals.input_cache_write ?? 0,
  };
  const accounted =
    known.input + known.output + known.inputCacheRead + known.inputCacheWrite;
  const all = Object.values(totals).reduce((acc, v) => acc + (v ?? 0), 0);

  return { ...known, other: Math.max(all - accounted, 0) };
}

/**
 * Cache reads over every input token: `input`, which holds the cache types.
 *
 * The figure that says whether prompt caching is paying off: cache reads are
 * priced at a fraction of fresh input, so this falling towards zero is a bill
 * about to rise. `undefined` when there is no input traffic at all, which is
 * not the same as caching being broken.
 */
export function cacheReadShare(types: TokenTypeTotals): number | undefined {
  return percent(types.inputCacheRead, types.input);
}

/**
 * Join the gateway's per-agent totals against the fleet's agents.
 *
 * The runtime names the agent on every model call — the `AgentTemplate`'s name
 * and namespace travel as request headers — and the gateway writes them into
 * the `agent` and `agent_namespace` labels when the call arrives through the
 * Substrate egress; any other caller is labelled with the ServiceAccount of
 * the pod that made the call. Either way the pair is a namespace and a
 * technical name, so that is what the match is on — not kagent's encoded
 * agent id, which is what the session-derived table joins on.
 *
 * Every pair becomes a row, because dropping one would make the table
 * disagree with the tiles above it, and each row says what it is: an agent
 * the portal knows, linked; a pair that matches no agent, which is one that
 * was removed since (or runs outside this portal's view), shown by its
 * technical name and marked as removed, unlinked, its spend still in the
 * totals; or the gateway's own `unknown`, a call it could attribute to no
 * caller, which reads as unattributed. A pair with no namespace keeps the
 * bare agent name.
 */
export function reduceByAgent(options: {
  cost: MimirMetricSample[] | undefined;
  tokens: MimirMetricSample[] | undefined;
  calls: MimirMetricSample[] | undefined;
  agents: AgentRow[];
  installation: string | undefined;
  hrefFor: (row: AgentRow) => string | undefined;
  unknownLabel: string;
}): LlmAgentRow[] {
  const { cost, tokens, calls, agents, installation, hrefFor, unknownLabel } =
    options;

  const costByAgent = sumBy(cost, agentKey);
  const tokensByAgent = sumTokensBy(tokens, agentKey);
  const callsByAgent = sumBy(calls, agentKey);
  const totalCost = optionalSum(costByAgent);

  const index = new Map<string, AgentRow>();
  for (const agent of agents) {
    if (installation !== undefined && agent.installation !== installation) {
      continue;
    }
    index.set(`${agent.namespace}|${agent.technicalName}`, agent);
  }

  const keys = new Set([
    ...costByAgent.keys(),
    ...tokensByAgent.keys(),
    ...callsByAgent.keys(),
  ]);

  const rows: LlmAgentRow[] = [];
  for (const key of keys) {
    const [namespace = '', agent = ''] = key.split('|');
    const matched = index.get(key);
    const costUsd = optionalTotal(costByAgent, key);

    rows.push({
      id: key,
      namespace,
      agent,
      ...identifyAgent(matched, namespace, agent, unknownLabel),
      href: matched ? hrefFor(matched) : undefined,
      tokens: tokensByAgent.get(key) ?? 0,
      calls: callsByAgent.get(key) ?? 0,
      costUsd,
      sharePct: percent(costUsd, totalCost),
    });
  }

  return rows.sort(
    (a, b) =>
      (b.costUsd ?? 0) - (a.costUsd ?? 0) ||
      b.tokens - a.tokens ||
      a.label.localeCompare(b.label),
  );
}

/** What an `agent_namespace`/`agent` pair is, and the name to show for it. */
function identifyAgent(
  matched: AgentRow | undefined,
  namespace: string,
  agent: string,
  unknownLabel: string,
): Pick<LlmAgentRow, 'kind' | 'label'> {
  if (matched) {
    return { kind: 'agent', label: matched.name };
  }
  if (agent === UNKNOWN_AGENT_LABEL || agent === '') {
    return { kind: 'unattributed', label: unknownLabel };
  }
  return {
    kind: 'removed',
    label: namespace ? `${namespace}/${agent}` : agent,
  };
}

/**
 * The namespace a sample's traffic is charged to, or `''` for traffic the
 * gateway placed in no namespace (`agent_namespace` missing, or its own
 * `unknown`).
 *
 * The namespace alone, as the organization scope's queries narrow by it, so
 * a row's figures are exactly its narrowed view's. A call the gateway could
 * match to no agent still counts for its namespace here, where the by-agent
 * table marks it unattributed: the namespace is the cost centre whether or
 * not the agent is known.
 */
function organizationKey(labels: Record<string, string>): string {
  const namespace = labels.agent_namespace ?? '';
  return namespace === UNKNOWN_AGENT_LABEL ? '' : namespace;
}

/**
 * Roll the same three vectors up by the namespace the agents run in: the
 * organization's tenant, which is the cost centre (giantswarm/giantswarm#36698,
 * D8). An organization's public namespace (`publicNamespaces`, as
 * `list_organizations` names it) is charged to its organization namespace, so
 * its row is the organization's two lines, as its narrowed view's scope
 * covers both; a public namespace no listing names stays a row of its own.
 * Each namespace reads as `tenantOf` names it under "Organization": an
 * organization namespace as the organization, by the labels agent-manager
 * answered for it (`organizations`), a Giant Swarm organization's
 * `org-<name>` namespace as that organization, the installation's platform
 * namespace (`platformNamespace`, as its `get_info` names it) as the
 * platform (no organization), any other namespace by its name; traffic in
 * no namespace reads as `unknownLabel`. No
 * join is needed: the namespace is the identity.
 */
export function reduceByOrganization(options: {
  cost: MimirMetricSample[] | undefined;
  tokens: MimirMetricSample[] | undefined;
  calls: MimirMetricSample[] | undefined;
  unknownLabel: string;
  /** Which namespace is which organization, as agent-manager answered. */
  organizations?: OrganizationDirectory;
  /**
   * The platform's namespace on the installation (`get_info`'s
   * `namespaces.default`); none reads as the platform while it is unknown.
   */
  platformNamespace?: string;
  /** Each organization namespace's public namespace, as agent-manager named it. */
  publicNamespaces?: PublicNamespaces;
}): LlmOrganizationRow[] {
  const {
    cost,
    tokens,
    calls,
    unknownLabel,
    organizations: directory = EMPTY_ORGANIZATION_DIRECTORY,
    platformNamespace,
    publicNamespaces = NO_PUBLIC_NAMESPACES,
  } = options;

  // A public namespace's traffic is its organization's.
  const charged = chargedNamespaces(publicNamespaces);
  const chargedKey = (labels: Record<string, string>) => {
    const namespace = organizationKey(labels);
    return charged.get(namespace) ?? namespace;
  };
  // The organization namespaces whose rows take a public namespace's traffic.
  const withPublicLine = new Set<string>();
  for (const sample of [...(cost ?? []), ...(tokens ?? []), ...(calls ?? [])]) {
    const organization = charged.get(organizationKey(sample.metric ?? {}));
    if (organization !== undefined) {
      withPublicLine.add(organization);
    }
  }
  const costByNamespace = sumBy(cost, chargedKey);
  const tokensByNamespace = sumTokensBy(tokens, chargedKey);
  const callsByNamespace = sumBy(calls, chargedKey);
  const totalCost = optionalSum(costByNamespace);

  const keys = new Set([
    ...costByNamespace.keys(),
    ...tokensByNamespace.keys(),
    ...callsByNamespace.keys(),
  ]);

  const sharingAName = namespacesSharingAName(
    [...keys].filter(namespace => namespace !== ''),
    directory,
    platformNamespace,
  );
  const rows: LlmOrganizationRow[] = [];
  for (const namespace of keys) {
    const costUsd = optionalTotal(costByNamespace, namespace);
    const identity = identifyOrganization(
      namespace,
      unknownLabel,
      directory,
      platformNamespace,
      sharingAName.has(namespace),
    );
    const publicNamespace = withPublicLine.has(namespace)
      ? publicNamespaces.get(namespace)
      : undefined;
    rows.push({
      id: namespace || 'unattributed',
      namespace,
      ...identity,
      ...(publicNamespace && {
        publicNamespace,
        // Under the name, first, as a cut line keeps its start: that the
        // row is both lines, as the narrowed view's card names them.
        description: `Private and public · ${identity.description ?? namespace}`,
      }),
      tokens: tokensByNamespace.get(namespace) ?? 0,
      calls: callsByNamespace.get(namespace) ?? 0,
      costUsd,
      sharePct: percent(costUsd, totalCost),
    });
  }

  return rows.sort(
    (a, b) =>
      (b.costUsd ?? 0) - (a.costUsd ?? 0) ||
      b.tokens - a.tokens ||
      a.label.localeCompare(b.label),
  );
}

/**
 * What a namespace is under the label "Organization", and the name to show.
 * `sharesItsName`: another row reads the same ({@link namespacesSharingAName}).
 */
function identifyOrganization(
  namespace: string,
  unknownLabel: string,
  directory: OrganizationDirectory,
  platform: string | undefined,
  sharesItsName: boolean,
): Pick<LlmOrganizationRow, 'kind' | 'label' | 'description'> {
  if (namespace === '') {
    return { kind: 'unattributed', label: unknownLabel };
  }
  const kind = tenantKindOf(namespace, directory, platform);
  return {
    kind,
    label: tenantOf(namespace, directory, platform),
    // The organization's name is not its namespace, so the namespace goes
    // under it, as it does under a name another row reads too; for the
    // platform and any other namespace the label says it.
    description:
      kind === 'organization' || sharesItsName ? namespace : undefined,
  };
}

/** The `user` label, or `''` for the gateway's own `unknown` and for none. */
function personKey(labels: Record<string, string>): string {
  const user = labels.user ?? '';
  return user === UNKNOWN_AGENT_LABEL ? '' : user;
}

/**
 * Roll the cost and token vectors up by the person behind the calls. The
 * label is the person only where the runtime knew one: the Claude harness
 * sends none, and an installation may switch the label off, so those calls
 * pool under `unknownLabel` rather than vanish from the total.
 */
export function reduceByPerson(options: {
  cost: MimirMetricSample[] | undefined;
  tokens: MimirMetricSample[] | undefined;
  unknownLabel: string;
}): LlmPersonRow[] {
  const { cost, tokens, unknownLabel } = options;
  const costByPerson = sumBy(cost, personKey);
  const tokensByPerson = sumTokensBy(tokens, personKey);
  const totalCost = optionalSum(costByPerson);

  const keys = new Set([...costByPerson.keys(), ...tokensByPerson.keys()]);
  const rows: LlmPersonRow[] = [];
  for (const user of keys) {
    const costUsd = optionalTotal(costByPerson, user);
    rows.push({
      id: user || 'no-person',
      user,
      kind: user ? 'person' : 'unknown',
      label: user || unknownLabel,
      tokens: tokensByPerson.get(user) ?? 0,
      costUsd,
      sharePct: percent(costUsd, totalCost),
    });
  }

  return rows.sort(
    (a, b) =>
      (b.costUsd ?? 0) - (a.costUsd ?? 0) ||
      b.tokens - a.tokens ||
      a.label.localeCompare(b.label),
  );
}

/**
 * An organization's two lines (`lines`) from the vectors of its narrowed
 * view, which cover both its namespaces: each line its namespace's calls,
 * tokens and spend, its share of the organization's spend, and, where the
 * by-person vectors were read (grouped by `agent_namespace` too), its spend by
 * person. Both lines always, the private one first: a line with no calls
 * reads as none rather than vanishing.
 */
export function reduceUsageLines(options: {
  cost: MimirMetricSample[] | undefined;
  tokens: MimirMetricSample[] | undefined;
  calls: MimirMetricSample[] | undefined;
  lines: UsageLineNamespaces;
  costByPerson?: MimirMetricSample[];
  tokensByPerson?: MimirMetricSample[];
  unknownPersonLabel: string;
}): LlmUsageLine[] {
  const { cost, tokens, calls, lines } = options;
  const costByNamespace = sumBy(cost, organizationKey);
  const tokensByNamespace = sumTokensBy(tokens, organizationKey);
  const callsByNamespace = sumBy(calls, organizationKey);
  const totalCost = optionalSum(
    new Map(
      [...costByNamespace].filter(
        ([namespace]) =>
          namespace === lines.private || namespace === lines.public,
      ),
    ),
  );
  const byPerson = options.costByPerson || options.tokensByPerson;
  const inNamespace =
    (namespace: string) => (samples: MimirMetricSample[] | undefined) =>
      samples?.filter(sample => sample.metric?.agent_namespace === namespace);

  return (['private', 'public'] as const).map(kind => {
    const namespace = lines[kind];
    const only = inNamespace(namespace);
    const costUsd = optionalTotal(costByNamespace, namespace);
    return {
      id: kind,
      kind,
      namespace,
      tokens: tokensByNamespace.get(namespace) ?? 0,
      calls: callsByNamespace.get(namespace) ?? 0,
      costUsd,
      sharePct: percent(costUsd, totalCost),
      ...(byPerson && {
        byPerson: reduceByPerson({
          cost: only(options.costByPerson),
          tokens: only(options.tokensByPerson),
          unknownLabel: options.unknownPersonLabel,
        }),
      }),
    };
  });
}

/**
 * Roll the same three vectors up by the model the provider answered with.
 *
 * Unlike the session-derived breakdown this replaces, the model here is the one
 * each call actually ran on — read off `gen_ai_response_model` at the gateway,
 * not off the agent's current `ModelConfig`. So it stays correct when an
 * agent's model changes mid-window.
 */
export function reduceByModel(options: {
  cost: MimirMetricSample[] | undefined;
  tokens: MimirMetricSample[] | undefined;
  calls: MimirMetricSample[] | undefined;
  unknownLabel: string;
}): LlmModelRow[] {
  const { cost, tokens, calls, unknownLabel } = options;

  const costByModel = sumBy(cost, modelKey);
  const tokensByModel = sumTokensBy(tokens, modelKey);
  const callsByModel = sumBy(calls, modelKey);
  const totalCost = optionalSum(costByModel);

  const keys = new Set([
    ...costByModel.keys(),
    ...tokensByModel.keys(),
    ...callsByModel.keys(),
  ]);

  const rows: LlmModelRow[] = [];
  for (const key of keys) {
    const costUsd = optionalTotal(costByModel, key);
    const modelTokens = tokensByModel.get(key) ?? 0;
    const modelCalls = callsByModel.get(key) ?? 0;

    rows.push({
      id: key || 'unknown-model',
      model: key || unknownLabel,
      tokens: modelTokens,
      calls: modelCalls,
      costUsd,
      usdPerMillion: perMillion(costUsd, modelTokens),
      avgTokensPerCall: ratePerCall(modelTokens, modelCalls),
      sharePct: percent(costUsd, totalCost),
    });
  }

  return rows.sort(
    (a, b) =>
      (b.costUsd ?? 0) - (a.costUsd ?? 0) ||
      b.tokens - a.tokens ||
      a.model.localeCompare(b.model),
  );
}

/** `agent_namespace|agent|gen_ai_response_model`. */
function agentModelKey(labels: Record<string, string>): string {
  return `${agentKey(labels)}|${modelKey(labels)}`;
}

/**
 * Roll the three vectors up by agent **and** model, unjoined: the raw labels,
 * for a page about one agent (its models) or one model (its agents) to filter.
 * Sorted by spend, then tokens.
 */
export function reduceByAgentModel(options: {
  cost: MimirMetricSample[] | undefined;
  tokens: MimirMetricSample[] | undefined;
  calls: MimirMetricSample[] | undefined;
}): LlmAgentModelRow[] {
  const costByPair = sumBy(options.cost, agentModelKey);
  const tokensByPair = sumTokensBy(options.tokens, agentModelKey);
  const callsByPair = sumBy(options.calls, agentModelKey);

  const keys = new Set([
    ...costByPair.keys(),
    ...tokensByPair.keys(),
    ...callsByPair.keys(),
  ]);

  const rows: LlmAgentModelRow[] = [];
  for (const key of keys) {
    const [namespace = '', agent = '', model = ''] = key.split('|');
    rows.push({
      id: key,
      namespace,
      agent,
      model,
      tokens: tokensByPair.get(key) ?? 0,
      calls: callsByPair.get(key) ?? 0,
      costUsd: optionalTotal(costByPair, key),
    });
  }

  return rows.sort(
    (a, b) =>
      (b.costUsd ?? 0) - (a.costUsd ?? 0) ||
      b.tokens - a.tokens ||
      a.id.localeCompare(b.id),
  );
}

export function reduceUnpricedModels(
  samples: MimirMetricSample[] | undefined,
): UnpricedModelRow[] {
  const rows: UnpricedModelRow[] = [];
  for (const sample of samples ?? []) {
    const lookups = instantValue(sample);
    if (lookups === undefined || lookups <= 0) {
      continue;
    }
    const labels = sample.metric ?? {};
    const requestModel = labels.gen_ai_request_model ?? '—';
    const responseModel = labels.gen_ai_response_model ?? '—';
    const status = labels.status ?? '—';
    rows.push({
      id: `${requestModel}|${responseModel}|${status}`,
      requestModel,
      responseModel,
      status,
      lookups,
    });
  }
  return rows.sort((a, b) => b.lookups - a.lookups);
}

/**
 * Requests and errors on the LLM listener, plus the latency quantiles and the
 * output speed.
 *
 * `histogram_quantile` answers `NaN` for a histogram with no observations, so
 * both quantiles come back `undefined` on a quiet installation rather than as
 * a confident zero. The speed ratio answers nothing at all there — no series —
 * which `instantValue` reports the same way.
 */
export function reduceReliability(options: {
  requestsByStatus: MimirMetricSample[] | undefined;
  p50: MimirMetricSample[] | undefined;
  p95: MimirMetricSample[] | undefined;
  outputTokensPerSecond: MimirMetricSample[] | undefined;
}): LlmReliability {
  const { requestsByStatus, p50, p95, outputTokensPerSecond } = options;

  const byStatus = sumBy(requestsByStatus, labels => labels.status ?? '');
  const totalRequests = sumValues(byStatus);

  let errorRequests = 0;
  let rateLimited = 0;
  for (const [status, count] of byStatus) {
    // 2xx *and* 3xx are not errors, and a series with no `status` label at all
    // is not one either — it is unknown. Testing only `/^2\d\d$/` counted both
    // as failures, and a single unlabelled series was enough to read the
    // Gateway health card as a 100% error rate, in the error tone, on an
    // installation where nothing was failing. An unknown status still counts
    // toward the total, because it was a request; it just cannot be called a
    // failed one.
    if (status !== '' && !/^[23]\d\d$/.test(status)) {
      errorRequests += count;
    }
    if (status === '429') {
      rateLimited += count;
    }
  }

  return {
    totalRequests,
    errorRequests,
    errorRatePct: percent(errorRequests, totalRequests),
    rateLimited,
    p50Seconds: p50?.length ? instantValue(p50[0]) : undefined,
    p95Seconds: p95?.length ? instantValue(p95[0]) : undefined,
    outputTokensPerSecond: outputTokensPerSecond?.length
      ? instantValue(outputTokensPerSecond[0])
      : undefined,
  };
}

const DAY_MS = 86400 * 1000;

/**
 * Turn a matrix into one row per day, with one key per series.
 *
 * **A point is labelled by the day it covers, not the day it closes.** Each
 * evaluation lands on a UTC midnight and `increase(...[1d])` there totals the
 * preceding 24 hours, so the value at midnight of the 5th is the 4th's. Off by
 * one here would silently shift every bar in the chart by a day, which is
 * invisible in the chart and wrong in every reading of it.
 */
export function reduceDaily(
  samples: MimirMatrixSample[] | undefined,
  options: {
    label: (labels: Record<string, string>) => string;
    /**
     * The exact days to render, oldest first — normally
     * `dailyWindowDayKeys()`, so the axis is the window the page claims rather
     * than however much history the metric happens to have.
     *
     * Omitted, the range is derived from the data instead, which is only
     * useful for a caller that has no window of its own.
     */
    days?: string[];
  },
): LlmDailySeries {
  const byDay = new Map<string, Record<string, number>>();
  const seriesTotals = new Map<string, number>();

  for (const sample of samples ?? []) {
    const key = options.label(sample.metric ?? {});
    for (const [at, raw] of sample.values ?? []) {
      const value = sampleValue(raw);
      if (value === undefined || !Number.isFinite(at)) {
        continue;
      }
      const day = new Date(at * 1000 - DAY_MS).toISOString().slice(0, 10);
      const row = byDay.get(day) ?? {};
      row[key] = (row[key] ?? 0) + value;
      byDay.set(day, row);
      seriesTotals.set(key, (seriesTotals.get(key) ?? 0) + value);
    }
  }

  const series = [...seriesTotals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([key]) => key);

  const days = options.days ?? [...byDay.keys()].sort();
  const rows = options.days
    ? options.days.map(day => densify(day, byDay.get(day), series))
    : fillDays(days, byDay, series);

  return { rows, series };
}

/** One row with every series key present, zero where the day held none. */
function densify(
  day: string,
  values: Record<string, number> | undefined,
  series: string[],
): LlmDailyEntry {
  const row: LlmDailyEntry = { day };
  for (const key of series) {
    row[key] = values?.[key] ?? 0;
  }
  return row;
}

/**
 * Fill every calendar day between the first and last with zeros.
 *
 * Mimir answers densely for a range query, so this is the belt to that braces —
 * except for the case that does happen: a series that started mid-window has
 * points only from then on, and a chart handed a sparse frame silently
 * compresses the timeline, drawing N bars that do not mean N days. The
 * session-derived charts guard the same failure with `fillMissingDays`.
 */
function fillDays(
  days: string[],
  byDay: Map<string, Record<string, number>>,
  series: string[],
): LlmDailyEntry[] {
  if (days.length === 0) {
    return [];
  }

  const first = Date.parse(`${days[0]}T00:00:00Z`);
  const last = Date.parse(`${days[days.length - 1]}T00:00:00Z`);
  if (Number.isNaN(first) || Number.isNaN(last)) {
    return [];
  }

  const rows: LlmDailyEntry[] = [];
  for (let at = first; at <= last; at += DAY_MS) {
    const day = new Date(at).toISOString().slice(0, 10);
    rows.push(densify(day, byDay.get(day), series));
  }
  return rows;
}

/**
 * The first window day any daily series holds a sample for, as `YYYY-MM-DD` —
 * where the gateway's records start inside the window. `undefined` when
 * nothing in the window has a sample.
 *
 * Read off the daily range answers the charts already have, so knowing it
 * costs no query. A point counts whatever its value: a zero is a day the
 * series existed and nothing happened, which is data; no point at all is a
 * day the gateway recorded nothing. Labelled by the day it covers, as in
 * {@link reduceDaily}.
 *
 * The range stops at yesterday, so when it holds no point but the window's
 * totals hold a sample, the records start today. Those totals rather than
 * today's own queries: the page waits for them, so the answer is there from
 * the first render instead of popping in, or never if a partial query fails.
 */
export function firstSampledDay(
  daily: (MimirMatrixSample[] | null | undefined)[],
  fallback: {
    /** Today's key, or none for a window that has ended, which has no today. */
    today: string | undefined;
    windowTotals: (MimirMetricSample[] | undefined)[];
  },
): string | undefined {
  let first: number | undefined;
  for (const samples of daily) {
    for (const sample of samples ?? []) {
      for (const [at, raw] of sample.values ?? []) {
        if (
          sampleValue(raw) !== undefined &&
          Number.isFinite(at) &&
          (first === undefined || at < first)
        ) {
          first = at;
        }
      }
    }
  }
  if (first !== undefined) {
    return new Date(first * 1000 - DAY_MS).toISOString().slice(0, 10);
  }
  const hasTotals = fallback.windowTotals.some(samples =>
    (samples ?? []).some(sample => instantValue(sample) !== undefined),
  );
  return hasTotals && fallback.today ? fallback.today : undefined;
}

/** Assemble everything the two Mimir views read. */
export function buildLlmUsage(options: {
  cost: MimirMetricSample[] | undefined;
  tokens: MimirMetricSample[] | undefined;
  calls: MimirMetricSample[] | undefined;
  requestsByStatus: MimirMetricSample[] | undefined;
  p50: MimirMetricSample[] | undefined;
  p95: MimirMetricSample[] | undefined;
  outputTokensPerSecond: MimirMetricSample[] | undefined;
  unpricedLookups: MimirMetricSample[] | undefined;
  costPerDay: MimirMatrixSample[] | undefined;
  tokensPerDay: MimirMatrixSample[] | undefined;
  agents: AgentRow[];
  installation: string | undefined;
  hrefFor: (row: AgentRow) => string | undefined;
  unknownAgentLabel: string;
  unknownModelLabel: string;
  /**
   * The cost and token vectors by `user`, from `byPersonQueriesFor`, when
   * the view asked for the by-person rows; absent otherwise.
   */
  costByPerson?: MimirMetricSample[];
  tokensByPerson?: MimirMetricSample[];
  /** The caller's word for calls the gateway named nobody for. */
  unknownPersonLabel?: string;
  /** The window the vectors cover, for the copy that names it. */
  window?: UsageWindow;
  /** The days both charts render, from `dailyWindowDayKeys()`. Last is today. */
  days: string[];
  /**
   * Today's key, whose row the partial vectors below fill; none for a window
   * that has ended (a past month), which has no partial row.
   */
  today?: string;
  costToday: MimirMetricSample[] | undefined;
  tokensToday: MimirMetricSample[] | undefined;
  /**
   * Model calls per day, from `callsPerDay`, when the view asked for them:
   * `null` when that query failed, absent when it was not asked for.
   */
  callsPerDay?: MimirMatrixSample[] | null;
  /** Today's partial call count, for the last row of {@link callsPerDay}. */
  callsToday?: MimirMetricSample[];
  /** The window the vectors cover. Defaults to {@link WINDOW_DAYS}. */
  windowDays?: number;
  /**
   * The spend over the window before, from `previousCost`. Absent when the
   * comparison was not asked for, which leaves `previousCostUsd` out.
   */
  previousCost?: MimirMetricSample[];
  /**
   * Whether the gateway recorded anything just before this window, from
   * `dataBeforeWindow`; `undefined` when that is unknown. Only `false` lets
   * {@link LlmUsage.dataStart} be set: a window whose first days merely had
   * no calls is not one the data fails to reach.
   */
  dataBeforeWindow?: boolean;
  /**
   * The same before the previous window, from `dataBeforePreviousWindow`.
   * Only `true` keeps `previousCostUsd`: a window only partly recorded is no
   * baseline for a change, and an unchecked one is no better.
   */
  dataBeforePreviousWindow?: boolean;
  /** Which namespace is which organization, as agent-manager answered. */
  organizations?: OrganizationDirectory;
  /** The installation's platform namespace, as {@link reduceByOrganization} takes it. */
  platformNamespace?: string;
  /** Each organization namespace's public namespace, as {@link reduceByOrganization} takes it. */
  publicNamespaces?: PublicNamespaces;
  /**
   * The scope's two lines, when the view is narrowed to an organization with
   * a public namespace and its vectors cover both namespaces.
   */
  lines?: UsageLineNamespaces;
}): LlmUsage {
  const { cost, tokens, calls } = options;

  const costByType = toRecord(sumBy(cost, tokenTypeKey));
  const tokensByType = toRecord(sumBy(tokens, tokenTypeKey));
  const tokenTypes = reduceTokenTypes(tokensByType);

  const totalCost = optionalSum(sumBy(cost, () => 'all'));
  const totalTokens = sumValues(sumTokensBy(tokens, () => 'all'));
  const totalCalls = sumValues(sumBy(calls, () => 'all'));

  const byAgent = reduceByAgent({
    cost,
    tokens,
    calls,
    agents: options.agents,
    installation: options.installation,
    hrefFor: options.hrefFor,
    unknownLabel: options.unknownAgentLabel,
  });
  const byModel = reduceByModel({
    cost,
    tokens,
    calls,
    unknownLabel: options.unknownModelLabel,
  });
  const byOrganization = reduceByOrganization({
    cost,
    tokens,
    calls,
    unknownLabel: options.unknownAgentLabel,
    organizations: options.organizations,
    platformNamespace: options.platformNamespace,
    publicNamespaces: options.publicNamespaces,
  });
  const unknownPersonLabel = options.unknownPersonLabel ?? 'No person recorded';

  const modelLabel = (labels: Record<string, string>) =>
    labels.gen_ai_response_model || options.unknownModelLabel;
  const typeLabel = (labels: Record<string, string>) =>
    labels.gen_ai_token_type || 'unknown';

  const costPerDay = applyTodayPartial(
    reduceDaily(options.costPerDay, {
      label: modelLabel,
      days: options.days,
    }),
    { day: options.today, samples: options.costToday, label: modelLabel },
  );
  const tokensPerDay = withFreshInput(
    applyTodayPartial(
      reduceDaily(options.tokensPerDay, {
        label: typeLabel,
        days: options.days,
      }),
      {
        day: options.today,
        samples: options.tokensToday,
        label: typeLabel,
      },
    ),
  );
  const callsLabel = () => CALLS_SERIES;
  const callsPerDay =
    options.callsPerDay === null
      ? null
      : options.callsPerDay &&
        applyTodayPartial(
          reduceDaily(options.callsPerDay, {
            label: callsLabel,
            days: options.days,
          }),
          {
            day: options.today,
            samples: options.callsToday,
            label: callsLabel,
          },
        );

  return {
    windowDays: options.windowDays ?? WINDOW_DAYS,
    ...(options.window && { window: options.window }),
    ...(options.today !== undefined && { partialDay: options.today }),
    totals: {
      costUsd: totalCost,
      tokens: totalTokens,
      calls: totalCalls,
      // Counted from the rows rather than with a PromQL `count(count by …)`:
      // the rows are already here, and one fewer query is one fewer thing that
      // can disagree with the table underneath the tile.
      agents: byAgent.length,
      models: byModel.length,
      usdPerMillion: perMillion(totalCost, totalTokens),
      avgTokensPerCall: ratePerCall(totalTokens, totalCalls),
      cacheReadSharePct: cacheReadShare(tokenTypes),
      ...(options.previousCost && {
        previousCostUsd:
          options.dataBeforePreviousWindow === true
            ? optionalSum(sumBy(options.previousCost, () => 'all'))
            : undefined,
      }),
    },
    tokenTypes,
    byAgent,
    byModel,
    byOrganization,
    ...((options.costByPerson || options.tokensByPerson) && {
      byPerson: reduceByPerson({
        cost: options.costByPerson,
        tokens: options.tokensByPerson,
        unknownLabel: unknownPersonLabel,
      }),
    }),
    ...(options.lines && {
      lines: reduceUsageLines({
        cost,
        tokens,
        calls,
        lines: options.lines,
        costByPerson: options.costByPerson,
        tokensByPerson: options.tokensByPerson,
        unknownPersonLabel,
      }),
    }),
    byAgentModel: reduceByAgentModel({ cost, tokens, calls }),
    costPerDay,
    tokensPerDay,
    ...(callsPerDay !== undefined && { callsPerDay }),
    reliability: reduceReliability({
      requestsByStatus: options.requestsByStatus,
      p50: options.p50,
      p95: options.p95,
      outputTokensPerSecond: options.outputTokensPerSecond,
    }),
    unpricedModels: reduceUnpricedModels(options.unpricedLookups),
    rates: deriveTokenRates(costByType, tokensByType),
    dataStart:
      options.dataBeforeWindow === false
        ? usageDataStart(
            options.days,
            firstSampledDay(
              [options.costPerDay, options.tokensPerDay, options.callsPerDay],
              { today: options.today, windowTotals: [cost, tokens, calls] },
            ),
          )
        : undefined,
  };
}

/** Whether the window holds anything worth rendering. */
export function hasAnyLlmUsage(usage: LlmUsage | undefined): boolean {
  if (!usage) {
    return false;
  }
  return usage.totals.tokens > 0 || usage.totals.calls > 0;
}

/**
 * Overlay today's partial totals onto the last row of a daily series.
 *
 * The range query stops at yesterday on purpose — see `dailyRangeWindow` — so
 * today arrives from a separate instant query scoped to elapsed-time-since-
 * midnight. That makes today's bar **real spend so far**, not a day-long
 * extrapolation of a few hours, which is the whole reason the two are queried
 * apart.
 *
 * A model that first appeared today brings a new series key with it, so every
 * earlier row is re-filled with a zero for it and the series are re-ranked —
 * otherwise the stack would carry a key most rows do not have, and recharts
 * renders a missing key as a gap rather than as nothing.
 */
export function applyTodayPartial(
  daily: LlmDailySeries,
  options: {
    /** Today's key; none for a window that has ended, which has no partial row. */
    day: string | undefined;
    samples: MimirMetricSample[] | undefined;
    label: (labels: Record<string, string>) => string;
  },
): LlmDailySeries {
  // A window that has ended carries none of today, whatever the today
  // vectors hold: their queries are off for it, but react-query may still
  // have the days window's answer for them.
  if (options.day === undefined) {
    return daily;
  }
  const today = sumBy(options.samples, labels => options.label(labels));
  if (today.size === 0) {
    return daily;
  }

  const totals = new Map<string, number>();
  for (const key of daily.series) {
    totals.set(
      key,
      daily.rows.reduce((acc, row) => acc + seriesValue(row, key), 0),
    );
  }
  for (const [key, value] of today) {
    totals.set(key, (totals.get(key) ?? 0) + value);
  }

  const series = [...totals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([key]) => key);

  const rows = daily.rows.map(row => {
    const values = Object.fromEntries(
      series.map(key => [
        key,
        row.day === options.day ? (today.get(key) ?? 0) : seriesValue(row, key),
      ]),
    );
    return densify(row.day, values, series);
  });

  return { rows, series };
}

/** The derived series {@link withFreshInput} puts in place of `input`. */
export const FRESH_INPUT_SERIES = 'fresh_input';

/**
 * Replace the `input` series of a daily series by token type with
 * {@link FRESH_INPUT_SERIES}: input that was neither read from nor written to
 * cache. `input` holds both cache types, so only fresh input stacks with
 * the cache types and output to every token, once.
 */
export function withFreshInput(daily: LlmDailySeries): LlmDailySeries {
  if (!daily.series.includes('input')) {
    return daily;
  }

  const rows = daily.rows.map(row => {
    const cacheRead = seriesValue(row, 'input_cache_read');
    const cacheWrite = seriesValue(row, 'input_cache_write');
    // `increase()` extrapolates each series on its own, so the cache types can
    // come out a little above `input`: that is no fresh input, not less.
    const fresh = Math.max(
      seriesValue(row, 'input') - cacheRead - cacheWrite,
      0,
    );
    const next: LlmDailyEntry = { ...row, [FRESH_INPUT_SERIES]: fresh };
    delete next.input;
    return next;
  });

  const series = daily.series
    .map(key => (key === 'input' ? FRESH_INPUT_SERIES : key))
    .map(key => ({
      key,
      total: rows.reduce((acc, row) => acc + seriesValue(row, key), 0),
    }))
    .sort((a, b) => b.total - a.total || a.key.localeCompare(b.key))
    .map(({ key }) => key);

  return { rows, series };
}

/**
 * Cap a daily series at `limit` keys, pooling the rest under `otherLabel`.
 *
 * The categorical palette is eight hues in a validated order and stops there:
 * a ninth colour would have to be generated, would land at an unverified
 * distance from an existing slot, and no check covers it. So the ninth model
 * becomes part of "Other" instead — which also keeps a stack of thirty thin
 * bands from claiming to be readable.
 *
 * `rows` already carries every key, so pooling is a sum per row rather than a
 * re-query, and the chart's total per day is unchanged.
 */
export function foldSeries(
  daily: LlmDailySeries,
  limit: number,
  otherLabel: string,
): LlmDailySeries {
  if (daily.series.length <= limit) {
    return daily;
  }

  const kept = daily.series.slice(0, limit);
  const pooled = daily.series.slice(limit);

  return {
    series: [...kept, otherLabel],
    rows: daily.rows.map(row => {
      const folded: LlmDailyEntry = { day: row.day };
      for (const key of kept) {
        folded[key] = seriesValue(row, key);
      }
      folded[otherLabel] = pooled.reduce(
        (acc, key) => acc + seriesValue(row, key),
        0,
      );
      return folded;
    }),
  };
}
