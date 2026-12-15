import { mockServices } from '@backstage/backend-test-utils';
import { JsonObject } from '@backstage/types';
import {
  musterInstallationRequiresAuth,
  resolveMusterInstallations,
} from './musterInstallations';

// The fleet as the portal knows it: installations with a base domain, none of
// which becomes a muster installation without a muster.installations entry.
const FLEET: JsonObject = {
  gs: {
    installations: {
      gazelle: { baseDomain: 'gazelle.example.test', pipeline: 'stable' },
      golem: { baseDomain: 'golem.example.test' },
      wombat: { baseDomain: 'wombat.example.test' },
      snail: { pipeline: 'testing' },
    },
  },
};

function resolve(data: JsonObject) {
  const logger = mockServices.logger.mock();
  const config = mockServices.rootConfig({ data });
  return { ...resolveMusterInstallations(config, logger), logger };
}

describe('resolveMusterInstallations', () => {
  it('derives nothing from gs.installations', () => {
    const { installations, counts } = resolve(FLEET);

    expect(installations.size).toBe(0);
    expect(counts).toEqual({ configured: 0, total: 0 });
  });

  it('targets the configured entries with their fields', () => {
    const { installations, counts } = resolve({
      ...FLEET,
      muster: {
        installations: [
          {
            name: 'golem',
            url: 'https://muster-internal.golem.example.test/mcp',
            headers: { 'X-Portal': 'yes' },
            prometheusServer: 'golem-prometheus',
            authProvider: 'mcp-muster',
          },
          { name: 'lab', url: 'https://muster.lab.example.test/mcp' },
        ],
      },
    });

    expect([...installations.keys()]).toEqual(['golem', 'lab']);
    expect(installations.get('golem')).toEqual({
      name: 'golem',
      url: 'https://muster-internal.golem.example.test/mcp',
      headers: { 'X-Portal': 'yes' },
      prometheusServer: 'golem-prometheus',
      authProvider: 'mcp-muster',
      publicUrl: undefined,
    });
    expect(counts).toEqual({ configured: 2, total: 2 });
  });

  it("keeps a configured entry's publicUrl, where muster serves its pages", () => {
    const { installations } = resolve({
      muster: {
        installations: [
          {
            name: 'wombat',
            url: 'http://muster.muster.svc:8090/mcp',
            publicUrl: 'https://muster.wombat.example.test',
          },
        ],
      },
    });

    expect(installations.get('wombat')?.publicUrl).toBe(
      'https://muster.wombat.example.test',
    );
  });

  it('skips, with a warning, a configured entry without a url, base domain or not', () => {
    const { installations, logger } = resolve({
      ...FLEET,
      muster: { installations: [{ name: 'golem' }] },
    });

    expect(installations.has('golem')).toBe(false);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("Skipping muster installation 'golem'"),
    );
  });

  it('keeps the first of two configured entries with the same name', () => {
    const { installations, logger } = resolve({
      muster: {
        installations: [
          { name: 'lab', url: 'https://first/mcp' },
          { name: 'lab', url: 'https://second/mcp' },
        ],
      },
    });

    expect(installations.get('lab')?.url).toBe('https://first/mcp');
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("Duplicate muster installation 'lab'"),
    );
  });

  it('falls back to the legacy aiChat.mcp entry without muster.installations', () => {
    const { installations, counts } = resolve({
      ...FLEET,
      aiChat: { mcp: [{ name: 'muster', url: 'http://muster/mcp' }] },
    });

    expect([...installations.keys()]).toEqual(['muster']);
    expect(installations.get('muster')).toMatchObject({
      name: 'muster',
      url: 'http://muster/mcp',
    });
    expect(counts).toEqual({ configured: 0, total: 1 });
  });

  it('honours muster.serverName on the legacy path', () => {
    const { installations } = resolve({
      muster: { serverName: 'muster-prod' },
      aiChat: { mcp: [{ name: 'muster-prod', url: 'http://prod/mcp' }] },
    });

    expect([...installations.keys()]).toEqual(['muster-prod']);
  });

  it('ignores the legacy entry once installations are configured', () => {
    const { installations } = resolve({
      muster: {
        installations: [{ name: 'lab', url: 'https://muster.lab/mcp' }],
      },
      aiChat: { mcp: [{ name: 'muster', url: 'http://localhost:8091/mcp' }] },
    });

    expect([...installations.keys()]).toEqual(['lab']);
  });
});

describe('musterInstallationRequiresAuth', () => {
  it('gates an entry with an authProvider only', () => {
    expect(musterInstallationRequiresAuth({ authProvider: 'mcp-muster' })).toBe(
      true,
    );
    expect(musterInstallationRequiresAuth({})).toBe(false);
  });
});
