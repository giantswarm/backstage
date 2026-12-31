import type {
  ApprovalLookup,
  ApprovalDecisionResult,
  ConnectorName,
  MusterElicitationAction,
} from '@giantswarm/backstage-plugin-gs-common';

/**
 * Types mirroring the muster workflow data model
 * (giantswarm/muster internal/api), as returned by the muster-backend
 * REST proxy.
 */

export interface WorkflowListItem {
  name: string;
  description?: string;
  available?: boolean;
}

export interface WorkflowListResponse {
  workflows: WorkflowListItem[] | null;
}

/**
 * The status of a workflow execution. `queued`, `waiting` and `cancelled` are
 * muster 6's. Steps additionally use `skipped`, and in a dry run `held`: a
 * write muster recorded instead of making it.
 */
export type WorkflowExecutionStatus =
  | 'queued'
  | 'inprogress'
  | 'waiting'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'skipped'
  | 'held';

export interface WorkflowExecutionStep {
  step_id: string;
  /** Absent for a step that calls no tool, such as muster 6's `wait`. */
  tool?: string;
  status: WorkflowExecutionStatus;
  /** Which try of the step this is, from 1; a retried run has several. */
  attempt?: number;
  /** Absent for a step that did not run. */
  started_at?: string;
  completed_at?: string;
  duration_ms: number;
  input?: Record<string, unknown>;
  result?: unknown;
  error?: string;
  stored_as?: string;
}

/** What only a muster 6 run says of itself. */
interface WorkflowRunFields {
  /** Every write of the run was held, not made. */
  dry_run?: boolean;
  /** What the run is about, such as an issue's URL. */
  subject?: string;
  /** The run whose step started this one. */
  parent_run_id?: string;
}

export interface WorkflowExecution extends WorkflowRunFields {
  execution_id: string;
  workflow_name: string;
  status: WorkflowExecutionStatus;
  /** What a waiting or queued run waits for, in muster's words. */
  waiting?: { for: string };
  /** When it started; when it was created, while it is queued. */
  started_at: string;
  completed_at?: string;
  duration_ms: number;
  input?: Record<string, unknown>;
  result?: unknown;
  error?: string;
  steps?: WorkflowExecutionStep[];
}

export interface WorkflowExecutionSummary extends WorkflowRunFields {
  execution_id: string;
  workflow_name: string;
  status: WorkflowExecutionStatus;
  /** When it started; when it was created, while it is queued. */
  started_at: string;
  completed_at?: string;
  duration_ms: number;
  /** Absent on muster 6. */
  step_count?: number;
  error?: string;
}

export interface WorkflowExecutionListResponse {
  executions: WorkflowExecutionSummary[] | null;
  /**
   * How many executions match. Null when there are more than this page and
   * muster does not say how many (muster 6).
   */
  total: number | null;
  limit: number;
  offset: number;
  has_more: boolean;
}

export interface ListExecutionsOptions {
  workflowName?: string;
  status?: 'inprogress' | 'completed' | 'failed';
  limit?: number;
  offset?: number;
  /** Target muster installation; required when several are configured. */
  installation?: string;
}

export interface WorkflowStatsPerDay {
  date: string;
  completed: number;
  failed: number;
}

/**
 * Derived run statistics for a workflow, computed by the muster-backend over a
 * bounded sample of executions (`/workflows/:name/stats`). `runs` is muster's
 * authoritative total, null when there are more than the sample and muster
 * does not say how many (muster 6); everything else is over the sampled page
 * only.
 */
export interface WorkflowStats {
  workflow_name: string;
  runs: number | null;
  sampled: number;
  completed: number;
  failed: number;
  cancelled: number;
  /** Not ended yet: queued and waiting ones included. */
  inprogress: number;
  /** How many of the sampled runs, whatever their outcome, were dry runs. */
  dry_runs: number;
  success_rate: number | null;
  avg_duration_ms: number | null;
  max_duration_ms: number | null;
  per_day: WorkflowStatsPerDay[];
}

/** One time bucket of MCP usage, labeled by its start timestamp. */
export interface McpUsageBucket {
  start: string;
  ok: number;
  error: number;
  error_result: number;
}

/** Per-tool usage rollup over the selected range. */
export interface McpUsageToolRow {
  tool: string;
  calls: number;
  errors: number;
  /**
   * Set by `/usage` only where it is narrowed to this one tool; every tool's
   * comes from `/usage/tool-latency` ({@link McpToolLatency}).
   */
  p95_seconds: number | null;
}

/**
 * The p95 latency of every tool called in the window (`/usage/tool-latency`),
 * read apart from {@link McpUsage} because its query is the slowest.
 */
