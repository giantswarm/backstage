import type { InstallationInventoryEntry } from '@giantswarm/backstage-plugin-gs-react';
import {
  type MusterServerAvailability,
  MusterTokenMintError,
  PortalSessionEndedError,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  agentPlatformStatusOf,
  grafanaUrlOf,
  providersOf,
  readFailureReason,
} from './usePlatformEnvironments';

function availability(
  presence: ReturnType<MusterServerAvailability['presenceOf']>,
  {
    failed = false,
    error,
    isUnavailable = false,
  }: { failed?: boolean; error?: Error; isUnavailable?: boolean } = {},
): MusterServerAvailability {
  return {
    presenceOf: () => presence,
    failedOf: () => failed,
    errorOf: () => error,
    isUnavailable,
  } as unknown as MusterServerAvailability;
}

function inventoryEntry(muster: boolean): InstallationInventoryEntry {
  return {
    installation: 'meadow',
    probe: 'answered',
    components: { muster, kagent: true, kserve: false, capi: true },
  } as InstallationInventoryEntry;
}

function httpError(status: number, message = 'refused'): Error {
  return Object.assign(new Error(message), { status });
}

describe('agentPlatformStatusOf', () => {
  it('is available where muster lists agent-manager as the person', () => {
    expect(
      agentPlatformStatusOf('meadow', availability('available'), undefined),
    ).toEqual({ state: 'available' });
  });

  it('is not available where muster answered without agent-manager', () => {
    expect(
      agentPlatformStatusOf('meadow', availability('missing'), undefined),
    ).toEqual({ state: 'notAvailable' });
  });

  it('is not available where the installation runs no muster, whatever muster-backend says', () => {
    expect(
      agentPlatformStatusOf(
        'meadow',
        availability('available'),
        inventoryEntry(false),
      ),
    ).toEqual({ state: 'notAvailable' });
  });

  it('is not available from this portal under a shared identity, or without muster', () => {
    expect(
      agentPlatformStatusOf(
        'meadow',
        availability('sharedIdentity'),
        undefined,
      ),
    ).toEqual({ state: 'notFromPortal' });
    expect(
      agentPlatformStatusOf(
        'meadow',
        availability('unknown', { isUnavailable: true }),
        undefined,
      ),
    ).toEqual({ state: 'notFromPortal' });
  });

  it('is loading while the read has no answer', () => {
    expect(
      agentPlatformStatusOf('meadow', availability('unknown'), undefined),
    ).toEqual({ state: 'loading' });
  });

  it('says why it could not check, the error on hover', () => {
    expect(
      agentPlatformStatusOf(
        'meadow',
        availability('unknown', {
          failed: true,
          error: httpError(503, 'meadow did not answer'),
        }),
        undefined,
      ),
    ).toEqual({
      state: 'unknown',
      reason: 'Not reachable from this portal',
      detail: 'meadow did not answer',
    });
  });
});

describe('readFailureReason', () => {
  it.each([
    [undefined, 'Not reachable from this portal'],
    [Object.assign(new Error('x'), { name: 'RejectedError' }), 'Not signed in'],
    [httpError(401), 'Not signed in'],
    [new PortalSessionEndedError(), 'Not signed in'],
    [
      new MusterTokenMintError('meadow', 'session-expired', 'session gone'),
      'Not signed in',
    ],
    [
      new MusterTokenMintError('meadow', 'mint-failed', 'broker unreachable'),
      'Read failed',
    ],
    [httpError(403), 'Access forbidden'],
    [new Error('the request timed out'), 'Timed out'],
    [httpError(500), 'Read failed'],
  ])('%p reads as %s', (error, reason) => {
    expect(readFailureReason(error)).toBe(reason);
  });
});

describe('providersOf', () => {
  it('names the providers in customer words, each once', () => {
    expect(
      providersOf({
        name: 'meadow',
        providers: ['capa', 'eks', 'capz', 'other'],
      }),
    ).toEqual(['AWS', 'Azure', 'other']);
    expect(providersOf({ name: 'meadow' })).toEqual([]);
  });
});

describe('grafanaUrlOf', () => {
  it('builds grafana.<name>.<baseDomain>, only with a base domain', () => {
    expect(grafanaUrlOf('meadow', 'example.com')).toBe(
      'https://grafana.meadow.example.com',
    );
    expect(grafanaUrlOf('meadow', undefined)).toBeUndefined();
  });
});
