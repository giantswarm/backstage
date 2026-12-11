import { Button, ButtonIcon, Text } from '@backstage/ui';
import {
  type InstallMethod,
  useInstallApp,
  usePhoneLayout,
} from '@giantswarm/backstage-plugin-ui-react';
import { makeStyles } from '@material-ui/core/styles';
import CloseIcon from '@material-ui/icons/Close';

import { useDismissedHint } from '../../hooks/useDismissedHint';

/** The id the dismissal is stored under (see `useDismissedHint`). */
const HINT_ID = 'installApp';

// The Slack banner's frame (`SlackPromoBanner`), so the two cards on Home
// read as one family.
const useStyles = makeStyles({
  banner: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    padding: 16,
    border: '1px solid var(--agent-shell-rail-item-active-border, #dfe7ec)',
    borderRadius: 16,
    background: 'var(--agent-shell-rail-bg, #f0f7f9)',
  },
  // A 44px target: the banner's only small control, on a phone.
  dismiss: {
    position: 'absolute',
    top: 0,
    right: 0,
    minWidth: 44,
    minHeight: 44,
  },
  // Clear of the dismiss button in the corner.
  title: {
    paddingRight: 28,
  },
  actions: {
    marginTop: 4,
  },
});

function InstallAppBannerContent({
  method,
  install,
}: {
  method: Exclude<InstallMethod, 'none'>;
  install: () => Promise<boolean>;
}) {
  const classes = useStyles();
  const { dismissed, isKnown, dismiss } = useDismissedHint(HINT_ID);

  // Held back until the stored dismissal is known, so a banner the person
  // already closed doesn't flash on every visit.
  if (!isKnown || dismissed) {
    return null;
  }

  return (
    <section className={classes.banner} aria-label="Install the app">
      <ButtonIcon
        className={classes.dismiss}
        variant="tertiary"
        size="small"
        icon={<CloseIcon fontSize="small" />}
        aria-label="Dismiss, and don't show this again"
        onPress={() => {
          dismiss().catch(() => {});
        }}
      />
      <Text as="h2" variant="title-x-small" className={classes.title}>
        Add the portal to your home screen
      </Text>
      <Text as="p" variant="body-medium" color="secondary">
        {method === 'prompt'
          ? 'It opens full screen, like an app, one tap from your sessions.'
          : 'It opens full screen, like an app, one tap from your sessions. Tap Share in the browser, then Add to Home Screen.'}
      </Text>
      {method === 'prompt' && (
        <div className={classes.actions}>
          <Button
            variant="secondary"
            size="small"
            onPress={() => {
              // No dismissal on an accepted install: the prompt is used up,
              // so the banner goes by itself (useInstallApp's method turns
              // 'none'), and the installed app never shows it. Stored, it
              // would stay gone after the app is uninstalled too.
              install().catch(() => {});
            }}
          >
            Install
          </Button>
        </div>
      )}
    </section>
  );
}

/**
 * The new-session home's offer to install the portal as an app, on phones
 * only: Chrome's install prompt behind an Install button (Android), or how
 * to add it from the Share sheet (iOS, which has no prompt). Renders nothing
 * in the installed app, in a browser with no install path (Chrome offers no
 * prompt while the app is installed), at wider widths, and for good, per
 * person, once dismissed with its close button: only that is stored.
 */
export function InstallAppBanner() {
  const isPhone = usePhoneLayout();
  const { method, install } = useInstallApp();

  return isPhone && method !== 'none' ? (
    <InstallAppBannerContent method={method} install={install} />
  ) : null;
}
