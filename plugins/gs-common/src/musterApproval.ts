/** An argument, change or preset entry of an approval, made visible by muster. */
export type ApprovalValue = {
  key: string;
  label: string;
  value: string;
  type?: string;
};

/** A workflow step of an approval. */
export type ApprovalStepView = {
  id: string;
  label: string;
  tool: string;
  asks?: boolean;
  workflow?: string;
  arguments?: ApprovalValue[];
};

/**
 * Muster's application approval view. Every text an agent or a connector chose
 * has its invisible characters marked (`⟨U+XXXX⟩`); render it as text only.
 */
export type ApprovalView = {
  id: string;
  status: string;
  heading: string;
  message: string;
  tool: { title: string; name: string; exposed?: string; kind: string };
  connector?: { displayName: string; server: string };
  changesData: boolean;
  arguments: ApprovalValue[];
  changes?: Array<{ field: string; old: string; new: string }>;
  preset?: ApprovalValue[];
  steps?: ApprovalStepView[];
  agentSays?: string;
  /**
   * The asking agent. `displayName` is the name people know it by, from the
   * session binding agent-manager sent (absent without one): show it as the
   * name and `namespace/name` as secondary detail.
   */
  agent?: { namespace?: string; name: string; displayName?: string };
  why: { setting: string; source: string };
  actsFor: { name?: string; subject: string; issuer: string };
  callerKind: string;
  /** The asking session's id, truncated. */
  session?: string;
  /** The OAuth client the asking session signed in through. */
  client?: string;
  installation?: string;
  canonicalArguments: string;
  argumentsHash: string;
  expiresAt: string;
  digest: string;
};

/** An approval failure may leave the decision outcome unknown. */
export type ApprovalFailure = {
  /** Application status, or the status of an HTTP or transport failure. */
  status: number;
  /** Muster's refusal code or a local transport/protocol failure reason. */
  error: string;
  message: string;
  /** The recorded outcome when Muster reports an already decided request. */
  decided?: string;
};

export type ApprovalLookup =
  { view: ApprovalView } | { refusal: ApprovalFailure };

export type ApprovalDecisionResult =
  { status: 'approved' | 'declined' } | { refusal: ApprovalFailure };

function hasStringFields(
  value: unknown,
  required: string[],
  optional: string[] = [],
): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return false;
  const record = value as Record<string, unknown>;
  return (
    required.every(key => typeof record[key] === 'string') &&
    optional.every(
      key => record[key] === undefined || typeof record[key] === 'string',
    )
  );
}

function isApprovalValue(value: unknown): value is ApprovalValue {
  return hasStringFields(value, ['key', 'label', 'value'], ['type']);
}

function isApprovalStep(value: unknown): value is ApprovalStepView {
  return (
    hasStringFields(value, ['id', 'label', 'tool'], ['workflow']) &&
    (value.asks === undefined || typeof value.asks === 'boolean') &&
    (value.arguments === undefined ||
      (Array.isArray(value.arguments) &&
        value.arguments.every(isApprovalValue)))
  );
}

/** Validates the application view before any approval detail is rendered. */
export function isApprovalView(value: unknown): value is ApprovalView {
  if (
    !hasStringFields(
      value,
      [
        'id',
        'status',
        'heading',
        'message',
        'callerKind',
        'canonicalArguments',
        'argumentsHash',
        'expiresAt',
        'digest',
      ],
      ['agentSays', 'session', 'client', 'installation'],
    )
  )
    return false;
  return (
    value.id !== '' &&
    value.digest !== '' &&
    value.status !== '' &&
    Number.isFinite(Date.parse(value.expiresAt as string)) &&
    typeof value.changesData === 'boolean' &&
    hasStringFields(value.tool, ['title', 'name', 'kind'], ['exposed']) &&
    hasStringFields(value.why, ['setting', 'source']) &&
    hasStringFields(value.actsFor, ['subject', 'issuer'], ['name']) &&
    Array.isArray(value.arguments) &&
    value.arguments.every(isApprovalValue) &&
    (value.connector === undefined ||
      hasStringFields(value.connector, ['displayName', 'server'])) &&
    (value.agent === undefined ||
      hasStringFields(value.agent, ['name'], ['namespace', 'displayName'])) &&
    (value.changes === undefined ||
      (Array.isArray(value.changes) &&
        value.changes.every(change =>
          hasStringFields(change, ['field', 'old', 'new']),
        ))) &&
    (value.preset === undefined ||
      (Array.isArray(value.preset) && value.preset.every(isApprovalValue))) &&
    (value.steps === undefined ||
      (Array.isArray(value.steps) && value.steps.every(isApprovalStep)))
  );
}
