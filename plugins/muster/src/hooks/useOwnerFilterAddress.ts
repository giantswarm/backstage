import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import type { CatalogFilters } from '@giantswarm/backstage-plugin-ui-react';

import {
  connectorOwnersOfSearch,
  OWNER_FACET_ID,
  PLATFORM_OWNER_KEY,
  withConnectorOwnersSearch,
} from '../lib/connectorOwner';

/**
 * The owners a list's address picks (`?owner=a,b`), for its Owner filter's
 * `initialSelection`, and the same as one string, which changes when they do.
 */
export function useLinkedOwners(): { owners: string[]; key: string } {
  const { search } = useLocation();
  const owners = connectorOwnersOfSearch(search);
  return { owners, key: owners.join(',') };
}

/**
 * Keeps a list's Owner filter and its address in step: a new address (a
 * link, Back) picks its owners, and a pick or a clear goes into the address
 * as a new entry, so Back undoes it. Hand `onSelect` and `onClear` to the
 * filter bar and to the no-match message in place of the filters' own.
 */
export function useOwnerFilterAddress<T>(
  filters: Pick<CatalogFilters<T>, 'select' | 'clear'>,
  linked: { owners: string[]; key: string },
): {
  onSelect: (facetId: string, values: readonly string[]) => void;
  onClear: () => void;
} {
  const { search } = useLocation();
  const navigate = useNavigate();
  const { select, clear } = filters;
  // Re-picked while rendering, so the list never shows the old owners' rows.
  const [ownersFrom, setOwnersFrom] = useState(linked.key);
  if (linked.key !== ownersFrom) {
    setOwnersFrom(linked.key);
    select(OWNER_FACET_ID, linked.owners);
  }
  const writeOwners = useCallback(
    (owners: readonly string[]) => {
      if (owners.join(',') !== linked.key) {
        navigate({ search: withConnectorOwnersSearch(search, owners) });
      }
    },
    [navigate, search, linked.key],
  );
  const onSelect = useCallback(
    (facetId: string, values: readonly string[]) => {
      select(facetId, values);
      if (facetId === OWNER_FACET_ID) {
        writeOwners(values);
      }
    },
    [select, writeOwners],
  );
  const onClear = useCallback(() => {
    clear();
    writeOwners([]);
  }, [clear, writeOwners]);
  return { onSelect, onClear };
}

const isPlatformOwner = (owner: string) => owner === PLATFORM_OWNER_KEY;

/**
 * An organization's namespace is one installation's: when the person
 * switches the installation (or the scope), the address drops the owners it
 * picks that `keeps` does not keep for the new value (by default, all but
 * the platform). Back and Forward restore an address as it was, and a link
 * that brings its own owners keeps them.
 */
export function useOwnersOfInstallation(
  installation: string | undefined,
  keeps: (owner: string) => boolean = isPlatformOwner,
) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const owners = connectorOwnersOfSearch(location.search);
  const ownersKey = owners.join(',');
  const seen = useRef<{ installation: string; ownersKey: string }>();
  // Read when the value changes, as it is then.
  const keepsNow = useRef(keeps);
  keepsNow.current = keeps;
  useEffect(() => {
    if (!installation) {
      return;
    }
    const previous = seen.current;
    seen.current = { installation, ownersKey };
    if (
      !previous ||
      previous.installation === installation ||
      previous.ownersKey !== ownersKey ||
      navigationType === 'POP'
    ) {
      return;
    }
    const kept = owners.filter(owner => keepsNow.current(owner));
    if (kept.length < owners.length) {
      seen.current = { installation, ownersKey: kept.join(',') };
      navigate(
        { search: withConnectorOwnersSearch(location.search, kept) },
        { replace: true },
      );
    }
    // `owners` and the search follow `ownersKey` and the installation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [installation, ownersKey, navigationType, navigate]);
}
