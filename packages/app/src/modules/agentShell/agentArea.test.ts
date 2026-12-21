import {
  configApiRef,
  featureFlagsApiRef,
  FeatureFlagState,
} from '@backstage/frontend-plugin-api';
import { mockApis, TestApiProvider } from '@backstage/frontend-test-utils';
import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { isAgentArea, usePortals } from './agentArea';
import { AGENT_SHELL_FLAG } from './predicates';
import { PortalFeatureFlags } from './PortalFeatureFlags';

describe('isAgentArea', () => {
  it.each([
    '/',
    '/sessions',
    '/sessions/gazelle/abc',
    '/find',
    '/usage',
    '/usage/cost',
    '/profile',
    '/organizations',
    '/organizations/gazelle/org-acme/payments/models',
    '/customize',
    '/customize/connectors',
    '/customize/agents/gazelle/kagent/sre',
    // The old tree, whose addresses only redirect.
    '/agent-platform',
    '/agent-platform/',
    '/agent-platform/agents/gazelle/kagent/sre',
  ])('counts %s as the agent area', pathname => {
    expect(isAgentArea(pathname)).toBe(true);
  });

  it.each([
    '/clusters',
    '/catalog',
    '/deployments',
    '/settings',
    '/settings/feature-flags',
    '/search',
    // Prefix matches respect path-segment boundaries.
    '/agent-platform-docs',
    '/customized',
    '/sessionsx',
    '/finder',
    '/usages',
    '/profiles',
    '/platform',
    '/platform/clusters',
    '/software',
    '/software/apps',
  ])('keeps %s classic', pathname => {
    expect(isAgentArea(pathname)).toBe(false);
  });

  it.each(['/platform', '/platform/clusters'])(
    'counts %s as the agent area where the Platform section is on',
    pathname => {
      expect(isAgentArea(pathname, { platformSection: true })).toBe(true);
    },
  );

  it('keeps an address that only starts like the Platform section classic', () => {
    expect(isAgentArea('/platforms', { platformSection: true })).toBe(false);
  });

  it.each(['/software', '/software/apps'])(
    'counts %s as the agent area where the Software section is on',
    pathname => {
      expect(isAgentArea(pathname, { softwareSection: true })).toBe(true);
    },
  );

  it('keeps an address that only starts like the Software section classic', () => {
    expect(isAgentArea('/softwares', { softwareSection: true })).toBe(false);
  });

  it('keeps each section to its own setting', () => {
    expect(isAgentArea('/software/apps', { platformSection: true })).toBe(
      false,
    );
    expect(isAgentArea('/platform/clusters', { softwareSection: true })).toBe(
      false,
    );
  });
});

describe('usePortals', () => {
  it('keeps the opt-in this load started with after the settings toggle flips it', () => {
    const config = mockApis.config({ data: {} });
    const inner = mockApis.featureFlags();
    inner.registerFlag({ name: AGENT_SHELL_FLAG, pluginId: 'app' });
    const featureFlags = new PortalFeatureFlags(config, inner);
    const { result, rerender } = renderHook(() => usePortals(), {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(TestApiProvider, {
          apis: [
            [configApiRef, config],
            [featureFlagsApiRef, featureFlags],
          ],
          children,
        }),
    });
    expect(result.current.agentPlatform).toBe(false);

    act(() =>
      featureFlags.save({
        states: { [AGENT_SHELL_FLAG]: FeatureFlagState.Active },
      }),
    );
    rerender();
    expect(featureFlags.isActive(AGENT_SHELL_FLAG)).toBe(true);
    expect(result.current.agentPlatform).toBe(false);
  });
});
