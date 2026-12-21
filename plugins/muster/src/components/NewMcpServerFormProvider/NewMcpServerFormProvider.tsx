import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  tagsFieldUpdaters,
  type TagsFieldUpdaters,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  isOrganizationServer,
  type MCPServer,
  type MCPServerAuth,
} from '@giantswarm/backstage-plugin-muster-react';
import { toMcpServerDefinition } from '../../lib/gitops';
import {
  authAnswerOf,
  authFieldAvailability,
  clientBindingChanged,
  composeMcpServerDefinition,
  deriveSlug,
  emptyAuthAnswer,
  emptyFormState,
  formStateFromServer,
  hasStoredClientSecret,
  hasUserInput,
  isStoredClientSecret,
  mcpServerAuthProblems,
  mcpServerDetailsProblems,
  mcpServerFieldErrors,
  mergeOntoExisting,
  sigv4Advisories,
  withOperatingRegion,
  withRequestMetaArgument,
  type FieldAvailability,
  type McpServerAuthMode,
  type McpServerDefinition,
  type McpServerFieldErrors,
  type McpServerRequestMetaEntry,
  type McpServerTransport,
  type NewMcpServerFormState,
} from '../../lib/mcpServerDefinition';
import { useEditArgumentSupport, useToolTakesArgument } from '../shared/hooks';
import { useConnectorManagerWrites } from '../../hooks/useConnectorWriter';
import type { ConnectorLocation } from '../../lib/connectorManager';