export interface McpToolLatency {
  available: boolean;
  reason?: string;
  range_hours: number;
  tools: Array<{ tool: string; p95_seconds: number | null }>;
}

/** Per-MCP-server usage rollup over the selected range. */
export interface McpUsageServerRow {
  server: string;
  calls: number;
  errors: number;
  /**
   * Only where the usage is read for several servers (a family's instances)
   * or one (its totals); null for the installation-wide read.
   */
  p95_seconds: number | null;
}

/**
 * MCP usage statistics (`/usage`), derived by the muster-backend from
 * muster's downstream dispatch metrics via the prometheus MCP server
 * federated behind the same installation. `available: false` (with a
 * `reason`) means the installation has no queryable prometheus server —
 * an expected state, not an error.
 */
export interface McpUsage {
  available: boolean;
  reason?: string;
  source?: { server: string; tool: string };
  range_hours: number;
  step_hours: number;
  buckets: McpUsageBucket[];
  /**
   * The start of the first bucket holding any sample: where muster's records
   * start inside the window. Absent when no bucket has one, or when muster
   * recorded calls in the week before the window.
   */
  data_start?: string;
  totals: {
    calls: number;
    errors: number;
    error_ratio: number | null;
    p95_seconds: number | null;
    distinct_tools: number;
  };
  /**
   * The busiest 15 tools, or every tool called in the window when the usage
   * is read for some `servers` only.
   */
  top_tools: McpUsageToolRow[];
  servers: McpUsageServerRow[];
}

/** One muster installation the backend can target, as reported by `/installations`. */
export interface MusterInstallationInfo {
  name: string;
  /** The aggregator's MCP endpoint URL (shown atop the Servers view). */
  endpoint?: string;
  /**
   * Where muster serves its own pages (approval page, sign-in start), when
   * configured because they are not on the endpoint's host.
   */
  publicUrl?: string;
  /**
   * Whether requests need the person's token: always for a derived
   * installation, for a configured one when it declares an `authProvider`.
   */
  requiresAuth: boolean;
  /**
   * Whether the muster endpoint is reachable *from this portal*, learned by
   * the backend from an unauthenticated probe (no token, no user data):
   * `true` when anything answered, `false` when DNS, the connection, TLS or
   * the 3 s budget failed, `'unknown'` while no probe has settled yet. Only
   * `false` is acted on: the session probe is not run and the gate says "not
   * reachable from this portal" instead of offering a connect that cannot
   * help. Absent from an older backend, which reads as `'unknown'`.
   */
  reachable?: boolean | 'unknown';
  /** The failure class, when `reachable` is `false`. Never names the host. */
  reason?: string;
}

export interface MusterInstallationsResponse {
  installations: MusterInstallationInfo[];
}

/**
 * Live runtime view of an aggregated MCP server, as returned by muster's
 * `core_mcpserver_list` (api.MCPServerInfo). Complements the CRD's `spec`/
 * `status` with the aggregator's current, session-scoped state -- the same
 * server can read `Auth Required` in the CRD while the live session reports
 * `authenticated`. Only the fields the manager surfaces are typed here.
 */
export interface McpServerRuntime {
  name: string;
  /**
   * What muster registers a server outside its own namespace under (a
   * tenant's), `<namespace>/<name>`, and names it by in `auth://status` and
   * the `core_auth_*` tools; absent for a server of muster's namespace
   * (muster#1508, v5.53.1).
   */
  key?: string;
  /** The `metadata.namespace`; absent in filesystem mode. */
  namespace?: string;
  /**
   * The `ui.giantswarm.io/display-name` annotation, when set (muster#1518,
   * v5.53.1).
   */
  displayName?: string;
  /**
   * `spec.toolPrefix`: the segment muster puts in this server's exposed tool
   * names, which is not its name. A server named `mcp-marge` with
   * prefix `marge` exposes `x_marge_<tool>`.
   */
  toolPrefix?: string;
  /** `spec.family`: set when the server shares its exposed names with siblings. */
  family?: { name: string; instanceArg?: string };
  type?: string;
  state?: string;
  statusMessage?: string;
  error?: string;
  consecutiveFailures?: number;
  lastAttempt?: string;
  nextRetryAfter?: string;
  connectedAt?: string;
  sessionStatus?: string;
  sessionAuth?: string;
  toolsCount?: number;
  /**
   * Resources and prompts this server contributes to the session, reported
   * alongside `toolsCount` since muster#1099. Absent on older aggregators,
   * and absent (rather than `0`) when the server exposes none.
   */
  resourcesCount?: number;
  promptsCount?: number;
  /**
   * The authenticated subject that registered this server through muster
   * (`ui.giantswarm.io/registered-by`, stamped server-side on create --
   * muster#1021). Empty for GitOps-managed servers.
   */
  registeredBy?: string;
  /**
   * The email claim of the identity that registered this server
   * (`ui.giantswarm.io/registered-by-email`, stamped since muster v1.8.0 --
   * muster#1050). Servers registered earlier only carry `registeredBy`.
   */
  registeredByEmail?: string;
  /**
   * `spec.approval`, the connector's tool approval settings; absent when the
   * connector has none (every tool `Allow`, not reviewed) and from a muster
   * that does not know them.
   */
  approval?: MCPServerApproval;
  /**
   * The MCPServer's `metadata.generation`, which
   * `core_mcpserver_set_approval` takes as `expectedGeneration` to refuse a
   * write over a change made since (muster with that precondition).
   */
  generation?: number;
}

