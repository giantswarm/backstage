import {
  BackstageCredentials,
  BackstageUserPrincipal,
  LoggerService,
} from '@backstage/backend-plugin-api';
import {
  ClusterAccess,
  FleetAccessResponse,
} from '@giantswarm/backstage-plugin-gs-common';
import { SharedCallCache } from '@giantswarm/backstage-plugin-gs-node';
import {
  Clients,
  INSTALLATION_DEADLINE_MS,
  Installation,
  InstallationReader,
  NOT_SIGNED_IN,
  READ_FAILED,
  ReadFailed,
  failedCell,
  failedStatus,
} from './InstallationReader';

/** How long a person's healthy answer for one installation is served. */
const HEALTHY_TTL_MS = 5 * 60 * 1000;

/** A failed answer is checked again sooner, but not on every page view. */
const FAILURE_TTL_MS = 30 * 1000;

/** Answers kept at most: every person's, for every installation. */
const CACHE_MAX_ENTRIES = 10_000;

const HEALTHY: ClusterAccess = { state: 'healthy' };
const CONNECTING: ClusterAccess = { state: 'connecting' };
const SESSION_EXPIRED: ClusterAccess = {
  state: 'session-expired',
  reason: 'Not signed in',
};

function keepFor(access: ClusterAccess): number {
  return access.state === 'healthy' ? HEALTHY_TTL_MS : FAILURE_TTL_MS;
}

/**
 * Whether one person can reach each installation's cluster: the token their
 * session is exchanged for was issued and an authenticated `/version`
 * answered 2xx. Never waits: an installation whose check has not settled
 * yet answers `connecting` while the check goes on, and a later read finds
 * its answer. Each answer is kept per person for a few minutes, a failed
 * one for half a minute.
 */
export class FleetAccessService {
  private readonly cache = new SharedCallCache<ClusterAccess>({
    maxEntries: CACHE_MAX_ENTRIES,
  });

  constructor(
    private readonly options: {
      reader: InstallationReader;
      logger: LoggerService;
    },
  ) {}

  read(
    credentials: BackstageCredentials<BackstageUserPrincipal>,
    subjectToken: string,
  ): FleetAccessResponse {
    const { reader } = this.options;
    const { read, readInBrowser } = reader.installations();
    const user = credentials.principal.userEntityRef;
    let clients: Promise<Clients> | undefined;
    const installations = Object.fromEntries(
      read.map(installation => {
        const answer = this.cache.peek(
          `${user}:${installation.name}`,
          () => {
            clients ??= reader.clients(credentials);
            return this.check(installation, clients, subjectToken);
          },
          keepFor,
        );
        const access: ClusterAccess = answer?.value ?? CONNECTING;
        return [installation.name, access] as const;
      }),
    );
    return { installations, readInBrowser };
  }

  private async check(
    installation: Installation,
    clientsPromise: Promise<Clients>,
    subjectToken: string,
  ): Promise<ClusterAccess> {
    const signal = AbortSignal.timeout(INSTALLATION_DEADLINE_MS);
    let clients: Clients;
    try {
      clients = await clientsPromise;
    } catch (error) {
      // This backend's own fault: kept like a failure, so it is not retried
      // on every read.
      this.options.logger.error('Checking cluster access failed unexpectedly', {
        installation: installation.name,
        error: String(error),
      });
      return degraded(READ_FAILED);
    }
    try {
      const get = await this.options.reader.connect(
        installation,
        clients,
        subjectToken,
        signal,
      );
      if (!(await get('/version'))) {
        throw new ReadFailed(failedStatus(404));
      }
      return HEALTHY;
    } catch (error) {
      const cell = failedCell(error, signal);
      return cell === NOT_SIGNED_IN ? SESSION_EXPIRED : degraded(cell);
    }
  }
}

function degraded(cell: ReturnType<typeof failedCell>): ClusterAccess {
  return {
    state: 'degraded',
    reason: cell.state === 'failed' ? cell.reason : 'Read failed',
  };
}
