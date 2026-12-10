import { makeStyles, Theme } from '@material-ui/core';
import { Button, Text } from '@backstage/ui';
import {
  DisabledAction,
  NewTabLabel,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  ServerSignInState,
  SignedIn,
  SignInNoun,
  useServerSignIn,
} from '../../hooks/useServerSignIn';
import { useConnectorLabel } from '../../hooks/useConnectorLabels';

/**
 * The gate reason for a deactivated server (`spec.suspended`): muster keeps it
 * disconnected, so a sign-in could at best produce a session that looks
 * connected on a server that is not. The portal withholds the button on its own
 * knowledge of the CR rather than relying on muster's refusal text.
 */
export function deactivatedSignInGate(noun: SignInNoun = 'server'): string {
  return `Deactivated ${noun}s cannot be signed in to; activate the ${noun} first.`;
}

const useStyles = makeStyles((theme: Theme) => ({
  root: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.spacing(1),
  },
  // ServerAuthActions renders inside the servers page's action row, itself a
  // wrapping flex. Dissolving this wrapper keeps the short affordances inline
  // with the lifecycle buttons while the long texts (fullRow) wrap to their
  // own line -- as a nested flex item the whole cluster would grow wide and
  // jumble the row instead.
  inActionRow: {
    display: 'contents',
  },
  // Explanatory sentences are far wider than any button: give them the full
  // row rather than letting them squeeze between the buttons. `order` moves
  // them after every default-order sibling, so in the action row they wrap
  // below the buttons instead of pushing them onto a following line.
  fullRow: {
    flexBasis: '100%',
    minWidth: 0,
    order: 1,
  },
  name: {
    fontFamily: theme.typography.fontFamily,
    fontSize: '0.8125rem',
  },
}));

/**
 * Muster's feedback for the last auth action. Rendered after the affordance,
 * never instead of it: a specific refusal (rate limit, issuer discovery) or a
 * confirmation must not swap out the action the user would take next.
 */
function Messages({ state }: { state: ServerSignInState }) {
  const classes = useStyles();
  const { error, note } = state;
  if (!error && !note) {
    return null;
  }
  return (
    <>
      {note ? (
        <Text
          variant="body-small"
          color="secondary"
          className={classes.fullRow}
        >
          {note}
        </Text>
      ) : null}
      {error ? (
        <Text variant="body-small" color="danger" className={classes.fullRow}>
          {error}
        </Text>
      ) : null}
    </>
  );
}

/**
 * The state a list shows for an SSO server that refused the person's sign-in:
 * not a sign-in state, since there is nothing to sign in to.
 */
export const SSO_REFUSED_STATUS = {
  label: 'Cannot connect',
  tone: 'danger',
} as const;

/**
 * Why an SSO server that refused the person's sign-in cannot be fixed by
 * them: it takes the portal sign-in, which it did not accept, so only its
 * trusted audiences can change that.
 */
export function ssoRefusedText(serverName: string, noun: SignInNoun): string {
  return `${serverName} uses your portal sign-in, so there is nothing to sign in to. It did not accept that sign-in, so you and your agents cannot use its tools yet. An administrator needs to add the portal sign-in's audience to the ${noun}'s trusted audiences.`;
}

/**
 * Why an SSO-managed server (token forwarding/exchange) has no sign-in: its
 * connection comes from muster's own session, so there is nothing for the
 * user to sign in to (and muster refuses a manual logout).
 */
function ssoExplanationText(
  serverName: string,
  state: ServerSignInState,
  noun: SignInNoun,
): string {
  return state.isSsoRefused
    ? ssoRefusedText(serverName, noun)
    : `${serverName} authenticates through SSO from Muster's own session, so there is nothing to sign in to here.`;
}

/** What a row says while the sign-in page is open somewhere. */
export const WAITING_FOR_SIGN_IN = 'Waiting for you to finish signing in…';

/** A word on how muster identifies itself to the authorization server. */
export type ClientIdNote = { text: string; color: 'warning' | 'secondary' };