/**
 * A connector's tool approval settings as stored (`spec.approval` of the
 * MCPServer): `rule` for every tool without its own entry, new ones
 * included, and `tools` from the server's own tool name (no prefix) to its
 * setting. Values are kept as strings: one muster does not know counts as
 * `Ask` (`storedSetting`).
 */
export interface MCPServerApproval {
  /** `Allow`, `Ask` or `Block` (tools added later are hidden). */
  rule?: string;
  /** `Allow`, `Ask` or `Block` per tool. */
  tools?: Record<string, string>;
}

/** Where a tool's effective approval comes from, as muster reports it. */
export type ToolApprovalSource =
  | 'tool'
  | 'connector'
  | 'unreviewed'
  | 'builtin'
  // The connector's settings could not be read; muster reports them as `ask`.
  | 'unavailable'
  | 'agent'
  | 'agent-exception'
  | 'governance';

/**
 * A tool's effective approval for the caller, as `filter_tools` and
 * `describe_tool` report it (muster's tool approval).
 */
export interface ToolApproval {
  setting: 'allow' | 'ask' | 'block';
  source: ToolApprovalSource;
  /** No own entry on a connector that has settings: it follows the rule. */
  new?: boolean;
  /**
   * Set on a tool whose setting is `ask` when approvals cannot work right now
   * (a prerequisite is missing, such as muster's shared storage or its browser
   * sign-in): the reason, in muster's words. Calls to the tool are refused
   * with it. Not `source: 'unavailable'`, which says the connector's settings
   * could not be read.
   */
  unavailable?: string;
  /**
   * Reported for an agent's tool list (`filter_tools` with `agentTools`, a
   * Session's bound list): the entry of the list that decided the agent's
   * setting (`default` for the list's default). Absent when no entry with a
   * setting selects the tool.
   */
  entry?: string;
  /** With {@link entry}: the connector's own setting, before the agent's. */
  admin?: { setting: 'allow' | 'ask' | 'block'; source: ToolApprovalSource };
}

/**
 * An agent's tool list as `filter_tools` and `describe_tool` take it for
 * reporting (`agentTools`, tool approval): the entries in the
 * agent chart's shape (a selector, or `{selector: Allow|Ask|Block}`), the
 * list's default and the agent's grants. It never changes what runs.
 */
export interface AgentToolsArgument {
  tools: Array<string | Record<string, string>>;
  default?: string;
  /**
   * The agent's grants: each names the server's own names of the tools it
   * covers (`tools`); muster lifts only those, and a grant without them
   * lifts nothing.
   */
  grants?: Array<{
    entry: string;
    server: string;
    uid?: string;
    tools?: string[];
  }>;
}

/** The MCPServer behind a server tool, as `filter_tools` reports it with `agentTools`. */
export interface ToolConnectorRef {
  /** muster's server key. */
  server: string;
  namespace?: string;
  name?: string;
  /** The MCPServer's `metadata.uid`; empty in muster's filesystem mode. */
  uid?: string;
  /** The tool's own name on that connector (what a grant's `tools` names). */
  tool?: string;
}

/**
 * The installation's governance mode: `trusted` (the default) or
 * `governed`. Only picks the connector wizard's pre-selected preset here.
 */
export type GovernanceMode = 'trusted' | 'governed';

export interface McpServerListResponse {
  mcpServers: McpServerRuntime[] | null;
  /**
   * The installation's governance mode, as `core_mcpserver_list` reports it
   * (muster with tool approval); absent from an older muster. Read through
   * `governanceModeOf`, which never takes an unknown value for `trusted`.
   */
  governance?: string;
}

/** A connector as muster-backend names it (`/servers/names`). */
export type { ConnectorName };

