import {
  ConfigApi,
  createApiRef,
  DiscoveryApi,
  FetchApi,
} from '@backstage/core-plugin-api';
import {
  KubernetesApi,
  KubernetesAuthProvidersApi,
} from '@backstage/plugin-kubernetes-react';
import {
  getSignedInConfig,
  hasIdTokenLifetimeLeft,
  idTokenExpiresAt,
  isIdTokenExpired,
} from '@giantswarm/backstage-plugin-gs-react';
import { getInstallationOidcToken } from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  isHomeInstallation,
  MusterTokenMintError,
  sessionExpiredError,
} from './installationToken';
import {
  MUSTER_AUTH_HEADER,
  inputRequiredBodyOf,
  MUSTER_INPUT_REQUIRED_STATUS,
  MUSTER_TOKEN_EXPIRED_TEXT,
  MUSTER_TOKEN_REASONS,
  musterServerOfTool,
  type MusterInputAnswer,
  readJwtClaims,
} from '@giantswarm/backstage-plugin-gs-common';
import type { ExternalUrlConsentApi } from '@giantswarm/backstage-plugin-ui-react';
import {
  MusterInputNotAcceptedError,
  MusterInputRequiredError,
  notAcceptedAction,
  UrlElicitationAnswers,
} from './urlElicitations';
import {
  MusterUnauthorizedError,
  unauthorizedBodyOf,
} from './musterUnauthorized';
import {
  AuthStatusResponse,
  FilterCapabilitiesOptions,
  FilterPromptsResponse,
  FilterResourcesResponse,
  FilterToolsOptions,
  FilterToolsResponse,
  ListExecutionsOptions,
  ListToolsResponse,
  McpServerListResponse,
  ApprovalDecisionResult,
  ApprovalLookup,
  ConnectorNamesResponse,
  MusterServerInfoResponse,
  MusterAnswerCutError,
  MusterApi,
  MusterCallOptions,
  MusterAuthProvidersApi,
  MusterInstallationInfo,
  MusterInstallationsResponse,
  ServerSignInResult,
  ServerSignOutResult,
  SignInTarget,
  MusterToolProgress,
  ToolDetail,
  WorkflowExecution,
  WorkflowExecutionListResponse,
  WorkflowListResponse,
  McpToolLatency,
  McpUsage,
  WorkflowStats,
} from './types';

/**
 * Serialises the shared `filter_resources` / `filter_prompts` query. `server`
 * is the meaningful scope for resources, whose scheme'd URIs carry no server
 * prefix to match a pattern against.
 */
function capabilityQuery(options: FilterCapabilitiesOptions): string {
  const searchParams = new URLSearchParams();
  if (options.server) {
    searchParams.set('server', options.server);
  }
  if (options.pattern) {
    searchParams.set('pattern', options.pattern);
  }
  if (options.limit !== undefined) {
    searchParams.set('limit', String(options.limit));
  }
  if (options.offset !== undefined) {
    searchParams.set('offset', String(options.offset));
  }
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

export const musterApiRef = createApiRef<MusterApi>({
  id: 'plugin.muster.api',
});

/**
 * The provider name the home path resolves the main-login token under when
 * the installation has no `authProvider` of its own (a derived installation
 * with no `muster.installations` entry): `gs.authProvider`, the person's main
 * sign-in provider, for which `MusterAuthProviders` has no dedicated MCP
 * provider and therefore answers the main ID token. Only reached when
 * `gs.authProvider` is unset as well.
 */
const MAIN_LOGIN_PROVIDER = 'main';

/**
 * A token with less than this share of its lifetime (`exp` − `iat`) left is
 * refreshed before it is sent: about 7 of a 30-minute Dex token's minutes.
 * muster ends the person's session when the bearer it was opened with
 * expires, so a call must never go out with one about to; Backstage's own
 * refresh comes only in the last 3 minutes, and a token the broker cached
 * can be closer still (giantswarm/giantswarm#38779).
 */
const MUSTER_TOKEN_REFRESH_BELOW = 0.25;

/** What a refresh ahead of expiry asks for: half the token's lifetime. */
const MUSTER_TOKEN_MIN_LIFETIME_LEFT = 0.5;

/**
 * What a refresh after muster refused the token asks for: a token newer than
 * the one refused, whatever that one's `exp` says.
 */
const MUSTER_TOKEN_FRESH = 1;

/**
 * How long after a refresh that came back no better the next one waits. A
 * broker can hand out a token it cached, and then every call would ask
 * again; a refused token is refreshed regardless.
 */
const MUSTER_TOKEN_REFRESH_INTERVAL_MS = 30_000;

/** How a request gets its token (see `resolveToken`). */
type TokenOptions = {
  /** A background read: never asks the person to sign in. */
  silent?: boolean;
  /**
   * muster-backend refused the token just sent (none, when it was missing):
   * get a newer one.
   */
  refused?: { token?: string };
};

/**
 * The token an installation's calls are sent with after a refresh, while it
 * lasts. The auth APIs keep a refreshed token apart from the session's, which
 * stays what a plain read hands out until its last minutes, so the client
 * keeps it for every call rather than one in each refresh interval.
 */
type KeptToken = { token: string; refreshedAt: number };

/** Whichever of two JWTs expires later; the first when neither says. */
function laterExpiring(a: string, b: string): string {
  const aExpiresAt = idTokenExpiresAt(a)?.getTime() ?? Infinity;
  const bExpiresAt = idTokenExpiresAt(b)?.getTime() ?? -Infinity;
  return aExpiresAt >= bExpiresAt ? a : b;
}

/**
 * Whether two JWTs were issued to the same person by the same issuer: a kept
 * token stands in only for its own holder's, never across a sign-out and a
 * sign-in as someone else.
 */
function sameHolder(a: string, b: string): boolean {
  const aClaims = readJwtClaims(a);
  const bClaims = readJwtClaims(b);
  return (
    typeof aClaims?.sub === 'string' &&
    aClaims.sub === bClaims?.sub &&
    aClaims.iss === bClaims?.iss
  );
}

/**
 * How many times a call is sent again with the person's answers to muster's
 * URL elicitations before the last one is the caller's error: a sign-in the
 * person accepted but did not finish is asked about again.
 */
const MAX_ELICITATION_ROUNDS = 3;

/**
 * The rounds of a call that waits for its page (`waitForPage`): each after
 * the first is the person's own Continue.
 */
const MAX_WAITING_ROUNDS = 20;

/**
 * muster's answer to a call whose sign-in the person declined, dismissed or
 * did not finish: gs-node's `sign_in_declined` tool error.
 */
function isSignInDeclined(error: unknown): error is Error {
  return (
    error instanceof Error &&
    (error as { kind?: unknown }).kind === 'sign_in_declined'
  );
}

/** A muster-backend answer; a failed one with its body, read once. */
type Answer = { response: Response; errorData?: unknown };

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every(entry => typeof entry === 'string')
  );
}

