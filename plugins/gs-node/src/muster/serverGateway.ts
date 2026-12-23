import { LoggerService } from '@backstage/backend-plugin-api';
import { Config } from '@backstage/config';
import { looksNotConnected } from '@giantswarm/backstage-plugin-gs-common';
import {
  AUTH_LOGIN_TOOL,
  AUTH_LOGOUT_TOOL,
  AuthLoginResult,
  parseAuthLoginResult,
} from './authLogin';
import {
  McpContentItem,
  MusterAuthRequiredError,
  MusterMcpClient,
} from './MusterMcpClient';
import { resolveMusterInstallation } from './musterInstallations';

/**
 * Where a backend plugin finds the MCP server it works with: a server
 * registered in one of the portal's muster installations. Read from
 * `<plugin>.muster` by {@link readMusterServerRef}.
 */
export interface MusterServerRef {
  /** Name of the muster installation. */
  installation: string;
  /** Name of the MCP server registered in Muster (the `core_auth_login` target). */
  server: string;
  /** Tool prefix muster exposes the server's tools under; default: the server name. */
  toolPrefix: string;
}

/**
 * Reads `<key>.muster: { installation, server, toolPrefix? }`, or undefined
 * when the plugin is not wired to muster.
 */
export function readMusterServerRef(
  config: Config,
  key: string,
): MusterServerRef | undefined {
  const muster = config.getOptionalConfig(`${key}.muster`);
  if (!muster) {
    return undefined;
  }
  const server = muster.getString('server');
  return {
    installation: muster.getString('installation'),
    server,
    toolPrefix: muster.getOptionalString('toolPrefix') ?? server,
  };
}

/**
 * One MCP server behind muster, called as the signed-in person: every call
 * carries the caller's muster token, muster runs the tool with the person's
 * own grant for that server. The thin seam backend routers talk to, so tests
 * can replace it.
 */
export interface MusterServerGateway {
  /** The MCPServer in muster this gateway fronts (the `core_auth_login` target). */
  readonly server: string;
  /** Run a tool of the server as the caller; returns the tool's parsed payload. */
  call(
    tool: string,
    args: Record<string, unknown>,
    authToken: string,
  ): Promise<unknown>;
  /** Like call, but returns every content block (embedded resources included). */
  callContent(
    tool: string,
    args: Record<string, unknown>,
    authToken: string,
  ): Promise<McpContentItem[]>;
  /**
   * Ask muster to connect the caller to the server: `connected` when a grant
   * exists (the person consented before, in any session), `auth_required`
   * with the sign-in URL otherwise.
   */
  login(authToken: string): Promise<AuthLoginResult>;
  /**
   * Sign the caller out of the server in muster (`core_auth_logout`). For a
   * server whose authorization server files grants under the person
   * (GitHub through muster), this revokes the person's grant for every
   * session and every server of that issuer; muster's own answer is
   * returned for display.
   */
  logout(authToken: string): Promise<string>;
}

function musterClient(
  config: Config,
  logger: LoggerService,
  key: string,
  name: string,
) {
  const installation = resolveMusterInstallation(config, logger, name);
  if (!installation) {
    throw new Error(
      `${key}.muster.installation '${name}' has no resolved Muster endpoint`,
    );
  }
  return new MusterMcpClient(installation, logger);
}

/** A grant in muster can belong to a provider App independently of any MCPServer. */
export class MusterAuthClient {
  constructor(
    protected readonly client: MusterMcpClient,
    readonly target: { server: string } | { app: string },
  ) {}

  static fromAuthConfig(
    config: Config,
    logger: LoggerService,
    key: string,
  ): MusterAuthClient | undefined {
    const muster = config.getOptionalConfig(`${key}.muster`);
    if (!muster) {
      return undefined;
    }
    if (muster.has('server') === muster.has('app')) {
      throw new Error(`${key}.muster requires exactly one of server or app`);
    }
    const target = muster.has('app')
      ? { app: muster.getString('app') }
      : { server: muster.getString('server') };
    return new MusterAuthClient(
      musterClient(config, logger, key, muster.getString('installation')),
      target,
    );
  }