/**
 * The connectors of one installation the person may see, by name. `unavailable`
 * when muster could not list them: the sign-in prompts keep the servers' own
 * names then.
 */
export interface ConnectorNamesResponse {
  servers: ConnectorName[];
  unavailable?: boolean;
}

/**
 * What muster says of itself in its `initialize` result. `icon` is the logo
 * it announces (muster v5.59.0 and later), already checked by gs-common's
 * `connectorIconOf`; absent from an older muster. `unavailable` when muster
 * could not be asked: worth asking again soon.
 */
export interface MusterServerInfoResponse {
  icon?: string;
  /**
   * The installation's governance mode, once muster reports it. Absent is
   * unknown, never `trusted` (`governanceModeOf`).
   */
  governance?: GovernanceMode;
  unavailable?: boolean;
}

/**
 * One entry from the `filter_tools` discovery tier. In discovery mode only
 * `summary` (a one-line excerpt) is populated; `description`/`inputSchema`
 * arrive with `include_schema=true` or via `describe_tool`. `score` is set
 * only for query-ranked results.
 */
export interface ToolSummary {
  name: string;
  summary?: string;
  description?: string;
  score?: number;
  labels?: Record<string, string>;
  inputSchema?: JsonSchema;
  /**
   * The aggregated MCPServer this tool comes from (its CR / definition name;
   * the family name for a federated family). Omitted for muster's own core
   * tools and for workflows. Reported since muster's toolset release
   * (muster#1169); absent from older aggregators, where the caller falls back
   * to the `x_<server>_` name prefix.
   */
  server?: string;
  /** What kind of catalogue entry this is; absent from older aggregators. */
  kind?: ToolKind;
  /**
   * The downstream server's MCP tool annotations, forwarded verbatim, plus the
   * derived `readOnlyHint` on a workflow whose every step tool is read-only.
   * Omitted when the server declares none.
   */
  annotations?: ToolAnnotations;
  /** The tool's effective approval for the caller; absent from older musters. */
  approval?: ToolApproval;
  /**
   * Whether the caller may change the settings of the tool's connector (may
   * `update` MCPServers in its namespace); absent for core tools, workflows
   * and from older musters.
   */
  connectorAdmin?: boolean;
  /**
   * With `agentTools`: the connectors behind a server tool (its server, or
   * every member of a family tool).
   */
  connectors?: ToolConnectorRef[];
}

/** `tool` = an aggregated server's tool, `workflow` = `workflow_<name>`, `core` = `core_*`. */
export type ToolKind = 'tool' | 'workflow' | 'core';

/** MCP tool annotations (spec `ToolAnnotations`), as muster forwards them. */
export interface ToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

/**
 * One toolset preset muster knows: a built-in (`read-only`, `none`, `full`) or
 * one from its `toolsetPresets` configuration. Returned by `filter_tools`
 * when asked (`include_presets`) or when a `toolset` was given.
 */
export interface ToolsetPreset {
  name: string;
  description?: string;
  built_in?: boolean;
  /**
   * The preset's icon, a sanitised `data:` URI; absent from an older muster
   * and for a preset configured without one. Check it with `connectorIconOf`.
   */
  icon?: string;
}

export interface FilterToolsResponse {
  /** muster server keys still connecting for this session, independent of filters and pages. */
  connecting?: string[];
  total: number;
  filtered_count: number;
  truncated: boolean;
  tools: ToolSummary[] | null;
  /**
   * The toolset the response was resolved within, echoed back when the request
   * gave one. Its absence after sending a `toolset` is how the portal tells an
   * aggregator that does not evaluate toolsets yet (it ignores the argument and
   * answers the unscoped catalogue) from one that does.
   */
  toolset?: string[];
  /** Selectors of the requested toolset that match nothing for this caller. */
  toolset_unmatched?: string[];
  /** The presets muster knows, when `include_presets` or a `toolset` was given. */
  presets?: ToolsetPreset[];
  /** The installation's governance mode (tool approval): `trusted` or `governed`. */
  governance?: string;
  /**
   * With `agentTools`: the list as muster evaluated it. Its absence is a
   * muster that does not evaluate agent lists (contract §5, C-07).
   */
  agentTools?: { entries?: unknown[]; settings?: unknown[] };
}

export interface FilterToolsOptions {
  installation?: string;
  pattern?: string;
  query?: string;
  includeSchema?: boolean;
  limit?: number;
  offset?: number;
  /**
   * Resolve within this toolset (inline selectors: `preset:<name>`,
   * `server:<name>`, `workflow:<name>`, `tool:<name>`) instead of the whole
   * per-session catalogue. An unknown preset is a request error carrying
   * muster's message.
   */
  toolset?: string[];
  /** Ask muster to list the presets it knows in the response. */
  includePresets?: boolean;
  /**
   * Report approvals as this agent's tool list would see them (reporting
   * only). Its selectors narrow the listing like `toolset`; never both.
   */
  agentTools?: AgentToolsArgument;
}