/**
 * What the challenge's client identity means for the sign-in (muster#1083),
 * where it deserves a word. Only the fallbacks are warnings -- they are the
 * cases where the AS may reject the sign-in as an unregistered client. DCR
 * gets a quiet note because the consent screen will show an auto-registered
 * client rather than a pre-provisioned one, which can otherwise look
 * suspicious.
 */
function clientIdMethodNote(
  clientIdMethod: ServerSignInState['clientIdMethod'],
  noun: SignInNoun,
): ClientIdNote | undefined {
  switch (clientIdMethod) {
    case 'cimd-fallback':
      return {
        color: 'warning',
        text: `This ${noun}'s authorization server advertises neither support for Muster's client identity (CIMD) nor automatic client registration — the sign-in may be rejected as an unregistered client.`,
      };
    // muster#1086: distinct from cimd-fallback — the AS does offer client
    // registration but rejected muster's request (its actual rejection is in
    // muster's challenge message and logs).
    case 'dcr-failed':
      return {
        color: 'warning',
        text: `This ${noun}'s authorization server rejected Muster's automatic client registration — the sign-in may be rejected as an unregistered client.`,
      };
    case 'dcr':
      return {
        color: 'secondary',
        text: `Muster registered itself with this ${noun}'s authorization server automatically (Dynamic Client Registration).`,
      };
    default:
      return undefined;
  }
}

/**
 * SSO-managed servers (token forwarding/exchange) get an explanation instead
 * of a button: their connection comes from muster's own session, so there is
 * nothing for the user to sign in to (and muster refuses a manual logout).
 */
function SsoExplanation({ text }: { text: string }) {
  const classes = useStyles();
  return (
    <Text
      as="p"
      variant="body-small"
      color="secondary"
      className={classes.fullRow}
    >
      {text}
    </Text>
  );
}

/**
 * The state a list shows for a server whose sign-in cannot pass for this
 * session ({@link AuthActionParts} `refused`).
 */
export const SIGN_IN_REFUSED_STATUS = {
  label: 'Cannot sign in',
  tone: 'danger',
} as const;

/** muster's reason a sign-in cannot pass, shown as it says it. */
function SignInRefusal({ reason }: { reason: string }) {
  const classes = useStyles();
  return (
    <Text
      as="p"
      variant="body-small"
      color="danger"
      className={classes.fullRow}
    >
      {reason}
    </Text>
  );
}

/**
 * The wait of a sign-in this tab started, or `undefined` when there is none:
 * what the flow says beside its way back into the sign-in page.
 */
export type SignInWait = { clientIdNote?: ClientIdNote };

function signInWait(
  state: ServerSignInState,
  noun: SignInNoun,
): SignInWait | undefined {
  if (!state.isWaiting) {
    return undefined;
  }
  const clientIdNote = clientIdMethodNote(state.clientIdMethod, noun);
  return clientIdNote ? { clientIdNote } : {};
}

/**
 * What {@link ServerAuthActions} shows for a server, decided once, so every
 * layout of it (inline sentences, or a status with a tooltip) follows the
 * same rules:
 *
 * - `sso`: an SSO-managed server (token forwarding/exchange) that refused the
 *   person's sign-in: an explanation, no button.
 *   It never waits on a sign-in, since there is nothing to sign in to.
 * - `refused`: muster reports that a sign-in cannot pass for this session
 *   (`ServerSignInState.signInRefusal`): its reason, no button and no link.
 * - `sign-in`: muster reports a sign-in is needed, or one this tab started is
 *   outstanding. `gate` withholds it with a reason; `wait` is the outstanding
 *   flow.
 * - `sign-out`: a per-user OAuth server that is connected.
 * - `none`: nothing asks anything of the person.
 */
export type AuthActionParts =
  | { kind: 'none' }
  | { kind: 'sso'; explanation: string }
  | { kind: 'refused'; reason: string }
  | { kind: 'sign-in'; gate?: string; wait?: SignInWait }
  | { kind: 'sign-out' };

