import {
  MUSTER_INPUT_REQUIRED_STATUS,
  type MusterElicitationAction,
  type MusterInputAnswer,
  type MusterUrlElicitation,
  musterServerOfTool,
} from '@giantswarm/backstage-plugin-gs-common';
import type { ExternalUrlConsentApi } from '@giantswarm/backstage-plugin-ui-react';

import type { MusterCallOptions } from './types';

/**
 * Whether a link is to one of muster's approval pages, `/approvals/<id>`
 * (contract-muster-approval.md §5) under any base path. Only the path is
 * read: the page that shows it inline reads the request through
 * muster-backend (`getApproval`), which refuses a link that is not the
 * installation's muster's, and the consent dialog takes it then.
 */
export function isMusterApprovalPage(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      /\/approvals\/[A-Za-z0-9]+$/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

/**
 * muster answered a tool call with URL elicitations (MCP 2026-07-28
 * `input_required`): the tool has not run. For a call that declares URL
 * elicitation {@link MusterApiClient} puts them to the person and sends the
 * call again; this reaches a caller only when it could not (no consent dialog
 * in the app, or muster kept asking).
 */
export class MusterInputRequiredError extends Error {
  override readonly name = 'MusterInputRequiredError';
  readonly status = MUSTER_INPUT_REQUIRED_STATUS;

  constructor(
    message: string,
    readonly elicitations: MusterUrlElicitation[],
    readonly requestState: string | undefined,
  ) {
    super(message);
  }
}

/**
 * A call that waits for its page (`waitForPage`) ended because the person
 * answered its page `decline` or `cancel` (MCP 2026-07-28): the server's own
 * answer to that retry is `cause`, written for a model rather than a person.
 */
export class MusterInputNotAcceptedError extends Error {
  override readonly name = 'MusterInputNotAcceptedError';

  constructor(
    readonly action: Exclude<MusterElicitationAction, 'accept'>,
    options?: { cause?: unknown },
  ) {
    super(`The page was answered ${action}; the tool did not finish.`, options);
  }
}

/** The action every elicitation of `input` was answered with, if one and not `accept`. */
export function notAcceptedAction(
  input: MusterInputAnswer | undefined,
): Exclude<MusterElicitationAction, 'accept'> | undefined {
  const actions = new Set(
    Object.values(input?.inputResponses ?? {}).map(({ action }) => action),
  );
  if (actions.size === 0 || actions.has('accept')) {
    return undefined;
  }
  return actions.has('decline') ? 'decline' : 'cancel';
}

/**
 * Puts the URL elicitations of one person's action -- a call they started
 * with a click, and its retries -- to them through the portal's consent
 * dialog, one after another, and answers each with their choice (`accept`
 * opens the page). A page is put to them once per action: when muster asks
 * for it again (a sign-in they accepted and did not finish), it is answered
 * `cancel` without a dialog, and the call ends in muster's answer to that
 * until they act again. Concurrent actions asking for the same page share
 * one dialog ({@link ExternalUrlConsentApi.open}).
 *
 * With `waitForPage` the page opens in a window of its own, and a page asked
 * for again is not done yet (MCP 2026-07-28: the server answers the retry
 * with another input request until the person is done there): the person is
 * asked to finish there and continue (`accept`), open it again, or cancel.
 */
export class UrlElicitationAnswers {
  private readonly asked = new Set<string>();

  /**
   * How the person answered muster's approval page shown inline
   * (`approvalPage`), when not `accept`: they declined the call, or left it
   * undecided. The call then ends in {@link MusterInputNotAcceptedError},
   * whatever muster words its answer to the retry as.
   */
  approvalNotAccepted: Exclude<MusterElicitationAction, 'accept'> | undefined;

  constructor(
    private readonly consentApi: ExternalUrlConsentApi,
    private readonly options: {
      waitForPage?: boolean;
      pagePurpose?: (url: string) => 'credential' | undefined;
      approvalPage?: MusterCallOptions['approvalPage'];
    } = {},
  ) {}

  /** The retry's answer to the elicitations of a call of `tool`. */
  async answer(
    tool: string,
    elicitations: MusterUrlElicitation[],
    requestState: string | undefined,
  ): Promise<MusterInputAnswer> {
    const inputResponses: MusterInputAnswer['inputResponses'] = {};
    for (const elicitation of elicitations) {
      inputResponses[elicitation.key] = {
        action: await this.actionFor(tool, elicitation),
      };
    }
    return {
      inputResponses,
      ...(requestState !== undefined ? { requestState } : {}),
    };
  }

  private async actionFor(
    tool: string,
    elicitation: MusterUrlElicitation,
  ): Promise<MusterElicitationAction> {
    const requester = musterServerOfTool(tool) ?? 'muster';
    const key = JSON.stringify([requester, elicitation.url]);
    const waiting = this.asked.has(key);
    if (waiting && !this.options.waitForPage) {
      return 'cancel';
    }
    this.asked.add(key);
    if (this.options.approvalPage && isMusterApprovalPage(elicitation.url)) {
      const action = await this.options.approvalPage({
        url: elicitation.url,
        message: elicitation.message,
      });
      if (action) {
        if (action !== 'accept') {
          this.approvalNotAccepted = action;
        }
        return action;
      }
    }
    const purpose = this.options.pagePurpose?.(elicitation.url);
    return this.consentApi.open({
      url: elicitation.url,
      requester,
      message: elicitation.message,
      ...(purpose ? { purpose } : {}),
      ...(this.options.waitForPage ? { target: 'popup' as const } : {}),
      ...(waiting ? { waiting } : {}),
    });
  }
}