  async login(authToken: string): Promise<AuthLoginResult> {
    const result = await this.client.callToolWithStructured(
      AUTH_LOGIN_TOOL,
      this.target,
      { authToken },
    );
    return parseAuthLoginResult(result);
  }

  async logout(authToken: string): Promise<string> {
    const content = await this.client.callToolContent(
      AUTH_LOGOUT_TOOL,
      this.target,
      { authToken },
    );
    return content
      .filter(item => item.type === 'text')
      .map(item => item.text ?? '')
      .join('\n');
  }
}

/** The muster-backed gateway: tools addressed as `x_<prefix>_<tool>`. */
export class MusterServerClient
  extends MusterAuthClient
  implements MusterServerGateway
{
  constructor(
    client: MusterMcpClient,
    readonly server: string,
    private readonly toolPrefix: string,
  ) {
    super(client, { server });
  }

  /**
   * Builds the gateway for `<key>.muster`; undefined when the plugin is not
   * wired to muster, an error when it names an unknown installation.
   */
  static fromConfig(
    config: Config,
    logger: LoggerService,
    key: string,
  ): MusterServerClient | undefined {
    const serverRef = readMusterServerRef(config, key);
    if (!serverRef) {
      return undefined;
    }
    return new MusterServerClient(
      musterClient(config, logger, key, serverRef.installation),
      serverRef.server,
      serverRef.toolPrefix,
    );
  }

  private toolName(tool: string): string {
    return `x_${this.toolPrefix}_${tool}`;
  }

  call(
    tool: string,
    args: Record<string, unknown>,
    authToken: string,
  ): Promise<unknown> {
    return this.client.callTool(this.toolName(tool), args, { authToken });
  }

  callContent(
    tool: string,
    args: Record<string, unknown>,
    authToken: string,
  ): Promise<McpContentItem[]> {
    return this.client.callToolContent(this.toolName(tool), args, {
      authToken,
    });
  }
}

/**
 * The caller's muster session holds no grant for the server yet: they have
 * to complete the sign-in at `authUrl` once. Backends answer it as 401 with
 * the URL so a frontend can offer the connect step.
 */
export class MusterServerNotConnectedError extends Error {
  readonly name = 'MusterServerNotConnectedError';
  constructor(
    message: string,
    readonly server: string,
    readonly authUrl?: string,
  ) {
    super(message);
  }
}

/**
 * Runs a call as the caller. When muster reports the session is not connected
 * to the server, connects it (a person who consented before reconnects
 * silently) and retries once; when that needs a sign-in, throws
 * {@link MusterServerNotConnectedError} carrying the URL to complete.
 *
 * Muster's auth_required answer is already the outcome of that login --
 * muster ran `core_auth_login` for the call and found no grant to reconnect
 * with -- so it becomes the error as it is, without spending another of the
 * person's few sign-ins a minute on the same question.
 */
export async function asConnected<T>(
  gateway: MusterServerGateway,
  server: string,
  authToken: string,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof MusterAuthRequiredError) {
      throw new MusterServerNotConnectedError(
        error.authUrl
          ? `Connect '${server}' in muster to use this page.`
          : `'${server}' is not connected: ${error.message}`,
        server,
        error.authUrl,
      );
    }
    if (!looksNotConnected(error)) {
      throw error;
    }
    const login = await gateway.login(authToken);
    if (login.status === 'connected') {
      return run();
    }
    throw new MusterServerNotConnectedError(
      login.status === 'auth_required'
        ? `Connect '${server}' in muster to use this page.`
        : `'${server}' is not connected: ${login.message}`,
      server,
      login.authUrl,
    );
  }
}
