import type {
  ApprovalValue,
  ApprovalView,
} from '@giantswarm/backstage-plugin-gs-common';
import {
  MusterInputNotAcceptedError,
  type MusterCallOptions,
} from '@giantswarm/backstage-plugin-muster-react';

/** The guest fixture mode signs in as, as muster names who a call acts for. */
const FIXTURE_USER_EMAIL = 'guest@example.com';

/**
 * A call the person makes from a page to a tool its connector asks about
 * (muster's Ask), waiting for their decision on muster's approval page: the
 * view muster shows there, and the decision once taken.
 */
type DirectApproval = {
  view: ApprovalView;
  decision?: 'approved' | 'declined';
};

/** Where an installation's fixture muster serves its pages, as `musterFixtureData` names its endpoint. */
export function fixtureMusterOrigin(installation: string): string {
  return `https://muster.${installation}.example.com`;
}

/** How long muster keeps a request open for a decision. */
const APPROVAL_TTL_MS = 5 * 60_000;

/** A value as muster's page shows it: JSON, a write-only one hidden with its size. */
function shownValue(value: unknown, hidden: boolean): string {
  const json = JSON.stringify(value) ?? 'null';
  return hidden ? `hidden (${json.length} characters)` : json;
}

/** `dryRun` as muster's page labels it: words from the argument's name. */
function labelOf(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** `deploy_app` as muster's page titles it: "Deploy app". */
function titleOf(tool: string): string {
  const words = tool.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The approvals of the person's own calls in fixture mode, kept for the page
 * load: muster asks before a call of a tool its connector sets to Ask, shows
 * the request on its approval page, and runs the call once the person
 * approved it there. The page answers through the call's `approvalPage`.
 */
export class DirectApprovals {
  private readonly requests = new Map<string, DirectApproval>();
  private next = 0;

  /** The request behind a link, if fixture mode made it for a call. */
  view(url: string): ApprovalView | undefined {
    const request = this.requests.get(url);
    return request
      ? { ...request.view, status: request.decision ?? 'pending' }
      : undefined;
  }

  /** Records the decision; `undefined` for a link this did not make. */
  decide(
    url: string,
    decision: 'approve' | 'decline',
  ): { status: 'approved' | 'declined' } | { decided: string } | undefined {
    const request = this.requests.get(url);
    if (!request) {
      return undefined;
    }
    if (request.decision) {
      return { decided: request.decision };
    }
    request.decision = decision === 'approve' ? 'approved' : 'declined';
    return { status: request.decision };
  }

  /**
   * Asks the person about a call as muster does, and resolves once they
   * approved it. A decline, or leaving it undecided, ends the call in
   * {@link MusterInputNotAcceptedError}, as the portal's client ends it; a
   * call that gives no way to ask fails in muster's words.
   */
  async ask(request: {
    origin: string;
    installation: string;
    server: string;
    tool: string;
    exposed: string;
    args: Record<string, unknown>;
    writeOnly: readonly string[];
    options: MusterCallOptions | undefined;
  }): Promise<void> {
    const { options, tool, server } = request;
    if (!options?.approvalPage) {
      throw new Error(
        `approval_required: ${request.exposed} asks a person before it runs, and this call cannot show muster's approval page`,
      );
    }
    this.next += 1;
    const id = `fixtureapproval${String(this.next).padStart(4, '0')}`;
    const url = `${request.origin}/approvals/${id}`;
    const title = titleOf(tool);
    const values: ApprovalValue[] = Object.entries(request.args)
      .filter(([, value]) => value !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => ({
        key,
        label: labelOf(key),
        value: shownValue(value, request.writeOnly.includes(key)),
        type: Array.isArray(value) ? 'array' : typeof value,
      }));
    this.requests.set(url, {
      view: {
        id,
        status: 'pending',
        heading: 'Approve this action?',
        message: `You asked to run ${title} in ${server}.`,
        tool: { title, name: tool, exposed: request.exposed, kind: 'tool' },
        connector: { displayName: server, server },
        changesData: true,
        arguments: values,
        why: { setting: 'ask', source: 'connector' },
        actsFor: {
          name: FIXTURE_USER_EMAIL,
          subject: 'guest',
          issuer: 'https://dex.example.com',
        },
        callerKind: 'person',
        installation: request.installation,
        canonicalArguments: JSON.stringify(request.args),
        argumentsHash: '0'.repeat(64),
        expiresAt: new Date(Date.now() + APPROVAL_TTL_MS).toISOString(),
        digest: `fixture-${id}`,
      },
    });
    const action = await options.approvalPage({
      url,
      message: `Approve ${title} on muster's approval page.`,
    });
    const decision = this.requests.get(url)?.decision;
    if (action === 'accept' && decision === 'approved') {
      return;
    }
    // As the portal's client ends such a call: muster answers the retry of a
    // declined call with its declined result (approval_gate.go,
    // declinedResult), and one still pending with its link again.
    throw new MusterInputNotAcceptedError(
      decision === 'declined' ? 'decline' : 'cancel',
      {
        cause: new Error(
          decision === 'declined'
            ? `declined: the person declined ${request.exposed}. It did not run.`
            : `approval_required: ${title} is waiting for a decision. Approve or decline at ${url} then run the tool again.`,
        ),
      },
    );
  }
}
