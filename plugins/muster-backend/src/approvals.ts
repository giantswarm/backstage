import type { LoggerService } from '@backstage/backend-plugin-api';
import {
  callMusterApprovalTool,
  type MusterApprovalRefusal,
  type MusterApprovalViewAnswer,
  type MusterApprovalDecisionAnswer,
  type MusterInstallationConfig,
} from '@giantswarm/backstage-plugin-gs-node';
import { isOnMusterPages, musterPagesBase } from './handoff';

/** The deadline for discovery, the approval operation and session cleanup. */
export const APPROVAL_TIMEOUT_MS = 10_000;

export type ApprovalRefusal = MusterApprovalRefusal;
export type ApprovalViewAnswer = MusterApprovalViewAnswer;
export type ApprovalDecisionAnswer = MusterApprovalDecisionAnswer;

type ApprovalOptions = {
  installation: MusterInstallationConfig;
  id: string;
  token: string;
  workloadToken?: string;
  logger: LoggerService;
  fetchFn?: typeof fetch;
};

/**
 * The approval id of a link to the installation's muster approval page
 * (`<pages>/approvals/<id>`, an alphanumeric id), `undefined` for any other
 * link: another origin, another path, a query or fragment.
 */
export function approvalIdOf(
  url: string,
  installation: Pick<MusterInstallationConfig, 'url' | 'publicUrl'>,
): string | undefined {
  if (!isOnMusterPages(url, installation)) {
    return undefined;
  }
  const parsed = new URL(url);
  if (parsed.search || parsed.hash || parsed.username || parsed.password) {
    return undefined;
  }
  const basePath = new URL(
    musterPagesBase(installation.publicUrl ?? installation.url),
  ).pathname.replace(/\/+$/, '');
  if (basePath && !parsed.pathname.startsWith(`${basePath}/`)) {
    return undefined;
  }
  return /^\/approvals\/([A-Za-z0-9]+)$/.exec(
    parsed.pathname.slice(basePath.length),
  )?.[1];
}

/** Reads the person's pending approval `id` from the installation's muster. */
export async function fetchApproval(
  options: ApprovalOptions,
): Promise<ApprovalViewAnswer> {
  const answer = await callMusterApprovalTool({
    ...options,
    personToken: options.token,
    tool: 'core_approval_get',
    arguments: { id: options.id },
    timeoutMs: APPROVAL_TIMEOUT_MS,
  });
  if ('refusal' in answer) {
    options.logger.info('muster showed no approval', {
      installation: options.installation.name,
      reason: answer.refusal.error,
      status: answer.refusal.status,
    });
  }
  return answer;
}

/** Submits the person's decision, bound to the digest of the displayed view. */
export async function decideApproval(
  options: ApprovalOptions & {
    decision: 'approve' | 'decline';
    digest: string;
  },
): Promise<ApprovalDecisionAnswer> {
  const answer = await callMusterApprovalTool({
    ...options,
    personToken: options.token,
    tool: 'core_approval_decide',
    arguments: {
      id: options.id,
      decision: options.decision,
      digest: options.digest,
    },
    timeoutMs: APPROVAL_TIMEOUT_MS,
  });
  if ('refusal' in answer) {
    options.logger.info('muster did not confirm an approval decision', {
      installation: options.installation.name,
      reason: answer.refusal.error,
      status: answer.refusal.status,
    });
  } else {
    options.logger.info('person decided an approval in the portal', {
      installation: options.installation.name,
      outcome: answer.status,
    });
  }
  return answer;
}