export type NewMcpServerFormContextValue = TagsFieldUpdaters & {
  state: NewMcpServerFormState;
  setName: (name: string) => void;
  setSlug: (slug: string) => void;
  setDescription: (description: string) => void;
  setInstallation: (installation: string | undefined) => void;
  setConnectorLocation: (
    location: NewMcpServerFormState['connectorLocation'],
  ) => void;
  setUrl: (url: string) => void;
  setTransport: (transport: McpServerTransport) => void;
  setAuthMode: (authMode: McpServerAuthMode) => void;
  setIssuer: (issuer: string) => void;
  setScopes: (scopes: string) => void;
  setAuthorizationEndpoint: (authorizationEndpoint: string) => void;
  setTokenEndpoint: (tokenEndpoint: string) => void;
  /**
   * Picks where the client comes from: a new one typed in (stored by
   * muster) or an existing Secret. The Secret fields start over with the
   * registered server's own answer for that side, or empty: what was typed
   * on the other side is dropped.
   */
  setUseExistingSecret: (useExistingSecret: boolean) => void;
  setClientSecretName: (clientSecretName: string) => void;
  setClientSecretNamespace: (clientSecretNamespace: string) => void;
  setClientIdKey: (clientIdKey: string) => void;
  setClientSecretKey: (clientSecretKey: string) => void;
  setGrantScope: (grantScope: NewMcpServerFormState['grantScope']) => void;
  setRequiredAudiences: (requiredAudiences: string[]) => void;
  setSigv4Region: (region: string) => void;
  setSigv4Service: (service: string) => void;
  setSigv4RoleArn: (roleArn: string) => void;
  setRequestMeta: (requestMeta: McpServerRequestMetaEntry[]) => void;
  /** Sets the request metadata's `AWS_REGION` entry, the sigv4 operating region. */
  setOperatingRegion: (region: string) => void;
  /**
   * The CR name this wizard run edits: the server an Edit started from, or the
   * one the review step's successful create registered. While set, saving is
   * an update to that CR (never a delete-and-recreate) and the technical name
   * is locked — a rename would target a different CR and orphan this one.
   */
  registeredName: string | undefined;
  /**
   * The installation the registered server lives on, set together with
   * {@link registeredName}. The form's installation stays pinned to it: an
   * update must reach this server, not whichever installation the header
   * selector shows by now.
   */
  registeredInstallation: string | undefined;
  /**
   * The namespace of the registered server when it is an organization's,
   * set together with {@link registeredName}. Undefined for muster's own.
   */
  registeredNamespace: string | undefined;
  /**
   * Where connector-manager writes the registered server: the version
   * (`etag`) it was last read or saved at. The next update sends it, so a
   * change made since is refused instead of overwritten.
   */
  registeredEtag: string | undefined;
  /**
   * How this run last wrote the server: `create` after registering it,
   * `update` after saving changes to it. Undefined until the first save.
   */
  lastSave: 'create' | 'update' | undefined;
  /**
   * Whether this run started from a registered server's Edit
   * ({@link startEdit}) rather than from Add. A save is then the person's edit
   * of that server; in an Add run, an update after the create is a correction
   * inside the registration.
   */
  startedFromEdit: boolean;
  /**
   * Epoch-ms of that last save. A server list read before it still shows the
   * server as it was, so the verify step waits for a newer read.
   */
  lastSaveAt: number | undefined;
  /**
   * Records a successful create or update of `definition` — as sent, so
   * without a `displayName` the installation's muster does not take: the
   * server is now registered under its name on the form's installation, and
   * later saves (the verify step's "Edit details" loop) are updates laid over
   * exactly what was saved — not over the server as it was when the edit
   * started. The Name field then shows what the connector is called now: a
   * typed name the save could not keep gives way to the technical name.
   */
  markSaved: (
    definition: McpServerDefinition,
    options?: {
      storedClientCredentials?: boolean;
      namespace?: string;
      etag?: string;
    },
  ) => void;
  /**
   * Whether a save of this run handed muster client credentials to store,
   * so the sign-in step shows them as stored. Muster names the Secret, so
   * the form does not know its name until the server is read again; until
   * then a later save sends no reference, which keeps the stored one.
   */
  storedClientCredentials: boolean;
  /**
   * Whether the form points at another authorization server (issuer or
   * endpoints) than the registered server was last read or saved with. muster
   * binds a stored client to its server, so such a change needs the client
   * entered again.
   */
  authorizationServerChanged: boolean;
  /**
   * Seeds the wizard from an already-registered server, so its "Edit" opens
   * the registration form pre-filled. Saving is then an update to that server
   * that keeps every field the wizard does not model. An unfinished new
   * registration is set aside, and {@link reset} brings it back. `connectorManagerEdit`
   * is where connector-manager writes it: its location, and the version the
   * edit starts from.
   */
  startEdit: (
    server: MCPServer,
    connectorManagerEdit?: {
      location: ConnectorLocation;
      etag: string | undefined;
    },
  ) => void;
  /**
   * Ends this run: back to the registration draft an edit set aside, or to an
   * empty form.
   */
  reset: () => void;
  /**
   * Whether the installation's muster keeps tags, read from the schema of the
   * tool this run writes with. False until it is read: the Tags field is shown,
   * and its problems count, only while true.
   */
  takesTags: boolean;
  /** The edited server's tags as read, for the Tags field; none on create. */
  storedTags: readonly string[];
  /** True when the form has no validation errors. */
  isComplete: boolean;
  /**
   * Human-readable validation problems, in form order. Empty when the form is
   * valid. Drives the Continue/submit-time feedback.
   */
  validationErrors: string[];
  /**
   * Problems in the Details step's fields only. The auth step's deep-link
   * guard checks these — not `validationErrors`, which would bounce a user
   * back to step 1 for an issuer they are typing on the auth step itself.
   */
  detailsErrors: string[];
  /**
   * Every problem by the field that shows it (each field's first), for the
   * per-field feedback of the shell's connector wizard.
   */
  fieldErrors: McpServerFieldErrors;
  /**
   * Which auth fields this state may set, with an explanation for the ones it
   * may not — the CRD's auth mutual exclusions as disabled states.
   */
  authFields: {
    authorizationServer: FieldAvailability;
    requiredAudiences: FieldAvailability;
    sigv4: FieldAvailability;
  };
  /**
   * Non-blocking advisories about the chosen auth mode — a sigv4 server that
   * every rule accepts but that would fail at request time, or worse, answer
   * about the wrong AWS region. Shown alongside the fields, never gating
   * Continue.
   */
  authAdvisories: string[];
  /** The definition passed to muster's validate/create/update tools. */
  definition: McpServerDefinition;
};