/**
 * The further text blocks a tool answered next to its error message — a
 * `MusterToolError`'s `details` as {@link MusterApiClient} carries them — or
 * none. Callers parse what their tool puts there (cluster-manager: the
 * structured refusal of `delete_node_pool`).
 */
export function toolErrorDetails(error: unknown): string[] {
  const details = (error as { details?: unknown } | null)?.details;
  return isStringArray(details) ? details : [];
}

/** The window and narrowing of a usage read, as a query string. */
function usageQuery(options: {
  hours?: number;
  servers?: readonly string[];
  tool?: string;
}): string {
  const searchParams = new URLSearchParams();
  if (options.hours !== undefined) {
    searchParams.set('hours', String(options.hours));
  }
  for (const server of options.servers ?? []) {
    searchParams.append('server', server);
  }
  if (options.tool !== undefined) {
    searchParams.set('tool', options.tool);
  }
  const query = searchParams.toString();
  return query ? `?${query}` : '';
}

export class MusterApiClient implements MusterApi {
  private readonly discoveryApi: DiscoveryApi;
  private readonly fetchApi: FetchApi;
  private readonly configApi?: ConfigApi;
  private readonly authProvidersApi?: MusterAuthProvidersApi;
  private readonly kubernetesApi?: KubernetesApi;
  private readonly kubernetesAuthProvidersApi?: KubernetesAuthProvidersApi;
  private readonly consentApi?: ExternalUrlConsentApi;
  /**
   * The backend's `/installations`, read once per client for the token
   * decision on installations the frontend config does not list (derived
   * ones). The list is a function of the backend's configuration, so it does
   * not change while the page lives; a failed read is not kept.
   */
  private installationsPromise?: Promise<MusterInstallationsResponse>;
  /** The refreshed token of each installation, while it lasts. */
  private readonly keptTokens = new Map<string, KeptToken>();

  /**
   * `kubernetesApi` + `kubernetesAuthProvidersApi` mint the per-installation
   * token for musters other than the home installation (see
   * {@link isHomeInstallation}); without them every installation is reached
   * with the `authProvidersApi` token, as before.
   *
   * `externalUrlConsentApi` puts muster's URL elicitations to the person
   * (see {@link callTool}); without it a call muster answers with one fails
   * with {@link MusterInputRequiredError}.
   */
  constructor(options: {
    discoveryApi: DiscoveryApi;
    fetchApi: FetchApi;
    configApi?: ConfigApi;
    authProvidersApi?: MusterAuthProvidersApi;
    kubernetesApi?: KubernetesApi;
    kubernetesAuthProvidersApi?: KubernetesAuthProvidersApi;
    externalUrlConsentApi?: ExternalUrlConsentApi;
  }) {
    this.discoveryApi = options.discoveryApi;
    this.fetchApi = options.fetchApi;
    this.configApi = options.configApi;
    this.authProvidersApi = options.authProvidersApi;
    this.kubernetesApi = options.kubernetesApi;
    this.kubernetesAuthProvidersApi = options.kubernetesAuthProvidersApi;
    this.consentApi = options.externalUrlConsentApi;
  }

