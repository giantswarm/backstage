import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
} from 'react';
import type { MoreActionsMenuItem } from '@giantswarm/backstage-plugin-ui-react';

/**
 * An item a `menuItems` attachment of `sub-page:muster/mcp-servers` adds to
 * the connector page's "More actions" menu: an action, never a link.
 */
export type ConnectorPageMenuItem = Pick<
  MoreActionsMenuItem,
  'id' | 'label' | 'isDisabled' | 'disabledReason'
> & { onAction: () => void };

type Contribute = (items: MoreActionsMenuItem[]) => void;

const ConnectorPageMenuContext = createContext<Contribute | undefined>(
  undefined,
);

/** Takes the items the page's `menuItems` attachment contributes. */
export function ConnectorPageMenuProvider({
  contribute,
  children,
}: {
  contribute: Contribute;
  children: ReactNode;
}) {
  return (
    <ConnectorPageMenuContext.Provider value={contribute}>
      {children}
    </ConnectorPageMenuContext.Provider>
  );
}

/**
 * Adds `items` to the "More actions" menu of the connector page the calling
 * attachment renders on, while it is mounted; nothing outside that page.
 * Each item runs its latest `onAction`; the menu changes only when an item's
 * id, label or disabled state does.
 */
export function useConnectorPageMenuItems(
  items: readonly ConnectorPageMenuItem[],
): void {
  const contribute = useContext(ConnectorPageMenuContext);
  const latest = useRef(items);
  latest.current = items;
  const shape = JSON.stringify(
    items.map(({ id, label, isDisabled, disabledReason }) => [
      id,
      label,
      isDisabled ?? false,
      disabledReason ?? '',
    ]),
  );
  useEffect(() => {
    if (!contribute) {
      return undefined;
    }
    contribute(
      (JSON.parse(shape) as [string, string, boolean, string][]).map(
        ([id, label, isDisabled, disabledReason]) => ({
          id,
          label,
          ...(isDisabled ? { isDisabled } : {}),
          ...(disabledReason ? { disabledReason } : {}),
          onAction: () =>
            latest.current.find(item => item.id === id)?.onAction(),
        }),
      ),
    );
    return () => contribute([]);
  }, [contribute, shape]);
}