const NO_TAGS: readonly string[] = [];

const NewMcpServerFormContext = createContext<
  NewMcpServerFormContextValue | undefined
>(undefined);

/**
 * The registered server a run edits, the form state it reads back as, its
 * `ui.giantswarm.io/display-name` (`undefined` without one) and its tags —
 * what an update leaves alone unless they change.
 */
type EditBase = {
  definition: Record<string, unknown>;
  form: NewMcpServerFormState;
  displayName: string | undefined;
  tags: string[];
};

/** An unfinished registration an edit set aside. */
type Draft = { state: NewMcpServerFormState; slugEdited: boolean };

/** The four Secret fields of a client's Secret reference. */
type SecretFields = Pick<
  NewMcpServerFormState,
  | 'clientSecretName'
  | 'clientSecretNamespace'
  | 'clientIdKey'
  | 'clientSecretKey'
>;

const NO_SECRET_FIELDS: SecretFields = {
  clientSecretName: '',
  clientSecretNamespace: '',
  clientIdKey: '',
  clientSecretKey: '',
};

function secretFieldsOf(form: NewMcpServerFormState): SecretFields {
  return {
    clientSecretName: form.clientSecretName,
    clientSecretNamespace: form.clientSecretNamespace,
    clientIdKey: form.clientIdKey,
    clientSecretKey: form.clientSecretKey,
  };
}

/**
 * Shared form state for the connector registration wizard (connect →
 * sign-in → test), modelled on agent creation's
 * `NewAgentFormProvider`: the steps are sub-routes, so the state and every
 * derived verdict live here rather than in a step.
 *
 * Composition and validation are pure functions in `lib/mcpServerDefinition` —
 * this only holds state and re-derives from it.
 *
 * `initialAuthMode` is the sign-in answer a new registration starts from (the
 * connector wizard leads with Company login). An edit always starts from the registered server's own mode.
 */
