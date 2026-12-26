import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ButtonIcon, Menu, MenuItem, MenuTrigger } from '@backstage/ui';
import MoreVertIcon from '@material-ui/icons/MoreVert';
import VisibilityIcon from '@material-ui/icons/Visibility';
import VisibilityOffIcon from '@material-ui/icons/VisibilityOff';
import { MENU_WIDTH } from '@giantswarm/backstage-plugin-ui-react';

/**
 * The address parameter that shows muster and the platform's own connectors
 * in the Connectors list (`?platform=show`), so the menu beside "Add
 * connector" and the list read one state, and a link can open it so.
 */
export const PLATFORM_CONNECTORS_PARAM = 'platform';
const SHOWN = 'show';

/**
 * Whether the Connectors list shows the platform's own connectors, and the
 * setter, from the address (`PLATFORM_CONNECTORS_PARAM`). Setting it keeps
 * the rest of the query string and replaces the history entry.
 */
export function usePlatformConnectorsShown(): [
  boolean,
  (shown: boolean) => void,
] {
  const [params, setParams] = useSearchParams();
  const shown = params.get(PLATFORM_CONNECTORS_PARAM) === SHOWN;
  const setShown = useCallback(
    (next: boolean) =>
      setParams(
        current => {
          const updated = new URLSearchParams(current);
          if (next) {
            updated.set(PLATFORM_CONNECTORS_PARAM, SHOWN);
          } else {
            updated.delete(PLATFORM_CONNECTORS_PARAM);
          }
          return updated;
        },
        { replace: true },
      ),
    [setParams],
  );
  return [shown, setShown];
}

/**
 * The Connectors tab's menu beside "Add connector": shows or hides muster and
 * the platform's own connectors, which the list leaves out at first. Rarely
 * needed, so out of the way rather than a control above the list.
 */
export function PlatformConnectorsMenu() {
  const [shown, setShown] = usePlatformConnectorsShown();
  return (
    <MenuTrigger>
      <ButtonIcon
        icon={<MoreVertIcon />}
        aria-label="More connector options"
        variant="tertiary"
      />
      <Menu placement="bottom end" maxWidth={MENU_WIDTH}>
        <MenuItem
          iconStart={shown ? <VisibilityOffIcon /> : <VisibilityIcon />}
          onAction={() => setShown(!shown)}
        >
          {shown ? 'Hide platform connectors' : 'Show platform connectors'}
        </MenuItem>
      </Menu>
    </MenuTrigger>
  );
}
