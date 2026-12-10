import {
  classifyToolchainManagerError,
  defaultToolchainsOf,
  grantProviders,
  imageTag,
  isFinalBuildState,
  parseToolchainEntry,
  carryToolchains,
  type Toolchain,
  toolchainEntry,
  toolchainManagerToolName,
  toolchainLabel,
} from './toolchainManager';

describe('toolchainManager', () => {
  it('names the tools as muster exposes them', () => {
    expect(toolchainManagerToolName('list_toolchains')).toBe(
      'x_toolchain-manager_list_toolchains',
    );
  });

  it('names a toolchain as start_session takes it, the version as its image tag', () => {
    expect(imageTag('v0.1.0')).toBe('0.1.0');
    expect(toolchainEntry({ name: 'go', version: 'v0.1.0' })).toBe('go@0.1.0');
    expect(toolchainEntry({ name: 'go', version: '0.1.0' })).toBe('go@0.1.0');
    expect(toolchainEntry({ name: 'node' })).toBe('node');
  });

  it('reads an entry back, latest as no version', () => {
    expect(parseToolchainEntry('go@0.1.0')).toEqual({
      name: 'go',
      version: '0.1.0',
    });
    expect(parseToolchainEntry('node@latest')).toEqual({ name: 'node' });
    expect(parseToolchainEntry(' github ')).toEqual({ name: 'github' });
  });

  it("reads an agent's default toolchains off its annotation", () => {
    expect(defaultToolchainsOf(' go@0.2.0, node ,')).toEqual([
      { name: 'go', version: '0.2.0' },
      { name: 'node' },
    ]);
    expect(defaultToolchainsOf(undefined)).toEqual([]);
  });

  it('says one toolchain with its version, or latest', () => {
    expect(toolchainLabel({ name: 'go', version: 'v0.1.0' })).toBe('go 0.1.0');
    expect(toolchainLabel({ name: 'node' })).toBe('node latest');
  });

  describe('carryToolchains', () => {
    const toolchain = (name: string, versions: string[]): Toolchain => ({
      name,
      source: 'agent-toolchains',
      repository: 'example/agent-toolchains',
      version: versions[0],
      image: `registry.example.com/${name}:${imageTag(versions[0])}`,
      versions,
    });
    const choice = {
      installation: 'meadow',
      picks: [
        { name: 'go', version: '0.1.0' },
        { name: 'node' },
        { name: 'rust' },
      ],
    };
    const fennel = {
      installation: 'fennel',
      supported: true,
      toolchains: [
        toolchain('go', ['v0.2.0']),
        toolchain('node', ['v1.1.0', 'v1.0.0']),
      ],
    };

    it("is the agent's defaults without a choice", () => {
      expect(carryToolchains(undefined, 'meadow', fennel)).toEqual({
        picks: undefined,
        dropped: [],
      });
    });

    it('keeps an explicit none, on any installation', () => {
      const none = { installation: 'meadow', picks: [] };
      expect(carryToolchains(none, 'meadow', undefined).picks).toEqual([]);
      expect(carryToolchains(none, 'fennel', fennel).picks).toEqual([]);
    });

    it('keeps every pick on the installation they were chosen on', () => {
      expect(carryToolchains(choice, 'meadow', fennel)).toEqual({
        picks: choice.picks,
        dropped: [],
      });
    });

    it('drops the names and the versions another installation does not list', () => {
      expect(carryToolchains(choice, 'fennel', fennel)).toEqual({
        picks: [{ name: 'node' }],
        dropped: [{ name: 'go', version: '0.1.0' }, { name: 'rust' }],
      });
    });

    it('keeps a pinned version the other installation lists', () => {
      const pinned = {
        installation: 'meadow',
        picks: [{ name: 'node', version: '1.0.0' }],
      };
      expect(carryToolchains(pinned, 'fennel', fennel)).toEqual({
        picks: [{ name: 'node', version: '1.0.0' }],
        dropped: [],
      });
    });

    it('goes as it is until the other installation has answered', () => {
      for (const offer of [
        undefined,
        { ...fennel, installation: 'tarragon' },
        { ...fennel, supported: undefined },
        { ...fennel, toolchains: undefined },
      ]) {
        expect(carryToolchains(choice, 'fennel', offer)).toEqual({
          picks: choice.picks,
          dropped: [],
        });
      }
    });

    it('names no toolchains where agent-manager mounts none', () => {
      expect(
        carryToolchains(choice, 'fennel', { ...fennel, supported: false }),
      ).toEqual({ picks: undefined, dropped: [] });
    });
  });

  it("turns a grant_required answer into each App's sign-in in muster", () => {
    expect(
      grantProviders({
        status: 'grant_required',
        apps: ['toolchain-manager', 'toolchain-gitlab', 'toolchain-manager'],
        message: 'grant it',
      }),
    ).toEqual([
      {
        name: 'toolchain-manager',
        kind: 'github',
        connected: false,
        signIn: 'core_auth_login app=toolchain-manager',
      },
      {
        name: 'toolchain-gitlab',
        kind: 'github',
        connected: false,
        signIn: 'core_auth_login app=toolchain-gitlab',
      },
    ]);
    expect(grantProviders({ message: '3 toolchains' })).toEqual([]);
    expect(grantProviders(undefined)).toEqual([]);
  });

  it('knows the build states that no longer move', () => {
    expect(isFinalBuildState('published')).toBe(true);
    expect(isFinalBuildState('failed')).toBe(true);
    expect(isFinalBuildState('checking')).toBe(false);
  });

  it("classifies muster's not-connected answers as unavailable", () => {
    const error = classifyToolchainManagerError(
      new Error('x_toolchain-manager_list_toolchains: tool not found'),
    );
    expect(error.name).toBe('ToolchainManagerError');
    expect(error.kind).toBe('unavailable');
    expect(classifyToolchainManagerError(new Error('boom')).kind).toBe(
      'failed',
    );
    expect(
      classifyToolchainManagerError(
        new Error(
          "auth_required: server 'toolchain-manager' requires authentication: it needs your grant of a provider App (github) for this call.",
        ),
      ).kind,
    ).toBe('unavailable');
  });
});