/**
 * One entry from the `filter_resources` tier.
 *
 * `server` is always populated and is the only reliable attribution: a
 * resource URI carrying a scheme is exposed by the aggregator unprefixed, so
 * unlike a tool or prompt name the URI does not say which server produced it,
 * and two servers can expose the same one (muster#1096).
 */
export interface ResourceSummary {
  uri: string;
  name?: string;
  description?: string;
  mimeType?: string;
  server: string;
}

export interface FilterResourcesResponse {
  total: number;
  filtered_count: number;
  truncated: boolean;
  resources: ResourceSummary[] | null;
}

/**
 * One entry from the `filter_prompts` tier.
 *
 * `server` is reported explicitly rather than derived from the name: an
 * exposed prompt name carries the server's configured `toolPrefix`, not its
 * name, so the two differ for most servers (muster#1100).
 */
export interface PromptSummary {
  name: string;
  description?: string;
  server: string;
}

export interface FilterPromptsResponse {
  total: number;
  filtered_count: number;
  truncated: boolean;
  prompts: PromptSummary[] | null;
}

/**
 * Filters for `filter_resources` / `filter_prompts`.
 *
 * `server` is the meaningful scope for resources; `pattern` globs the URI (for
 * resources) or the prefixed name (for prompts).
 */
export interface FilterCapabilitiesOptions {
  installation?: string;
  server?: string;
  pattern?: string;
  limit?: number;
  offset?: number;
}

/**
 * Minimal JSON Schema shape a tool page drives its argument form from. muster
 * returns the MCP tool's `inputSchema` verbatim (mcp.ToolInputSchema), so only
 * the object-level fields the form reads are typed; anything else is preserved
 * as opaque `JsonSchema`.
 */
export interface JsonSchema {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  description?: string;
  default?: unknown;
  enum?: unknown[];
  items?: JsonSchema;
  [key: string]: unknown;
}

/** Full tool detail from `describe_tool` (FormatToolDetailJSON). */
export interface ToolDetail {
  name: string;
  description?: string;
  inputSchema?: JsonSchema;
  /** See {@link ToolSummary.server}; absent from older aggregators. */
  server?: string;
  kind?: ToolKind;
  annotations?: ToolAnnotations;
  /** See {@link ToolSummary.approval}. */
  approval?: ToolApproval;
  /** See {@link ToolSummary.connectorAdmin}. */
  connectorAdmin?: boolean;
}

/** A server the aggregator cannot use until the caller authenticates. */
export interface ServerRequiringAuth {
  name: string;
  status: string;
  auth_tool: string;
}

/** Response from the `list_tools` meta-tool (FormatToolsListWithAuthJSON). */
export interface ListToolsResponse {
  /** muster server keys still connecting for this session, independent of pages. */
  connecting?: string[];
  tools: ToolSummary[] | null;
  servers_requiring_auth?: ServerRequiringAuth[];
}

/** Arguments for executing an aggregated tool via the guarded `/call` route. */
export interface CallToolOptions {
  installation?: string;
}

/**
 * Per-session authentication state of one aggregated server, from muster's
 * `auth://status` resource (pkgoauth.ServerAuthStatus). Unlike the CRD's
 * `.status` this is scoped to the calling user's muster session.
 */
export interface ServerAuthStatus {
  name: string;
  status:
    | 'connected'
    | 'auth_required'
    | 'reauth_required'
    | 'sso_pending'
    | 'disconnected'
    | 'unreachable'
    | 'failed'
    | 'error';
  issuer?: string;
  scope?: string;
  /**
   * `core_auth_login` when the user can sign in themselves; absent for
   * SSO-managed servers, where only an administrator can fix the connection.
   */
  auth_tool?: string;
  /**
   * Why the server is not connected for this session, when muster knows. For
   * an SSO server whose attempt failed it is that attempt's own account: the
   * connect error and the forwarded token's issuer and audiences. Never a
   * token; shown verbatim.
   */
  error?: string;
  /**
   * How the person comes to use the server: a grant of their own (`grant`,
   * `core_auth_login`), their muster sign-in forwarded or exchanged (`sso`),
   * or no credential (`none`). Absent from older musters, which say `sso`
   * through the two flags below.
   */
  kind?: 'grant' | 'sso' | 'none';
  /**
   * Whom a `grant` server's grant belongs to: the person, so every session of
   * theirs reuses it (`subject`), or the one session that completed it
   * (`session`). Absent for other kinds and from older musters.
   */
  grant_scope?: 'session' | 'subject';
  token_forwarding_enabled?: boolean;
  token_exchange_enabled?: boolean;
  /**
   * muster tried to connect the SSO server with the person's sign-in and it
   * failed. muster records it per person, not per session, so it can stand
   * on a server that is connected in this session.
   */
  sso_attempt_failed?: boolean;
}