  async listInstallations(): Promise<MusterInstallationsResponse> {
    return this.get<MusterInstallationsResponse>('/installations');
  }

  async listWorkflows(): Promise<WorkflowListResponse> {
    return this.get<WorkflowListResponse>('/workflows');
  }

  async listExecutions(
    options: ListExecutionsOptions = {},
  ): Promise<WorkflowExecutionListResponse> {
    const searchParams = new URLSearchParams();
    if (options.workflowName) {
      searchParams.set('workflow_name', options.workflowName);
    }
    if (options.status) {
      searchParams.set('status', options.status);
    }
    if (options.limit !== undefined) {
      searchParams.set('limit', String(options.limit));
    }
    if (options.offset !== undefined) {
      searchParams.set('offset', String(options.offset));
    }
    const query = searchParams.toString();
    return this.get<WorkflowExecutionListResponse>(
      `/executions${query ? `?${query}` : ''}`,
      options.installation,
    );
  }

  async getExecution(
    executionId: string,
    installation?: string,
  ): Promise<WorkflowExecution> {
    return this.get<WorkflowExecution>(
      `/executions/${encodeURIComponent(executionId)}`,
      installation,
    );
  }

  async getWorkflowStats(
    name: string,
    installation?: string,
  ): Promise<WorkflowStats> {
    return this.get<WorkflowStats>(
      `/workflows/${encodeURIComponent(name)}/stats`,
      installation,
    );
  }

  async getMcpUsage(
    options: {
      installation?: string;
      hours?: number;
      servers?: readonly string[];
      tool?: string;
      silent?: boolean;
    } = {},
  ): Promise<McpUsage> {
    return this.get<McpUsage>(
      `/usage${usageQuery(options)}`,
      options.installation,
      { silent: options.silent },
    );
  }

  async getMcpToolLatency(
    options: {
      installation?: string;
      hours?: number;
      servers?: readonly string[];
      silent?: boolean;
    } = {},
  ): Promise<McpToolLatency> {
    return this.get<McpToolLatency>(
      `/usage/tool-latency${usageQuery(options)}`,
      options.installation,
      { silent: options.silent },
    );
  }

  async listServers(installation?: string): Promise<McpServerListResponse> {
    return this.get<McpServerListResponse>('/servers', installation);
  }

  async listConnectorNames(
    installation?: string,
  ): Promise<ConnectorNamesResponse> {
    return this.get<ConnectorNamesResponse>('/servers/names', installation, {
      silent: true,
    });
  }

  async getServerInfo(
    installation?: string,
  ): Promise<MusterServerInfoResponse> {
    return this.get<MusterServerInfoResponse>('/server-info', installation, {
      silent: true,
    });
  }

  async filterTools(
    options: FilterToolsOptions = {},
  ): Promise<FilterToolsResponse> {
    const {
      installation,
      pattern,
      query,
      includeSchema,
      limit,
      offset,
      toolset,
      includePresets,
      agentTools,
    } = options;
    const searchParams = new URLSearchParams();
    if (pattern) {
      searchParams.set('pattern', pattern);
    }
    if (query) {
      searchParams.set('query', query);
    }
    if (includeSchema !== undefined) {
      searchParams.set('include_schema', String(includeSchema));
    }
    if (limit !== undefined) {
      searchParams.set('limit', String(limit));
    }
    if (offset !== undefined) {
      searchParams.set('offset', String(offset));
    }
    if (includePresets !== undefined) {
      searchParams.set('include_presets', String(includePresets));
    }
    const qs = searchParams.toString();
    if (toolset !== undefined || agentTools !== undefined) {
      return this.post<FilterToolsResponse>(
        `/tools/filter${qs ? `?${qs}` : ''}`,
        {
          ...(toolset !== undefined && { toolset }),
          ...(agentTools !== undefined && { agentTools }),
        },
        installation,
      );
    }
    return this.get<FilterToolsResponse>(
      `/tools/filter${qs ? `?${qs}` : ''}`,
      installation,
    );
  }

  async filterResources(
    options: FilterCapabilitiesOptions = {},
  ): Promise<FilterResourcesResponse> {
    return this.get<FilterResourcesResponse>(
      `/resources/filter${capabilityQuery(options)}`,
      options.installation,
    );
  }

