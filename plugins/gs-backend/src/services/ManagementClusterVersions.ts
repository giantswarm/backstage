import {
  BackstageCredentials,
  BackstageUserPrincipal,
  LoggerService,
} from '@backstage/backend-plugin-api';
import {
  Labels,
  ManagementClusterVersionCell,
  ManagementClusterVersions,
  ManagementClusterVersionsResponse,
} from '@giantswarm/backstage-plugin-gs-common';
import { SharedCallCache } from '@giantswarm/backstage-plugin-gs-node';
import {
  Clients,
  INSTALLATION_DEADLINE_MS,
  Installation,
  InstallationGet,
  InstallationReader,
  READ_FAILED,
  ReadFailed,
  failedCell,
  failedStatus,
} from './InstallationReader';

/** How long a person's answer for one installation is served without asking it again. */
const CACHE_TTL_MS = 5 * 60 * 1000;

/** A failed answer is asked again sooner, but not on every page view. */
const FAILURE_TTL_MS = 30 * 1000;

/** Answers kept at most: every person's, for every installation. */
const CACHE_MAX_ENTRIES = 10_000;

/** Where a management cluster's own `Cluster` resource lives. */
const MANAGEMENT_CLUSTER_NAMESPACE = 'org-giantswarm';
const CAPI_GROUP = 'cluster.x-k8s.io';

const NO_RELEASE: ManagementClusterVersionCell = {
  state: 'absent',
  reason: 'The management cluster carries no Giant Swarm release',
};

function bothCells(
  cell: ManagementClusterVersionCell,
): ManagementClusterVersions {
  return { kubernetes: cell, release: cell };
}

function keepFor(versions: ManagementClusterVersions): number {
  return versions.kubernetes.state === 'failed' ||
    versions.release.state === 'failed'
    ? FAILURE_TTL_MS
    : CACHE_TTL_MS;
}

/**
 * Every management cluster's Kubernetes version and Giant Swarm release for
 * one person, read as that person through the {@link InstallationReader}, all
 * installations at once. Each installation's answer is kept for a few minutes
 * per person, a failed one for half a minute.
 */
export class ManagementClusterVersionsService {
  private readonly cache = new SharedCallCache<ManagementClusterVersions>({
    maxEntries: CACHE_MAX_ENTRIES,
  });

  constructor(
    private readonly options: {
      reader: InstallationReader;
      logger: LoggerService;
    },
  ) {}

  async read(
    credentials: BackstageCredentials<BackstageUserPrincipal>,
    subjectToken: string,
  ): Promise<ManagementClusterVersionsResponse> {
    const { reader, logger } = this.options;
    const { read, readInBrowser } = reader.installations();
    const user = credentials.principal.userEntityRef;
    let clients: Promise<Clients> | undefined;
    const entries = await Promise.all(
      read.map(async installation => {
        const versions = await this.cache
          .read(
            `${user}:${installation.name}`,
            () => {
              clients ??= reader.clients(credentials);
              return this.readInstallation(installation, clients, subjectToken);
            },
            keepFor,
          )
          .catch(error => {
            // A rejection is never kept: the next read asks again.
            logger.error(
              'Reading a management cluster version failed unexpectedly',
              { installation: installation.name, error: String(error) },
            );
            return bothCells(READ_FAILED);
          });
        return [installation.name, versions] as const;
      }),
    );
    return { installations: Object.fromEntries(entries), readInBrowser };
  }

  private async readInstallation(
    installation: Installation,
    clientsPromise: Promise<Clients>,
    subjectToken: string,
  ): Promise<ManagementClusterVersions> {
    const signal = AbortSignal.timeout(INSTALLATION_DEADLINE_MS);
    // A plugin token or discovery failure is this backend's, not the
    // installation's: it rejects, and the read is not kept.
    const clients = await clientsPromise;
    try {
      const get = await this.options.reader.connect(
        installation,
        clients,
        subjectToken,
        signal,
      );
      const version = await get<{ gitVersion: string }>('/version');
      if (!version) {
        throw new ReadFailed(failedStatus(404));
      }
      const kubernetes: ManagementClusterVersionCell = {
        state: 'known',
        version: version.gitVersion,
      };
      // Asked only once the API server answered: an unreachable installation
      // costs one request, not three.
      return {
        kubernetes,
        release: await this.release(installation.name, get),
      };
    } catch (error) {
      // An installation that cannot be reached says so once, in both cells.
      return bothCells(failedCell(error, signal));
    }
  }

  /**
   * The release label of the management cluster's own `Cluster`, read at the
   * CAPI group's preferred version. No CAPI on the installation, no such
   * `Cluster` or no label means no release, not a failure.
   */
  private async release(
    name: string,
    get: InstallationGet,
  ): Promise<ManagementClusterVersionCell> {
    const group = await get<{ preferredVersion: { groupVersion: string } }>(
      `/apis/${CAPI_GROUP}`,
    );
    if (!group) {
      return NO_RELEASE;
    }
    const cluster = await get<{
      metadata?: { labels?: Record<string, string> };
    }>(
      `/apis/${group.preferredVersion.groupVersion}/namespaces/${MANAGEMENT_CLUSTER_NAMESPACE}/clusters/${encodeURIComponent(name)}`,
    );
    const version = cluster?.metadata?.labels?.[Labels.labelReleaseVersion];
    return version ? { state: 'known', version } : NO_RELEASE;
  }
}
