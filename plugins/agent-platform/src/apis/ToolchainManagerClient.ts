import type { MusterApi } from '@giantswarm/backstage-plugin-muster-react';

import {
  TOOLCHAIN_MANAGER_TOOLS,
  ToolchainManagerError,
  classifyToolchainManagerError,
  toolchainManagerToolName,
  type AddSourceInput,
  type AddSourceResult,
  type BuildStatusResult,
  type CreateToolchainResult,
  type DeprecateToolchainInput,
  type DeprecateToolchainResult,
  type PackageSearch,
  type ToolchainDescribeResult,
  type ToolchainList,
  type ToolchainManagerTool,
  type ToolchainAnswer,
  type ToolchainSourceList,
  type WrittenToolchain,
} from '../lib/toolchainManager';
import {
  callManagerTool,
  providerAppGrantsOf,
  type ManagerErrors,
} from '@giantswarm/backstage-plugin-muster-react';

const TOOLCHAIN_MANAGER_ERRORS: ManagerErrors = {
  classify: classifyToolchainManagerError,
  notJSON: message => new ToolchainManagerError('failed', message),
};

/**
 * The toolchain-manager's tools on one installation, called as the signed-in
 * person.
 *
 * The seam is the muster plugin's own client, as for the workspace-manager:
 * `musterApi.callTool()` sends the person's token for the installation's
 * muster, which forwards the person's identity and attaches their grant of
 * the toolchain-manager's GitHub App. No toolchain-manager URL and no proxy
 * route: the portal knows it only as `x_toolchain-manager_<tool>` in muster.
 * Every failure is a {@link ToolchainManagerError}; a `grant_required` answer
 * is data, which the page turns into muster's sign-in. muster answers most
 * calls the person has not granted the App for with its own `auth_required`
 * error instead, naming the Apps: that is read as the same `grant_required`
 * answer.
 */
export class ToolchainManagerClient {
  constructor(
    private readonly musterApi: MusterApi,
    readonly installation: string,
  ) {}

  private async call<T>(
    tool: ToolchainManagerTool,
    args: Record<string, unknown>,
    urlElicitation = false,
  ): Promise<T> {
    try {
      return await callManagerTool<T>(
        this.musterApi,
        this.installation,
        toolchainManagerToolName(tool),
        args,
        TOOLCHAIN_MANAGER_ERRORS,
        urlElicitation ? { urlElicitation: true } : undefined,
      );
    } catch (error) {
      const apps = providerAppGrantsOf(error);
      if (apps) {
        const answer: ToolchainAnswer = {
          status: 'grant_required',
          apps: apps.map(({ app }) => app),
        };
        return answer as T;
      }
      throw error;
    }
  }

  /** The toolchains the installation offers, each with its versions. */
  async listToolchains(): Promise<ToolchainList> {
    const result = await this.call<ToolchainList>(
      TOOLCHAIN_MANAGER_TOOLS.listToolchains,
      {},
    );
    // A manager may leave out an empty `versions` (Go's `omitempty`).
    return {
      ...result,
      toolchains: (result.toolchains ?? []).map(toolchain => ({
        ...toolchain,
        versions: toolchain.versions ?? [],
      })),
    };
  }

  /** One version of a toolchain (the newest without one), as its image declares it. */
  describeToolchain(input: {
    name: string;
    source?: string;
    version?: string;
  }): Promise<ToolchainDescribeResult> {
    return this.call<ToolchainDescribeResult>(
      TOOLCHAIN_MANAGER_TOOLS.describeToolchain,
      { ...input },
    );
  }

  deprecateToolchain(
    input: DeprecateToolchainInput,
  ): Promise<DeprecateToolchainResult> {
    return this.call<DeprecateToolchainResult>(
      TOOLCHAIN_MANAGER_TOOLS.deprecateToolchain,
      { ...input, confirm: true },
      true,
    );
  }

  /**
   * The installation's toolchain sources, configured and added, or the
   * answer's status (a grant to give) with none.
   */
  async listSources(): Promise<ToolchainSourceList> {
    const result = await this.call<Partial<ToolchainSourceList>>(
      TOOLCHAIN_MANAGER_TOOLS.listSources,
      {},
    );
    return { ...result, sources: result.sources ?? [] };
  }

  /** Adds a repository the person maintains as a source. */
  addSource(input: AddSourceInput): Promise<AddSourceResult> {
    return this.call<AddSourceResult>(TOOLCHAIN_MANAGER_TOOLS.addSource, {
      ...input,
    });
  }

  /** A package source's packages whose name contains `query`. */
  async searchPackages(query: string): Promise<PackageSearch> {
    const result = await this.call<Partial<PackageSearch>>(
      TOOLCHAIN_MANAGER_TOOLS.searchPackages,
      { query },
    );
    return {
      ...result,
      source: result.source ?? '',
      branches: result.branches ?? [],
      packages: result.packages ?? [],
    };
  }

  /**
   * A new toolchain's Dockerfile from the picked packages; writes nothing. Or
   * the answer's status (a grant to give) with none.
   */
  addPackages(input: {
    name: string;
    packages: string[];
  }): Promise<WrittenToolchain | ToolchainAnswer> {
    return this.call<WrittenToolchain | ToolchainAnswer>(
      TOOLCHAIN_MANAGER_TOOLS.addPackages,
      { ...input },
    );
  }

  /** Opens the pull request, as the person, that adds the toolchain to a source. */
  createToolchain(input: {
    dockerfile: string;
    name: string;
    source: string;
  }): Promise<CreateToolchainResult> {
    return this.call<CreateToolchainResult>(
      TOOLCHAIN_MANAGER_TOOLS.createToolchain,
      { ...input },
    );
  }

  /** Where the toolchain's pull request is, from its checks to its release. */
  buildStatus(input: {
    name: string;
    source: string;
    pull?: number;
  }): Promise<BuildStatusResult> {
    return this.call<BuildStatusResult>(TOOLCHAIN_MANAGER_TOOLS.buildStatus, {
      ...input,
    });
  }
}