  async filterPrompts(
    options: FilterCapabilitiesOptions = {},
  ): Promise<FilterPromptsResponse> {
    return this.get<FilterPromptsResponse>(
      `/prompts/filter${capabilityQuery(options)}`,
      options.installation,
    );
  }

  async listTools(installation?: string): Promise<ListToolsResponse> {
    return this.get<ListToolsResponse>('/tools', installation);
  }

  async listCoreTools(installation?: string): Promise<FilterToolsResponse> {
    return this.get<FilterToolsResponse>(
      '/core-tools?include_schema=true',
      installation,
    );
  }

  async describeTool(name: string, installation?: string): Promise<ToolDetail> {
    return this.get<ToolDetail>(
      `/tools/${encodeURIComponent(name)}`,
      installation,
    );
  }

  /**
   * Calls a tool as the person. By default the call declares no URL
   * elicitation and is sent once: a sign-in it needs fails it with
   * muster's 401, which the page answers with its inline sign-in.
   *
   * With `urlElicitation: true` -- for a call the person started with a
   * click, never a read the page makes on its own -- the call declares URL
   * mode elicitation (MCP 2026-07-28): when muster answers that the person
   * must open a page first (a sign-in to the tool's server, a server's own
   * page) the page is put to them in the consent dialog, once per action,
   * and the call is sent again with their answer. A declined or dismissed
   * sign-in fails the call like a sign-in it needs. `signal` cancels the
   * call, the retry muster holds until a sign-in completes included.
   */
  async callTool(
    name: string,
    args: Record<string, unknown>,
    installation?: string,
    options?: MusterCallOptions,
  ): Promise<unknown> {
    if (!options?.urlElicitation) {
      return this.post<unknown>(
        '/call',
        { name, arguments: args, urlElicitation: false },
        installation,
        options?.signal,
      );
    }
    return this.withElicitations(
      name,
      installation,
      input =>
        this.post<unknown>(
          '/call',
          {
            name,
            arguments: args,
            urlElicitation: true,
            ...(input ? { input } : {}),
          },
          installation,
          options.signal,
        ),
      options,
    );
  }

  async callToolWithProgress(
    name: string,
    args: Record<string, unknown>,
    options: MusterCallOptions & {
      installation?: string;
      onProgress: (progress: MusterToolProgress) => void;
    },
  ): Promise<unknown> {
    if (!options.urlElicitation) {
      return this.runWithProgress(name, args, options, undefined);
    }
    return this.withElicitations(
      name,
      options.installation,
      input => this.runWithProgress(name, args, options, input),
      options,
    );
  }

  /**
   * Runs `call` for one action of the person, and while muster answers it
   * with URL elicitations they can be asked about, asks and runs it again
   * with the answers. A sign-in they declined, dismissed or did not finish
   * on a connector's tool ends in {@link MusterUnauthorizedError}
   * `server_sign_in_required` for that connector, the error of a sign-in the
   * call needs: the page offers its sign-in. On a tool no connector owns (a
   * workflow, a core tool) it ends in muster's own answer, which names no
   * server the page could offer. With `waitForPage` a page asked for again
   * is put to the person as not done yet ({@link UrlElicitationAnswers}).
   */
  private async withElicitations<T>(
    name: string,
    installation: string | undefined,
    call: (input: MusterInputAnswer | undefined) => Promise<T>,
    { signal, waitForPage, pagePurpose, approvalPage }: MusterCallOptions,
  ): Promise<T> {
    const answers = this.consentApi
      ? new UrlElicitationAnswers(this.consentApi, {
          waitForPage,
          pagePurpose,
          approvalPage,
        })
      : undefined;
    const maxRounds = waitForPage ? MAX_WAITING_ROUNDS : MAX_ELICITATION_ROUNDS;
    let input: MusterInputAnswer | undefined;
    for (let round = 0; ; round++) {
      try {
        return await call(input);
      } catch (error) {
        const server = musterServerOfTool(name);
        if (input && server && isSignInDeclined(error)) {
          throw new MusterUnauthorizedError(
            error.message,
            'server_sign_in_required',
            server,
            installation,
          );
        }
        // An approval the person declined or left undecided inline ends the
        // call: muster answers the retry with its declined result, or asks
        // again for a request still pending.
        const withheld = input ? answers?.approvalNotAccepted : undefined;
        if (withheld) {
          throw new MusterInputNotAcceptedError(withheld, { cause: error });
        }
        // With waitForPage every answer is the person's own: a decline or
        // cancel ends the call, whatever the server words it as.
        const notAccepted = waitForPage ? notAcceptedAction(input) : undefined;
        if (notAccepted && !(error instanceof MusterInputRequiredError)) {
          throw new MusterInputNotAcceptedError(notAccepted, { cause: error });
        }
        if (
          !(error instanceof MusterInputRequiredError) ||
          !answers ||
          round >= maxRounds
        ) {
          throw error;
        }
        input = await answers.answer(
          name,
          error.elicitations,
          error.requestState,
        );
        signal?.throwIfAborted();
      }
    }
  }