/**
 * The person's grant of one provider App muster keeps (`aggregator.providerApps`,
 * each App named after its provider instance), granted once per person with
 * `core_auth_login app=<name>` and attached by muster to every call of a server
 * that receives it.
 */
export interface ProviderAppAuthStatus {
  name: string;
  /**
   * `pending` while a device-code sign-in waits for the person to enter
   * `user_code` at `verification_url`.
   */
  status: 'connected' | 'auth_required' | 'pending';
  auth_tool?: string;
  error?: string;
  /** The code a pending device-code sign-in waits for; the person's only. */
  user_code?: string;
  verification_url?: string;
  /** RFC 3339: muster gives the code up then. */
  code_expires_at?: string;
  /**
   * Why the person's last device-code sign-in ended without a grant (the code
   * expired, the provider refused it); cleared by the next sign-in.
   */
  last_failure?: string;
}

export interface AuthStatusResponse {
  servers: ServerAuthStatus[];
  /** The person's provider App grants; absent from musters without Apps. */
  providerApps?: ProviderAppAuthStatus[];
  /**
   * Set when muster's `auth://status` could not be read at all (unsupported,
   * unreachable, mid-outage). The proxy answers 200 either way so polling it
   * doesn't flood Sentry, so this flag is the only way to tell "nothing needs a
   * sign-in" from "we cannot tell".
   */
  unavailable?: boolean;
  /** Why the status is unavailable, for display next to a waiting sign-in. */
  message?: string;
}

/**
 * Outcome of a `core_auth_login` attempt, normalised by the muster-backend.
 * `auth_required` carries the sign-in URL the user has to open; `unknown` means
 * muster answered something unrecognised and `auth://status` should be re-read.
 */
export interface ServerSignInResult {
  /**
   * `pending`: a provider App's device-code sign-in waits for the person to
   * enter `deviceCode.userCode` at `deviceCode.verificationUrl`.
   */
  status: 'connected' | 'auth_required' | 'pending' | 'error' | 'unknown';
  authUrl?: string;
  /** The code to enter, when `status` is `pending`. */
  deviceCode?: {
    userCode: string;
    verificationUrl: string;
    expiresAt?: string;
  };
  message: string;
  /**
   * How muster identifies itself to the server's authorization server, on
   * `auth_required` challenges from musters that report it (muster#1083):
   * `cimd` — the AS accepts muster's CIMD URL as client_id; `dcr` — muster
   * registered itself via RFC 7591 Dynamic Client Registration;
   * `cimd-fallback` — the AS advertises neither mechanism and may reject the
   * sign-in with a client-not-registered error; `dcr-failed` — the AS
   * rejected muster's registration request (muster#1086) and muster falls
   * back to the CIMD URL the same way.
   */
  clientIdMethod?: 'cimd' | 'dcr' | 'cimd-fallback' | 'dcr-failed';
}

/**
 * Outcome of a `core_auth_logout` attempt, normalised by the muster-backend.
 * `signed_out` means muster revoked the session's auth for the server and its
 * tools re-gate; `error` carries muster's refusal (unknown server, SSO-managed
 * server); `unknown` means muster answered something unrecognised and
 * `auth://status` should be re-read.
 */
export interface ServerSignOutResult {
  status: 'signed_out' | 'error' | 'unknown';
  message: string;
}

/** How {@link MusterApi.callTool} treats the pages a call asks the person to open. */
export type MusterCallOptions = {
  signal?: AbortSignal;
  urlElicitation?: boolean;
  pagePurpose?: (url: string) => 'credential' | undefined;
  /**
   * Answers muster's approval page (`/approvals/<id>`) of a tool the
   * connector asks a person for, in place of the consent dialog: the page
   * shows the request inline, the person decides it there
   * ({@link MusterApi.decideApproval}), and the answer is the action the
   * call is sent again with. `undefined` puts the page to the consent
   * dialog as any other.
   */
  approvalPage?: (
    page: MusterApprovalPage,
  ) => Promise<MusterElicitationAction | undefined>;
};

/** muster's approval page a call asks the person to open. */
export type MusterApprovalPage = { url: string; message?: string };

