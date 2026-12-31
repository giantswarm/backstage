import { useCallback } from 'react';
import { useReplaceSearchParams } from '@giantswarm/backstage-plugin-ui-react';
import {
  ALL_INSTALLATIONS,
  INSTALLATION_SCOPE_SEARCH_PARAM,
  type InstallationScope,
} from './installationScopeStore';

/**
 * Writes a scope into the URL's `?installation=`: a pinned installation is
 * set, `'all'` removes the parameter. The navigation replaces the entry and
 * keeps the router state (see `useReplaceSearchParams`).
 */
export function useWriteScopeParam(): (scope: InstallationScope) => void {
  const replaceSearchParams = useReplaceSearchParams();

  return useCallback(
    (scope: InstallationScope) => {
      replaceSearchParams(previous => {
        const next = new URLSearchParams(previous);
        if (scope === ALL_INSTALLATIONS) {
          next.delete(INSTALLATION_SCOPE_SEARCH_PARAM);
        } else {
          next.set(INSTALLATION_SCOPE_SEARCH_PARAM, scope);
        }
        return next;
      });
    },
    [replaceSearchParams],
  );
}