export function authActionParts(
  serverName: string,
  state: ServerSignInState,
  options: {
    noun: SignInNoun;
    oauthConfigured?: boolean;
    signInGate?: string;
    /**
     * Offer the sign-in (or the SSO explanation) whatever muster reports, for
     * a surface that already knows the server is auth-gated
     * ({@link ServerSignIn}).
     */
    alwaysOffer?: boolean;
  },
): AuthActionParts {
  const { noun, oauthConfigured, signInGate, alwaysOffer } = options;
  if (state.isSsoManaged) {
    // A refused sign-in names a concrete misconfiguration; a healthy, pending
    // or not yet connected SSO server asks nothing of the person, and a
    // failure muster recorded for another of their sessions is not this
    // session's (`isSsoRefused`).
    return alwaysOffer || state.isSsoRefused
      ? {
          kind: 'sso',
          explanation: ssoExplanationText(serverName, state, noun),
        }
      : { kind: 'none' };
  }
  if (state.signInRefusal) {
    return { kind: 'refused', reason: state.signInRefusal };
  }
  // `isWaiting` keeps the row alive while a sign-in this tab started is
  // outstanding, whatever the polled status currently claims -- and whether or
  // not the URL muster issued for it is still on offer.
  if (alwaysOffer || state.needsLogin || state.isWaiting) {
    if (signInGate) {
      return { kind: 'sign-in', gate: signInGate };
    }
    const wait = signInWait(state, noun);
    return wait ? { kind: 'sign-in', wait } : { kind: 'sign-in' };
  }
  if (oauthConfigured && state.isConnected) {
    return { kind: 'sign-out' };
  }
  return { kind: 'none' };
}

/**
 * The sign-in affordance: a button that asks muster for a sign-in URL
 * (`core_auth_login`) and opens it directly in a new tab -- completing the
 * flow there connects the server for this muster session and the surrounding
 * content unblocks on its own (see {@link useServerSignIn}). While the flow is
 * outstanding this renders the wait, with a way back into the sign-in page:
 *
 * - Tab already open (closed it, lost it behind others): a quiet "Reopen"
 *   button that asks muster for a FRESH challenge. Not a link to the URL
 *   muster issued earlier -- the state behind that expires after 10 minutes,
 *   well inside the wait, and a reopened stale URL lands on "Authentication
 *   session expired" (observed live, four clicks in a row).
 * - Popup blocked: the URL itself is the only way in, so it is a prominent
 *   link -- for as long as muster honours it. Once the hook withdraws it, the
 *   link gives way to a button requesting a fresh URL (which, with popups
 *   still blocked, renders as a fresh link).
 */
export function SignInFlow({
  state,
  wait,
  prominent,
  compact,
}: {
  state: ServerSignInState;
  /** The outstanding sign-in, as {@link authActionParts} decided it. */
  wait?: SignInWait;
  /**
   * Primary styling. On the MCP servers page the sign-in is the single action
   * an auth-gated server needs, so it outranks the secondary lifecycle
   * buttons sharing its row.
   */
  prominent?: boolean;
  /**
   * The buttons alone, for a status cell: the wait and the notes are said by
   * the status beside them (`SignInStatusText`).
   */
  compact?: boolean;
}) {
  const classes = useStyles();
  const { authUrl, isPending, signIn, openSignInPage, signInTabOpened } = state;

  if (!wait) {
    return (
      <Button
        variant={prominent ? 'primary' : 'secondary'}
        size="small"
        isPending={isPending}
        onClick={signIn}
      >
        {isPending ? 'Signing in…' : 'Sign in'}
      </Button>
    );
  }

  const waiting = compact ? null : (
    <Text variant="body-small" color="secondary">
      {WAITING_FOR_SIGN_IN}
    </Text>
  );

  let wayIn;
  if (signInTabOpened) {
    wayIn = (
      <>
        {waiting}
        <Button
          variant="tertiary"
          size="small"
          isPending={isPending}
          onClick={signIn}
        >
          {isPending ? 'Reopening…' : 'Reopen sign-in page'}
        </Button>
      </>
    );
  } else if (authUrl) {
    wayIn = (
      <>
        <Button
          variant={prominent ? 'primary' : 'secondary'}
          size="small"
          onPress={openSignInPage}
        >
          <NewTabLabel>Open sign-in page</NewTabLabel>
        </Button>
        {waiting}
      </>
    );
  } else {
    wayIn = (
      <>
        <Button
          variant={prominent ? 'primary' : 'secondary'}
          size="small"
          isPending={isPending}
          onClick={signIn}
        >
          {isPending ? (
            'Opening…'
          ) : (
            <NewTabLabel>Open sign-in page</NewTabLabel>
          )}
        </Button>
        {waiting}
      </>
    );
  }

  const clientIdNote = compact ? undefined : wait.clientIdNote;
  return (
    <>
      {wayIn}
      {clientIdNote ? (
        <Text
          variant="body-small"
          color={clientIdNote.color}
          className={classes.fullRow}
        >
          {clientIdNote.text}
        </Text>
      ) : null}
    </>
  );
}

