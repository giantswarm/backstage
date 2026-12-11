import {
  AuthProviderInfo,
  ConfigApi,
  OAuthRequestApi,
} from '@backstage/core-plugin-api';
import { DiscoveryApiClient } from '../discovery/DiscoveryApiClient';
import { ClusterAccessStatusApi } from '@giantswarm/backstage-plugin-gs-react';
import { SignInConnectorMemory } from './signInConnectorMemory';
import type { ExternalUrlConsentApi } from '@giantswarm/backstage-plugin-ui-react';

export type GSAuthProvidersApiCreateOptions = {
  discoveryApi: DiscoveryApiClient;
  environment?: string;
  provider?: AuthProviderInfo;
  configApi?: ConfigApi;
  oauthRequestApi: OAuthRequestApi;
  /** Asks the person before a server-provided address is opened. */
  externalUrlConsentApi: ExternalUrlConsentApi;
  defaultScopes?: string[];
  /**
   * Store that records per-cluster access outcomes (success / degraded /
   * session-expired) for the sidebar status element. Optional so tests and
   * non-broker setups can omit it.
   */
  clusterAccessStatusApi?: ClusterAccessStatusApi;
  /**
   * Where this browser remembers the Dex connector of a sign-in through the
   * fallback card, so the main provider's silent re-logins reuse it. Defaults
   * to localStorage; tests pass their own.
   */
  signInConnectorMemory?: SignInConnectorMemory;
  /**
   * Whether a person started what runs now. Only then may a broker-backed
   * cluster-token mint open the main sign-in; a background read without a
   * session fails as session-expired. Defaults to the page's user activation.
   */
  hasUserGesture?: () => boolean;
};
