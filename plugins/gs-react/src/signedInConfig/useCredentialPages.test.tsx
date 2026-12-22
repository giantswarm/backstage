import { ConfigReader } from '@backstage/config';
import { act, renderHook } from '@testing-library/react';
import {
  __resetSignedInConfigForTests,
  setSignedInConfig,
} from './signedInConfig';
import { credentialPagesOf, useCredentialPages } from './useCredentialPages';

describe('credentialPagesOf', () => {
  it('names each installation credential-api origin, sorted by installation', () => {
    const config = new ConfigReader({
      gs: {
        installations: {
          graveler: {
            agentPlatform: {
              credentialApi: { origin: 'https://credentials.graveler.example' },
            },
          },
          gazelle: {
            agentPlatform: {
              credentialApi: { origin: 'https://credentials.gazelle.example' },
            },
          },
          glean: { baseDomain: 'glean.example' },
        },
      },
    });

    expect(credentialPagesOf(config)).toEqual([
      {
        installation: 'gazelle',
        origin: 'https://credentials.gazelle.example',
      },
      {
        installation: 'graveler',
        origin: 'https://credentials.graveler.example',
      },
    ]);
  });

  it('is empty without a config or installations', () => {
    expect(credentialPagesOf(undefined)).toEqual([]);
    expect(credentialPagesOf(new ConfigReader({ gs: {} }))).toEqual([]);
  });
});

describe('useCredentialPages', () => {
  beforeEach(() => {
    __resetSignedInConfigForTests();
  });

  it('follows the signed-in config', () => {
    const { result } = renderHook(() => useCredentialPages());
    expect(result.current).toEqual([]);

    act(() => {
      setSignedInConfig(
        new ConfigReader({
          gs: {
            installations: {
              graveler: {
                agentPlatform: {
                  credentialApi: {
                    origin: 'https://credentials.graveler.example',
                  },
                },
              },
            },
          },
        }),
      );
    });

    expect(result.current).toEqual([
      {
        installation: 'graveler',
        origin: 'https://credentials.graveler.example',
      },
    ]);
  });
});