/**
 * The sign-in affordance disabled with the reason, for a server the portal
 * knows a sign-in cannot help right now. Kept in place rather than dropped so
 * the row still says where the sign-in went -- the same shape as the gated
 * Reconnect in the lifecycle row.
 */
export function GatedSignIn({ reason }: { reason: string }) {
  return (
    <DisabledAction reason={reason}>
      {describedBy => (
        <Button
          variant="primary"
          size="small"
          isDisabled
          aria-describedby={describedBy}
        >
          Sign in
        </Button>
      )}
    </DisabledAction>
  );
}

export interface ServerSignInProps {
  /** The muster server name, as reported by `list_tools` / `auth://status`. */
  serverName: string;
  /**
   * What the sentences call the server for people (its display name); by
   * default the name muster-backend reads for everyone
   * (`useConnectorLabel`), the server name until it is known.
   */
  displayName?: string;
  installation?: string;
  /**
   * Show the display name next to the action, with the server's own name
   * where it differs (a list of several servers, the members of one family
   * among them).
   */
  showName?: boolean;
  /**
   * What the copy calls the server: "server" by default (the muster plugin's
   * own MCP servers page), "connector" wherever people meet it as one (the
   * agent platform, the sign-in dialog, Bot PRs).
   */
  noun?: SignInNoun;
  /**
   * Called once the person is signed in to the server: a sign-in that lands,
   * here or in another tab, or a click that finds it connected already (see
   * `UseServerSignInOptions.onSignedIn`). For a surface that shows the
   * sign-in in place of a refused call, to clear the refusal and run it
   * again.
   */
  onSignedIn?: (signedIn: SignedIn) => void;
}

/**
 * The always-rendered "Sign in" affordance for one OAuth-protected aggregated
 * MCP server, for surfaces that already know the server is auth-gated (the
 * new-server verify page). The MCP servers page
 * instead renders {@link ServerAuthActions}, which gates itself on
 * `auth://status` and adds the sign-out affordance.
 *
 * SSO-managed servers get an explanation instead of a button: a status like
 * `failed`/`sso_pending` would otherwise leave the surrounding alert claiming
 * a server needs authentication with no name, action, or reason shown.
 */
export function ServerSignIn({
  serverName,
  displayName,
  installation,
  showName,
  noun = 'server',
  onSignedIn,
}: ServerSignInProps) {
  const classes = useStyles();
  // Read only where the caller names no display name of its own.
  const known = useConnectorLabel(installation, serverName, {
    enabled: displayName === undefined,
  });
  const label = displayName ?? known;
  const state = useServerSignIn(serverName, installation, {
    noun,
    onSignedIn,
    displayName: label,
  });
  const parts = authActionParts(label, state, {
    noun,
    alwaysOffer: true,
  });

  if (parts.kind === 'sso') {
    return (
      <div className={classes.root}>
        <SsoExplanation text={parts.explanation} />
        {/* Rendered under the paragraph, not instead of it: a specific refusal
            (rate limit, issuer discovery) must not be swapped for the generic
            SSO explanation. */}
        <Messages state={state} />
      </div>
    );
  }

  if (parts.kind === 'refused') {
    return (
      <div className={classes.root}>
        <SignInRefusal reason={parts.reason} />
      </div>
    );
  }

  return (
    <div className={classes.root}>
      {showName ? (
        <span className={classes.name}>
          {label}
          {/* A display name may be shared, by the members of one family: the
              server's own name keeps the rows of a list apart. */}
          {label !== serverName ? (
            <>
              {' '}
              <code>{serverName}</code>
            </>
          ) : null}
        </span>
      ) : null}
      <SignInFlow
        state={state}
        wait={parts.kind === 'sign-in' ? parts.wait : undefined}
      />
      <Messages state={state} />
    </div>
  );
}