export interface MusterApi {
  /** The muster installations the proxy can target. */
  listInstallations(): Promise<MusterInstallationsResponse>;
  listWorkflows(): Promise<WorkflowListResponse>;
  listExecutions(
    options?: ListExecutionsOptions,
  ): Promise<WorkflowExecutionListResponse>;
  getExecution(
    executionId: string,
    installation?: string,
  ): Promise<WorkflowExecution>;
  /** Derived run statistics for a workflow (one installation). */
  getWorkflowStats(name: string, installation?: string): Promise<WorkflowStats>;
  /** MCP usage statistics derived from muster's metrics (one installation). */
  getMcpUsage(options?: {
    installation?: string;
    hours?: number;
    /**
     * Narrows every figure to these MCPServers (a connector, or a family's
     * instances), and lists every tool they were called with.
     */
    servers?: readonly string[];
    /** Narrows every figure to one tool, by the name muster exposes it as. */
    tool?: string;
    /** A background read: never asks the person to sign in. */
    silent?: boolean;
  }): Promise<McpUsage>;
  /** Every tool's p95 latency over the window, narrowed as {@link getMcpUsage}. */
  getMcpToolLatency(options?: {
    installation?: string;
    hours?: number;
    servers?: readonly string[];
    /** A background read: never asks the person to sign in. */
    silent?: boolean;
  }): Promise<McpToolLatency>;
  /** Live runtime server list from the muster aggregator (one installation). */
  listServers(installation?: string): Promise<McpServerListResponse>;
  /**
   * What people call the installation's connectors, for everyone who sees a
   * sign-in prompt. A background read: it never asks the person to sign in.
   */
  listConnectorNames(installation?: string): Promise<ConnectorNamesResponse>;
  /**
   * What muster says of itself (its logo), for its own row and page. A
   * background read: it never asks the person to sign in.
   */
  getServerInfo(installation?: string): Promise<MusterServerInfoResponse>;
  /** Browse/search the aggregated tool catalogue of one installation. */
  filterTools(options?: FilterToolsOptions): Promise<FilterToolsResponse>;
  filterResources(
    options?: FilterCapabilitiesOptions,
  ): Promise<FilterResourcesResponse>;
  filterPrompts(
    options?: FilterCapabilitiesOptions,
  ): Promise<FilterPromptsResponse>;
  /**
   * The aggregated tool list plus the servers that still require auth, from the
   * `list_tools` meta-tool (one installation).
   */
  listTools(installation?: string): Promise<ListToolsResponse>;
  /** muster's own core_* tools, with input schemas (one installation). */
  listCoreTools(installation?: string): Promise<FilterToolsResponse>;
  /** Full description + input schema for one tool (one installation). */
  describeTool(name: string, installation?: string): Promise<ToolDetail>;
  /**
   * Execute an aggregated tool. The UI executes whatever tools muster exposes;
   * the trust boundary is the downstream MCP server's deployment (e.g.
   * mcp-kubernetes is deployed read-only), not the portal. `signal` cancels
   * the call, also while it waits on the person's sign-in.
   *
   * By default the call declares no URL elicitation: a sign-in muster needs
   * fails it with a 401 `server_sign_in_required`, which the page answers
   * with its inline sign-in.
   *
   * `urlElicitation: true` is for a call the person started with a click,
   * never one the page makes on its own (a read, a poll): the page the
   * person must open (a sign-in, muster's approval, credential-api's page)
   * is put to them in the consent dialog and opens in a window of its own,
   * and the call is sent again with their answer. `accept` only means they
   * agreed to open it (MCP 2026-07-28), so while the server asks for it
   * again they are asked to finish there and continue, open it again, or
   * cancel. A sign-in they declined or cancelled fails the call with the
   * same 401; any other page with {@link MusterInputNotAcceptedError}.
   */
  callTool(
    name: string,
    args: Record<string, unknown>,
    installation?: string,
    options?: MusterCallOptions,
  ): Promise<unknown>;
  /**
   * {@link callTool} for a tool that reports progress while it works: each
   * progress notification reaches `onProgress` as it arrives, and the call
   * lasts as long as the tool keeps reporting. `signal` cancels it. An
   * answer cut before its result arrived rejects with
   * {@link MusterAnswerCutError}. `urlElicitation` as for {@link callTool}.
   */
  callToolWithProgress(
    name: string,
    args: Record<string, unknown>,
    options: MusterCallOptions & {
      installation?: string;
      onProgress: (progress: MusterToolProgress) => void;
    },
  ): Promise<unknown>;
  /**
   * Ensure a per-user token for the target installation's muster `authProvider`
   * is available, triggering the OAuth/Dex popup if needed. Returns true when a
   * token was obtained (or no provider is configured).
   *
   * This authenticates the user to *muster itself*. It has no effect on the
   * aggregated servers muster reports in `servers_requiring_auth`, which each
   * need their own downstream OAuth flow -- see `signInServer`.
   */
  signIn(installation?: string): Promise<boolean>;
  /**
   * The headers that carry the person's token for the installation's
   * muster, for a backend plugin that calls muster as them: empty when the
   * installation needs no token.
   */
  authHeaders(installation?: string): Promise<Record<string, string>>;
  /**
   * Per-server authentication state for the user's muster session
   * (`auth://status`). Cheap enough to poll while a sign-in is in flight.
   * A status read is never the person's own action, so it never asks them to
   * sign in: without a live portal session it fails with a session-expired
   * {@link MusterTokenMintError} instead of opening the login dialog.
   */
  getAuthStatus(installation?: string): Promise<AuthStatusResponse>;
  /**
   * Start the downstream OAuth flow for one aggregated server via muster's
   * `core_auth_login`. Either reports the server as already connected or
   * returns a sign-in URL the user must open in a browser; muster connects the
   * server for this session once the flow completes. `{ app }` starts the
   * person's grant of a provider App the same way.
   */
  signInServer(
    server: SignInTarget,
    installation?: string,
  ): Promise<ServerSignInResult>;
  /**
   * Disconnect one aggregated server from the user's muster session via
   * muster's `core_auth_logout` -- the inverse of `signInServer`. The server's
   * tools re-gate until the next sign-in.
   */
  signOutServer(
    server: SignInTarget,
    installation?: string,
  ): Promise<ServerSignOutResult>;
  /**
   * A one-time sign-in handoff ticket for one of muster's own pages (its
   * approval page, its connector sign-in start) at `url`, asked with the
   * person's token, so the page opens signed in as them instead of asking
   * them to sign in to muster again (add it to the link as `handoff`).
   * `undefined` when muster issues none; the link then opens as is. Ask only
   * when the person opens that page.
   */
  requestHandoff(
    url: string,
    installation?: string,
  ): Promise<string | undefined>;
  /**
   * The person's pending approval behind a link to muster's approval page
   * (`url`), as muster's decision API shows it to the portal: what muster's
   * page shows, made safe the same way, with the digest a decision carries.
   * A refusal when muster shows nothing (another person's, expired, the
   * portal not trusted there, ...).
   */
  getApproval(url: string, installation?: string): Promise<ApprovalLookup>;
  /**
   * Decides that approval as the person, with the digest of the view they
   * saw. Call only on the person's click; never from message content.
   */
  decideApproval(
    url: string,
    decision: 'approve' | 'decline',
    digest: string,
    installation?: string,
  ): Promise<ApprovalDecisionResult>;
}