export function NewMcpServerFormProvider({
  children,
  initialAuthMode = emptyFormState.authMode,
}: {
  children: ReactNode;
  initialAuthMode?: McpServerAuthMode;
}) {
  // What an untouched new registration holds — the empty form with the
  // provider's starting sign-in answer. Fixed for the provider's lifetime.
  const [initialState] = useState<NewMcpServerFormState>(() =>
    initialAuthMode === emptyFormState.authMode
      ? emptyFormState
      : { ...emptyFormState, authMode: initialAuthMode },
  );
  const [state, setState] = useState<NewMcpServerFormState>(initialState);
  // The technical name auto-derives from the display name until the user edits
  // it by hand (same rule as agent creation).
  const [slugEdited, setSlugEdited] = useState(false);
  const [registeredName, setRegisteredName] = useState<string | undefined>();
  const [registeredInstallation, setRegisteredInstallation] = useState<
    string | undefined
  >();
  const [registeredNamespace, setRegisteredNamespace] = useState<
    string | undefined
  >();
  const [registeredEtag, setRegisteredEtag] = useState<string | undefined>();
  const [lastSave, setLastSave] = useState<'create' | 'update'>();
  const [startedFromEdit, setStartedFromEdit] = useState(false);
  const [lastSaveAt, setLastSaveAt] = useState<number>();
  const [storedClientCredentials, setStoredClientCredentials] = useState(false);
  // The registered server as last read or saved: the base the wizard's
  // definition is laid over, so an update keeps what it cannot show.
  const [base, setBase] = useState<EditBase>();

  // The run-level actions below are stable (the servers page memoizes its
  // header actions on them), so they read the current values from here.
  const latest = useRef({ state, slugEdited, registeredName, base });
  latest.current = { state, slugEdited, registeredName, base };
  const draft = useRef<Draft>();
  // The Existing Secret fields typed before New Secret was chosen, for the
  // way back (the forms skill: hiding a field never clears it). Outside the
  // form state, so it is neither composed nor part of a draft; a save, an
  // edit, a reset or another sign-in mode drops it.
  const existingSecretAside = useRef<SecretFields>();

  const markSaved = useCallback(
    (
      saved: McpServerDefinition,
      options?: {
        storedClientCredentials?: boolean;
        namespace?: string;
        etag?: string;
      },
    ) => {
      const current = latest.current;
      const storedNow = Boolean(options?.storedClientCredentials);
      if (storedNow) {
        setStoredClientCredentials(true);
      } else {
        // muster keeps a stored client only while the server sends to an
        // authorization server and names no Secret of someone else's.
        const savedServer = saved.auth?.authorizationServer;
        const ref = savedServer?.clientCredentialsSecretRef;
        if (
          !savedServer ||
          current.state.useExistingSecret ||
          (ref && !isStoredClientSecret(saved.name, ref.name))
        ) {
          setStoredClientCredentials(false);
        }
      }
      setLastSave(current.registeredName ? 'update' : 'create');
      setLastSaveAt(Date.now());
      setRegisteredName(saved.name);
      setRegisteredInstallation(current.state.installation);
      setRegisteredNamespace(namespace => options?.namespace ?? namespace);
      setRegisteredEtag(options?.etag);
      // A save without `displayName` left the annotation as it was: none after a
      // create, the stored one after an update.
      const displayName =
        saved.displayName === undefined
          ? latest.current.base?.displayName
          : saved.displayName || undefined;
      // Likewise tags: a save without them kept what was there.
      const tags = saved.tags ?? latest.current.base?.tags ?? [];
      const form: NewMcpServerFormState = {
        ...current.state,
        name: displayName ?? saved.name,
        // muster named the new client's Secret; a stored reference read
        // before is the replaced one. Later saves name none, and muster keeps
        // the current client.
        ...(storedNow
          ? {
              clientSecretName: '',
              clientSecretNamespace: '',
              clientIdKey: '',
              clientSecretKey: '',
            }
          : {}),
      };
      existingSecretAside.current = undefined;
      setState(form);
      setBase({ definition: saved, form, displayName, tags });
    },
    [],
  );

  const startEdit = useCallback(
    (
      server: MCPServer,
      connectorManagerEdit?: {
        location: ConnectorLocation;
        etag: string | undefined;
      },
    ) => {
      const current = latest.current;
      // Only a registration in progress is a draft; an edit replaced by another
      // edit has nothing to come back to.
      if (
        !current.registeredName &&
        hasUserInput(current.state, initialState)
      ) {
        draft.current = {
          state: current.state,
          slugEdited: current.slugEdited,
        };
      }
      const organization = connectorManagerEdit?.location.organization;
      const form: NewMcpServerFormState = {
        ...formStateFromServer(server),
        ...(organization !== undefined && {
          connectorLocation: {
            organization,
            ...(connectorManagerEdit?.location.public && {
              public: true as const,
            }),
          },
        }),
      };
      setSlugEdited(true);
      setRegisteredName(server.getName());
      setRegisteredInstallation(server.cluster);
      setRegisteredNamespace(
        isOrganizationServer(server) ? server.getNamespace() : undefined,
      );
      setRegisteredEtag(connectorManagerEdit?.etag);
      setStartedFromEdit(true);
      setLastSave(undefined);
      setLastSaveAt(undefined);
      setStoredClientCredentials(false);
      existingSecretAside.current = undefined;
      setBase({
        definition: toMcpServerDefinition(server),
        form,
        displayName: server.getDisplayNameAnnotation(),
        tags: server.getTags(),
      });
      setState(form);
    },
    // initialState is fixed for the provider's lifetime, so this stays stable.
    [initialState],
  );

  const reset = useCallback(() => {
    const restored = draft.current;
    draft.current = undefined;
    setSlugEdited(restored?.slugEdited ?? false);
    setRegisteredName(undefined);
    setRegisteredInstallation(undefined);
    setRegisteredNamespace(undefined);
    setRegisteredEtag(undefined);
    setStartedFromEdit(false);
    setLastSave(undefined);
    setLastSaveAt(undefined);
    setStoredClientCredentials(false);
    existingSecretAside.current = undefined;
    setBase(undefined);
    setState(restored?.state ?? initialState);
  }, [initialState]);

  const storedTags = base?.tags ?? NO_TAGS;
  const tagUpdaters = useMemo(
    () => tagsFieldUpdaters<NewMcpServerFormState>(setState, storedTags),
    [storedTags],
  );

  // connector-manager writes the spec alone: no tags (an annotation) there,
  // and the request metadata under its own name.
  const managerWrites = useConnectorManagerWrites(
    registeredName ? registeredInstallation : state.installation,
  );
  const musterTakesTags = useToolTakesArgument(
    registeredName ? 'core_mcpserver_update' : 'core_mcpserver_create',
    registeredName ? registeredInstallation : state.installation,
    'tags',
  );
  const takesTags = managerWrites === false && musterTakesTags;
  // An edit sends it through `core_mcpserver_connect` (the one update of an
  // older muster).
  const createTakesRequestMeta = useToolTakesArgument(
    'core_mcpserver_create',
    state.installation,
    'requestMeta',
    { enabled: !registeredName },
  );
  const editTakesRequestMeta = useEditArgumentSupport(
    registeredInstallation,
    'requestMeta',
    { enabled: Boolean(registeredName) },
  );
  let takesRequestMeta = registeredName
    ? editTakesRequestMeta === true
    : createTakesRequestMeta;
  if (managerWrites) {
    takesRequestMeta = true;
  }

  const value = useMemo<NewMcpServerFormContextValue>(() => {
    const detailsProblems = mcpServerDetailsProblems(state, {
      storedTags,
      takesTags,
    });
    const problems = [...detailsProblems, ...mcpServerAuthProblems(state)];
    const detailsErrors = detailsProblems.map(problem => problem.message);
    const validationErrors = problems.map(problem => problem.message);
    const definition = withRequestMetaArgument(
      base
        ? mergeOntoExisting(
            base.definition,
            composeMcpServerDefinition(state, {
              stored: base.displayName,
              tags: base.tags,
            }),
          )
        : composeMcpServerDefinition(state),
      takesRequestMeta,
    );

    return {
      state,
      setName: name =>
        setState(prev => ({
          ...prev,
          name,
          // Once registered the slug is the CR's name and must not drift.
          slug: slugEdited || registeredName ? prev.slug : deriveSlug(name),
        })),
      setSlug: slug => {
        setSlugEdited(true);
        setState(prev => ({ ...prev, slug }));
      },
      setDescription: description =>
        setState(prev => ({ ...prev, description })),
      ...tagUpdaters,
      setInstallation: installation =>
        setState(prev => ({
          ...prev,
          installation,
          connectorLocation: undefined,
        })),
      setConnectorLocation: connectorLocation =>
        setState(prev => ({ ...prev, connectorLocation })),
      setUrl: url => setState(prev => ({ ...prev, url })),
      setTransport: transport => setState(prev => ({ ...prev, transport })),
      // Switching auth mode drops the other mode's fields: they are mutually
      // exclusive in the CRD, so keeping them would let a stale issuer or
      // audience list ride along into the composed definition. Re-picking the
      // current mode (a click on the already-selected card) is no switch and
      // keeps what is filled in; switching back to the registered server's own
      // mode brings its values back rather than an empty answer.
      setAuthMode: authMode => {
        if (latest.current.state.authMode !== authMode) {
          existingSecretAside.current = undefined;
        }
        setState(prev => {
          if (prev.authMode === authMode) {
            return prev;
          }
          const answer =
            base && base.form.authMode === authMode
              ? authAnswerOf(base.form)
              : emptyAuthAnswer;
          return { ...prev, authMode, ...answer };
        });
      },
      setIssuer: issuer => setState(prev => ({ ...prev, issuer })),
      setScopes: scopes => setState(prev => ({ ...prev, scopes })),
      setAuthorizationEndpoint: authorizationEndpoint =>
        setState(prev => ({ ...prev, authorizationEndpoint })),
      setTokenEndpoint: tokenEndpoint =>
        setState(prev => ({ ...prev, tokenEndpoint })),
      // The four Secret fields belong to the chosen side: the Secret named
      // under Existing Secret, or the one muster stored under New Secret. A
      // side opens on the saved server's values where they are its own, and
      // Existing Secret on what was typed into it before New Secret was
      // chosen. Read outside an updater, which may run twice: it moves what
      // was typed aside.
      setUseExistingSecret: useExistingSecret => {
        const prev = latest.current.state;
        if (prev.useExistingSecret === useExistingSecret) {
          return;
        }
        const saved = base?.form;
        const keepsSaved =
          saved &&
          (useExistingSecret
            ? saved.useExistingSecret
            : hasStoredClientSecret(saved));
        const fromSaved = keepsSaved ? secretFieldsOf(saved) : NO_SECRET_FIELDS;
        const next = useExistingSecret
          ? (existingSecretAside.current ?? fromSaved)
          : fromSaved;
        existingSecretAside.current = useExistingSecret
          ? undefined
          : secretFieldsOf(prev);
        setState(current => ({ ...current, useExistingSecret, ...next }));
      },
      setClientSecretName: clientSecretName =>
        setState(prev => ({ ...prev, clientSecretName })),
      setClientSecretNamespace: clientSecretNamespace =>
        setState(prev => ({ ...prev, clientSecretNamespace })),
      setClientIdKey: clientIdKey =>
        setState(prev => ({ ...prev, clientIdKey })),
      setClientSecretKey: clientSecretKey =>
        setState(prev => ({ ...prev, clientSecretKey })),
      setGrantScope: grantScope => setState(prev => ({ ...prev, grantScope })),
      setRequiredAudiences: requiredAudiences =>
        setState(prev => ({ ...prev, requiredAudiences })),
      setSigv4Region: sigv4Region =>
        setState(prev => ({ ...prev, sigv4Region })),
      setSigv4Service: sigv4Service =>
        setState(prev => ({ ...prev, sigv4Service })),
      setSigv4RoleArn: sigv4RoleArn =>
        setState(prev => ({ ...prev, sigv4RoleArn })),
      setRequestMeta: requestMeta =>
        setState(prev => ({ ...prev, requestMeta })),
      setOperatingRegion: region =>
        setState(prev => ({
          ...prev,
          requestMeta: withOperatingRegion(prev.requestMeta, region),
        })),
      registeredName,
      registeredInstallation,
      registeredNamespace,
      registeredEtag,
      lastSave,
      lastSaveAt,
      startedFromEdit,
      markSaved,
      storedClientCredentials,
      authorizationServerChanged: base
        ? clientBindingChanged(
            definition.auth?.authorizationServer,
            (base.definition.auth as MCPServerAuth | undefined)
              ?.authorizationServer,
          )
        : false,
      startEdit,
      reset,
      takesTags,
      storedTags,
      isComplete: validationErrors.length === 0,
      validationErrors,
      detailsErrors,
      fieldErrors: mcpServerFieldErrors(problems),
      authFields: authFieldAvailability(state),
      authAdvisories: sigv4Advisories(state),
      definition,
    };
  }, [
    state,
    slugEdited,
    registeredName,
    registeredInstallation,
    registeredNamespace,
    registeredEtag,
    lastSave,
    lastSaveAt,
    startedFromEdit,
    storedClientCredentials,
    base,
    markSaved,
    startEdit,
    reset,
    tagUpdaters,
    takesTags,
    takesRequestMeta,
    storedTags,
  ]);

  return (
    <NewMcpServerFormContext.Provider value={value}>
      {children}
    </NewMcpServerFormContext.Provider>
  );
}

export function useNewMcpServerForm(): NewMcpServerFormContextValue {
  const ctx = useContext(NewMcpServerFormContext);
  if (!ctx) {
    throw new Error(
      'useNewMcpServerForm must be used within a NewMcpServerFormProvider',
    );
  }
  return ctx;
}