export interface ServerAuthActionsProps {
  /** The muster server name, as reported by `auth://status`. */
  serverName: string;
  /**
   * What the sentences call the server for people (its display name); the
   * server name by default.
   */
  displayName?: string;
  installation?: string;
  /** Show the server name next to the action (per-instance lists). */
  showName?: boolean;
  /**
   * Whether the server's CR declares per-user OAuth (`spec.auth.type ===
   * 'oauth'`). `auth://status` reports a no-auth server as `connected` too, so
   * the status alone cannot say whether a connection is a user sign-in that
   * can be undone -- this is the extra signal that gates "Sign out".
   */
  oauthConfigured?: boolean;
  /**
   * Why the sign-in is withheld right now, when it is. With a reason set, a
   * server muster reports as needing a sign-in gets a disabled "Sign in" that
   * explains itself instead of the live flow; "Sign out" is unaffected, since
   * revoking a stale grant is exactly what a gated server may still need.
   */
  signInGate?: string;
  /** What the copy calls the server: main's "server" by default. */
  noun?: SignInNoun;
}

/**
 * The session-auth actions for one server on the MCP servers page, rendered in
 * the bottom action row next to the lifecycle/CRUD buttons: a prominent "Sign
 * in" while muster reports the server as needing one (or a sign-in from this
 * tab is outstanding), and "Sign out" (muster's `core_auth_logout`) while a
 * per-user OAuth server is connected. Renders nothing for a server whose state
 * asks nothing of the user, so the connected majority stays quiet -- with one
 * exception: an SSO-managed server whose automatic connection failed renders
 * the diagnosis, because this page is where an operator would look for it.
 */
export function ServerAuthActions({
  serverName,
  displayName,
  installation,
  showName,
  oauthConfigured,
  signInGate,
  noun = 'server',
}: ServerAuthActionsProps) {
  const classes = useStyles();
  const state = useServerSignIn(serverName, installation, {
    noun,
    displayName: displayName ?? serverName,
  });
  const parts = authActionParts(displayName ?? serverName, state, {
    noun,
    oauthConfigured,
    signInGate,
  });
  const name = showName ? (
    <code className={classes.name}>{serverName}</code>
  ) : null;

  switch (parts.kind) {
    case 'sso':
      return (
        <div className={classes.inActionRow}>
          <SsoExplanation text={parts.explanation} />
          <Messages state={state} />
        </div>
      );
    case 'refused':
      return (
        <div className={classes.inActionRow}>
          {name}
          <SignInRefusal reason={parts.reason} />
        </div>
      );
    case 'sign-in':
      return (
        <div className={classes.inActionRow}>
          {name}
          {parts.gate ? (
            <GatedSignIn reason={parts.gate} />
          ) : (
            <SignInFlow state={state} wait={parts.wait} prominent />
          )}
          <Messages state={state} />
        </div>
      );
    case 'sign-out':
      return (
        <div className={classes.inActionRow}>
          {name}
          <Button
            variant="secondary"
            size="small"
            isPending={state.isSigningOut}
            onClick={state.signOut}
          >
            {state.isSigningOut ? 'Signing out…' : 'Sign out'}
          </Button>
          <Messages state={state} />
        </div>
      );
    default:
      // Idle deliberately ignores `error`/`note`: they are the answer to a
      // click, which by definition happened on a row that was already
      // visible, so letting them defeat the gate would pin an unrelated row
      // open (they also do not survive a remount, unlike the pending entry).
      return null;
  }
}