  private async runWithProgress(
    name: string,
    args: Record<string, unknown>,
    options: {
      installation?: string;
      onProgress: (progress: MusterToolProgress) => void;
      signal?: AbortSignal;
      urlElicitation?: boolean;
    },
    input: MusterInputAnswer | undefined,
  ): Promise<unknown> {
    const answer = await this.send(
      '/call/progress',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          arguments: args,
          urlElicitation: options.urlElicitation === true,
          ...(input ? { input } : {}),
        }),
        signal: options.signal,
      },
      options.installation,
    );
    const { response } = answer;
    if (!response.ok || !response.body) {
      return this.handleResponse<unknown>(answer, options.installation);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffered = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      buffered += decoder.decode(value, { stream: true });
      let newline = buffered.indexOf('\n');
      while (newline >= 0) {
        const line = buffered.slice(0, newline).trim();
        buffered = buffered.slice(newline + 1);
        newline = buffered.indexOf('\n');
        if (line === '') {
          continue;
        }
        const event = JSON.parse(line) as
          | ({ type: 'progress' } & MusterToolProgress)
          | { type: 'result'; result: unknown }
          | {
              type: 'error';
              error: { name: string; message: string; details?: string[] };
            };
        switch (event.type) {
          case 'progress':
            options.onProgress({
              progress: event.progress,
              total: event.total,
              message: event.message,
            });
            break;
          case 'result':
            await reader.cancel();
            return event.result;
          case 'error': {
            await reader.cancel();
            if (MUSTER_TOKEN_EXPIRED_TEXT.test(event.error.message)) {
              throw sessionExpiredError(options.installation);
            }
            const inputRequired = inputRequiredBodyOf(event);
            if (inputRequired) {
              throw new MusterInputRequiredError(
                event.error.message,
                inputRequired.elicitations,
                inputRequired.requestState,
              );
            }
            const error = new Error(event.error.message);
            error.name = event.error.name;
            if (event.error.details) {
              (error as Error & { details: string[] }).details =
                event.error.details;
            }
            throw error;
          }
          default:
            break;
        }
      }
    }
    throw new MusterAnswerCutError(
      `the answer to ${name} ended before its result arrived`,
    );
  }

  async getAuthStatus(installation?: string): Promise<AuthStatusResponse> {
    return this.get<AuthStatusResponse>('/auth/status', installation, {
      silent: true,
    });
  }

  async signInServer(
    server: SignInTarget,
    installation?: string,
  ): Promise<ServerSignInResult> {
    return this.post<ServerSignInResult>(
      '/auth/login',
      typeof server === 'string' ? { server } : server,
      installation,
    );
  }

  async signOutServer(
    server: SignInTarget,
    installation?: string,
  ): Promise<ServerSignOutResult> {
    return this.post<ServerSignOutResult>(
      '/auth/logout',
      typeof server === 'string' ? { server } : server,
      installation,
    );
  }

  async requestHandoff(
    url: string,
    installation?: string,
  ): Promise<string | undefined> {
    try {
      const { ticket } = await this.post<{ ticket?: unknown }>(
        '/handoff',
        { url },
        installation,
      );
      return typeof ticket === 'string' && ticket !== '' ? ticket : undefined;
    } catch {
      // No ticket: muster signs the browser in itself.
      return undefined;
    }
  }

  async getApproval(
    url: string,
    installation?: string,
  ): Promise<ApprovalLookup> {
    return this.post<ApprovalLookup>('/approvals/view', { url }, installation);
  }

  async decideApproval(
    url: string,
    decision: 'approve' | 'decline',
    digest: string,
    installation?: string,
  ): Promise<ApprovalDecisionResult> {
    return this.post<ApprovalDecisionResult>(
      '/approvals/decision',
      { url, decision, digest },
      installation,
    );
  }

  async authHeaders(installation?: string): Promise<Record<string, string>> {
    const token = await this.resolveToken(installation);
    return token ? { [MUSTER_AUTH_HEADER]: token } : {};
  }

  /**
   * Resolve (and if needed mint, via the single main re-login) the token for
   * the target installation's muster, the same way every request does. Unlike
   * a request this reports success/failure instead of throwing, so the UI
   * can re-run the mint from a button and re-probe afterwards.
   */
  async signIn(installation?: string): Promise<boolean> {
    if (!(await this.requiresToken(installation))) {
      return true;
    }
    try {
      return Boolean(await this.resolveToken(installation));
    } catch {
      return false;
    }
  }

  /**
   * Whether the installation's muster needs the person's token, and under
   * which provider name the home path resolves it.
   *
   * A configured installation says so through its `authProvider`
   * ({@link resolveAuthProvider}). A derived installation has no entry in the
   * frontend config at all; the backend, which derived it, reports
   * `requiresAuth` on `/installations` (always true for derived entries --
   * every muster gates), and the home path then resolves the main-login token
   * under `gs.authProvider`. Which token is sent does not depend on the
   * provider name (see {@link resolveToken}).
   */
  private async requiresToken(
    installation?: string,
  ): Promise<{ authProvider: string } | undefined> {
    const configured = await this.resolveAuthProvider(installation);
    if (configured) {
      return { authProvider: configured };
    }
    if (!installation) {
      return undefined;
    }
    const info = await this.backendInstallation(installation);
    if (!info?.requiresAuth) {
      return undefined;
    }
    return {
      authProvider:
        this.configApi?.getOptionalString('gs.authProvider') ??
        MAIN_LOGIN_PROVIDER,
    };
  }

  private async backendInstallation(
    name: string,
  ): Promise<MusterInstallationInfo | undefined> {
    if (!this.installationsPromise) {
      this.installationsPromise = this.listInstallations().catch(error => {
        this.installationsPromise = undefined;
        throw error;
      });
    }
    const response = await this.installationsPromise;
    return (response?.installations ?? []).find(
      installation => installation.name === name,
    );
  }

  /**
   * The muster server's `authProvider`. Resolved per installation from
   * `muster.installations[]` (the same config the muster-backend proxy reads),
   * falling back to the legacy single-installation `aiChat.mcp` entry selected
   * by `muster.serverName` (default `muster`). When set, the installation
   * requires a per-user token; which token depends on whether it is the home
   * installation (see {@link resolveToken}). A derived installation has no
   * entry here -- see {@link requiresToken}.
   *
   * Both lists are part of the signed-in config: the installation names
   * enumerate the fleet, so they are not in the public `index.html`. Every
   * muster request runs after sign-in, so awaiting the source here never
   * stalls.
   */
  private async resolveAuthProvider(
    installation?: string,
  ): Promise<string | undefined> {
    const config = await getSignedInConfig();
    if (installation) {
      const installations = config.getOptionalConfigArray(
        'muster.installations',
      );
      const match = installations?.find(
        i => i.getOptionalString('name') === installation,
      );
      const authProvider = match?.getOptionalString('authProvider');
      if (authProvider) {
        return authProvider;
      }
    }
    const serverName =
      config.getOptionalString('muster.serverName') ?? 'muster';
    const mcpConfigs = config.getOptionalConfigArray('aiChat.mcp');
    const mcpConfig = mcpConfigs?.find(
      mcp => mcp.getOptionalString('name') === serverName,
    );
    return mcpConfig?.getOptionalString('authProvider');
  }

  /**
   * The bearer token for the target installation's muster, or undefined when
   * the installation needs none.
   *
   * - Home installation (or no installation named): the `authProvider`'s token
   *   from `authProvidersApi` -- on the Dev Portal the person's main-login Dex
   *   ID token, which the home muster trusts.
   * - Any other installation: the token the cluster token broker mints for it,
   *   issued by that installation's own Dex (`getInstallationOidcToken`, the
   *   kagent/model-manager path). Its `authProvider` config is not consulted
   *   beyond "requires a token".
   *
   * A token with less than {@link MUSTER_TOKEN_REFRESH_BELOW} of its lifetime
   * left is refreshed first, and with `refused` -- muster-backend refused the
   * token just sent -- it always is. The refreshed token is kept and sent with
   * every call to the installation while it lasts (see {@link lastingToken}).
   * A refresh never asks the person to sign in.
   *
   * No token is ever sent past its `exp`: the auth API refreshes the session
   * before the ID token lapses (or, when the refresh fails, asks the person
   * to sign in again), so a token that is still expired here means the
   * session is gone.
   *
   * Throws {@link MusterTokenMintError} when the token cannot be obtained, so
   * callers can tell "no token could be minted" from muster's own 401.
   *
   * `silent` answers from the current portal session only: it is refreshed
   * quietly if it can be, and a gone session fails as session-expired before
   * anything could open the interactive login dialog (the mint, the fetch's
   * own identity header). Once the quiet check holds a token, the session is
   * live and the steps after it answer without asking either.
   */
  private async resolveToken(
    installation?: string,
    options: TokenOptions = {},
  ): Promise<string | undefined> {
    const required = await this.requiresToken(installation);
    if (!required) {
      return undefined;
    }
    if (options.silent && this.authProvidersApi) {
      const { token } = await this.authProvidersApi.getCredentials(
        required.authProvider,
        { optional: true },
      );
      if (!token || isIdTokenExpired(token)) {
        throw sessionExpiredError(installation);
      }
    }
    let token: string | undefined;
    if (options.refused) {
      token = await this.currentToken(
        installation,
        required.authProvider,
        MUSTER_TOKEN_FRESH,
      );
      // A refused token is never kept; a newer one stands in for it.
      if (token === undefined || token === options.refused.token) {
        this.keptTokens.delete(installation ?? '');
      } else {
        this.keptTokens.set(installation ?? '', {
          token,
          refreshedAt: Date.now(),
        });
      }
    } else {
      token = await this.currentToken(installation, required.authProvider);
      if (token !== undefined) {
        token = await this.lastingToken(
          installation,
          required.authProvider,
          token,
        );
      }
    }
    if (token !== undefined && isIdTokenExpired(token)) {
      throw sessionExpiredError(installation);
    }
    return token;
  }

  /**
   * `token`, or one that lasts longer when it has less than
   * {@link MUSTER_TOKEN_REFRESH_BELOW} of its lifetime left: the token kept
   * from the last refresh while it has more, else a refresh to
   * {@link MUSTER_TOKEN_MIN_LIFETIME_LEFT}. A refresh that came back no
   * better is not asked again for {@link MUSTER_TOKEN_REFRESH_INTERVAL_MS};
   * meanwhile the later-expiring of the two is sent.
   */
  private async lastingToken(
    installation: string | undefined,
    authProvider: string,
    token: string,
  ): Promise<string> {
    if (hasIdTokenLifetimeLeft(token, MUSTER_TOKEN_REFRESH_BELOW)) {
      return token;
    }
    const key = installation ?? '';
    const kept = this.keptTokens.get(key);
    const keptToken =
      kept && sameHolder(kept.token, token) ? kept.token : undefined;
    if (
      keptToken &&
      hasIdTokenLifetimeLeft(keptToken, MUSTER_TOKEN_REFRESH_BELOW)
    ) {
      return keptToken;
    }
    if (
      kept &&
      keptToken &&
      Date.now() - kept.refreshedAt < MUSTER_TOKEN_REFRESH_INTERVAL_MS
    ) {
      return laterExpiring(keptToken, token);
    }
    const refreshed =
      (await this.currentToken(
        installation,
        authProvider,
        MUSTER_TOKEN_MIN_LIFETIME_LEFT,
      )) ?? token;
    const best = laterExpiring(refreshed, token);
    this.keptTokens.set(key, { token: best, refreshedAt: Date.now() });
    return best;
  }

  /**
   * The installation's token as its source hands it out; with
   * `minLifetimeLeft`, one refreshed to at least that share of its lifetime
   * where the source can (else the one it has). Undefined only when there is
   * no source at all.
   */
  private async currentToken(
    installation: string | undefined,
    authProvider: string,
    minLifetimeLeft?: number,
  ): Promise<string | undefined> {
    if (installation && !(await this.isHomeInstallation(installation))) {
      return this.mintInstallationToken(installation, minLifetimeLeft);
    }
    if (!this.authProvidersApi) {
      return undefined;
    }
    const { token } =
      minLifetimeLeft === undefined
        ? await this.authProvidersApi.getCredentials(authProvider)
        : await this.authProvidersApi.getCredentials(authProvider, {
            minLifetimeLeft,
          });
    if (!token) {
      // The main-login token is the only source here, so its absence means the
      // portal session is gone (or the re-login was declined).
      throw new MusterTokenMintError(
        installation,
        'session-expired',
        `Your portal session has expired; no sign-in token is available for Muster${
          installation ? ` on ${installation}` : ''
        }.`,
      );
    }
    return token;
  }

  /**
   * Whether `installation` is reached with the main-login token. Decided from
   * the kubernetes API's cluster entry (`oidcTokenProvider`) against the main
   * provider `gs.authProvider`; a cluster lookup that fails or a client wired
   * without the kubernetes APIs keeps the main-token path.
   */
  private async isHomeInstallation(installation: string): Promise<boolean> {
    if (!this.kubernetesApi || !this.kubernetesAuthProvidersApi) {
      return true;
    }
    const mainProvider = this.configApi?.getOptionalString('gs.authProvider');
    if (!mainProvider) {
      return true;
    }
    try {
      const cluster = await this.kubernetesApi.getCluster(installation);
      return isHomeInstallation(cluster, mainProvider);
    } catch {
      return true;
    }
  }

  private async mintInstallationToken(
    installation: string,
    minLifetimeLeft?: number,
  ): Promise<string> {
    try {
      return await getInstallationOidcToken(
        this.kubernetesApi!,
        this.kubernetesAuthProvidersApi!,
        installation,
        minLifetimeLeft === undefined ? {} : { minLifetimeLeft },
      );
    } catch (error) {
      throw MusterTokenMintError.fromMintFailure(installation, error);
    }
  }

  /**
   * GET a muster-backend route. `installation` selects the target muster when
   * several are configured (appended as `?installation=`); it is preserved
   * alongside any query string already present in `path`.
   */
  private async get<T>(
    path: string,
    installation?: string,
    options: TokenOptions = {},
  ): Promise<T> {
    const answer = await this.send(path, {}, installation, options);
    return this.handleResponse<T>(answer, installation);
  }

  /**
   * POST a muster-backend route. Used for actions that have side effects
   * (workflow runs, tool calls).
   */
  private async post<T>(
    path: string,
    body: unknown,
    installation?: string,
    signal?: AbortSignal,
  ): Promise<T> {
    const answer = await this.send(
      path,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      },
      installation,
    );
    return this.handleResponse<T>(answer, installation);
  }

  /**
   * Send a request with the installation's token. When muster-backend
   * refuses the token (a 401 whose reason a fresh token can fix: missing,
   * expired, rejected), the token is refreshed and the request is sent once
   * more with the new one -- never a third time, and never with the token
   * that was refused. A refused token stops the call before any tool runs
   * (muster-backend checks it first, muster at its transport), so sending a
   * write again cannot run it twice. A 401 asking for a server's sign-in is
   * the page's to act on and goes back as it is.
   */
  private async send(
    path: string,
    init: RequestInit,
    installation: string | undefined,
    options: TokenOptions = {},
  ): Promise<Answer> {
    const url = await this.buildUrl(path, installation);
    const attempt = async (token: string | undefined): Promise<Answer> => {
      const response = await this.fetchApi.fetch(url, {
        ...init,
        headers: {
          ...(token ? { [MUSTER_AUTH_HEADER]: token } : {}),
          ...(init.headers as Record<string, string> | undefined),
        },
      });
      if (response.ok) {
        return { response };
      }
      return {
        response,
        errorData: await response.json().catch(() => ({})),
      };
    };

    const token = await this.resolveToken(installation, options);
    const first = await attempt(token);
    if (first.response.status !== 401) {
      return first;
    }
    const { reason } = unauthorizedBodyOf(first.errorData);
    if (!reason || !MUSTER_TOKEN_REASONS.includes(reason)) {
      return first;
    }
    const refreshed = await this.resolveToken(installation, {
      ...options,
      refused: { token },
    });
    if (refreshed === undefined || refreshed === token) {
      return first;
    }
    return attempt(refreshed);
  }

  private async buildUrl(path: string, installation?: string): Promise<string> {
    const baseUrl = await this.discoveryApi.getBaseUrl('muster');
    const url = new URL(`${baseUrl}${path}`);
    if (installation) {
      url.searchParams.set('installation', installation);
    }
    return url.toString();
  }

  private async handleResponse<T>(
    { response, errorData }: Answer,
    installation: string | undefined,
  ): Promise<T> {
    if (!response.ok) {
      const {
        message,
        details,
        kind,
        name: errorName,
      } = (
        errorData as {
          error?: {
            message?: string;
            details?: unknown;
            kind?: unknown;
            name?: unknown;
          };
        }
      )?.error ?? {};
      const { reason, server, apps } = unauthorizedBodyOf(errorData);
      if (
        reason === 'token_expired' ||
        (message && MUSTER_TOKEN_EXPIRED_TEXT.test(message))
      ) {
        throw sessionExpiredError(installation);
      }
      const text =
        message ?? `Muster request failed with status ${response.status}`;
      const inputRequired =
        response.status === MUSTER_INPUT_REQUIRED_STATUS
          ? inputRequiredBodyOf(errorData)
          : undefined;
      if (inputRequired) {
        throw new MusterInputRequiredError(
          text,
          inputRequired.elicitations,
          inputRequired.requestState,
        );
      }
      const error: Error =
        response.status === 401
          ? new MusterUnauthorizedError(
              text,
              reason,
              server,
              installation,
              typeof errorName === 'string' ? errorName : undefined,
              apps,
            )
          : Object.assign(new Error(text), { status: response.status });
      if (response.status === 403) error.name = 'ForbiddenError';
      if (response.status === 404) error.name = 'NotFoundError';
      if (response.status === 503) error.name = 'ServiceUnavailableError';
      // The status stays with it (above): a 502, 503 or 504 is the portal's
      // edge answering in the backend's place, or muster-backend's own for a
      // tool muster did not answer (a timeout, a rollout, a server it holds
      // no connection to), and a caller that wrote something cannot tell
      // from it how far the write got.
      // So does the kind of a tool error (gs-node's MusterToolError `kind`):
      // `interrupted`, a rollout of muster, is worth a retry.
      if (typeof kind === 'string') {
        (error as Error & { kind: string }).kind = kind;
      }
      // A tool-level error's further text blocks (gs-node's MusterToolError
      // `details`) stay with it: cluster-manager's structured refusal rides there.
      if (isStringArray(details)) {
        (error as Error & { details: string[] }).details = details;
      }
      throw error;
    }

    return response.json() as Promise<T>;
  }
}