export type {
  ApprovalValue,
  ApprovalStepView,
  ApprovalView,
  ApprovalFailure,
  ApprovalFailure as ApprovalRefusal,
  ApprovalLookup,
  ApprovalDecisionResult,
} from '@giantswarm/backstage-plugin-gs-common';

/**
 * What a sign-in is for: an aggregated server by name, or a provider App
 * muster keeps (`core_auth_login app=<name>`).
 */
export type SignInTarget = string | { app: string };

export interface MusterAuthCredentials {
  token?: string;
}

export interface MusterAuthCredentialsOptions {
  /**
   * Answer from the current session only: refresh it silently if it can be,
   * and never ask the person to sign in. No token when there is no session.
   */
  optional?: boolean;
  /**
   * The share of its lifetime (`exp` − `iat`, from 0 to 1) the token must
   * still have: the session is refreshed silently for it where the provider
   * can, and its token as it is answers where it cannot.
   */
  minLifetimeLeft?: number;
}

/**
 * Resolves per-user OAuth credentials for the muster MCP server's
 * `authProvider` (same semantics as ai-chat's MCPAuthProvidersApi). The
 * default implementation knows no providers; the app overrides it with the
 * gs auth providers.
 */
export interface MusterAuthProvidersApi {
  getCredentials(
    authProvider: string,
    options?: MusterAuthCredentialsOptions,
  ): Promise<MusterAuthCredentials>;
}

/** One progress notification of a tool call. */
export type MusterToolProgress = {
  /** Higher than the one before it. */
  progress: number;
  total?: number;
  message?: string;
};

/**
 * A streamed tool answer ended before its result: the connection closed
 * under it. Nothing is known about how far the tool got.
 */
export class MusterAnswerCutError extends Error {
  readonly name = 'MusterAnswerCutError';
}
