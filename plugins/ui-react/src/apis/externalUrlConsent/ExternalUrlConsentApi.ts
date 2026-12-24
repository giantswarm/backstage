import { createApiRef } from '@backstage/core-plugin-api';

/** The person's answer, in the terms of an MCP elicitation result. */
export type ExternalUrlConsentAnswer = 'accept' | 'decline' | 'cancel';

export type ExternalUrlConsentRequest = {
  /** The address a server asks the person to open. */
  url: string;
  /** Who asks: the server or connector the address comes from, by the name people know it by. */
  requester: string;
  /** The requester's own words on why, shown as plain text. */
  message?: string;
  /**
   * `tab` (the default) opens a new tab with no handle back to the portal;
   * `popup` a small window of its own, also without a handle, for a page the
   * person finishes and closes while this one waits; `page` navigates this
   * tab, for a flow that returns to the current page.
   */
  target?: 'tab' | 'popup' | 'page';
  /**
   * The page was opened for this action and the requester asks for it
   * again: it is not done there yet. The person finishes on the page and
   * retries (`accept`, nothing opens), opens it again, or cancels.
   */
  waiting?: boolean;
};

/**
 * What the dialog answers: an {@link ExternalUrlConsentAnswer}, or `retry`
 * on a waiting request, which answers `accept` without opening the page.
 */
export type ExternalUrlConsentChoice = ExternalUrlConsentAnswer | 'retry';

/** A request waiting for the person, as the dialog host reads it. */
export type PendingExternalUrlConsent = ExternalUrlConsentRequest & {
  id: number;
};

/**
 * The one way the portal opens an address a server provided (a sign-in, a
 * connect, an MCP URL elicitation): the person sees the full address with
 * its domain highlighted and opens it with an explicit click, as the MCP
 * elicitation spec's safe URL handling asks. Nothing fetches the address
 * before that click.
 *
 * Modelled on Backstage's `OAuthRequestApi`: callers queue a request, and one
 * dialog at the app root (`ExternalUrlConsentDialogHost`) presents it.
 */
export interface ExternalUrlConsentApi {
  /**
   * Asks the person to open `request.url`, and opens it if they agree. Every
   * call is a request of its own: its answer is never another request's, even
   * for the same address. A caller that wants one prompt for several of its
   * own waits shares the promise it got.
   */
  open(request: ExternalUrlConsentRequest): Promise<ExternalUrlConsentAnswer>;
  /** The request the dialog shows, if any: the oldest waiting. */
  current(): PendingExternalUrlConsent | undefined;
  /** Calls `listener` whenever {@link current} changes; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
  /**
   * The dialog's answer to the current request. `accept` opens the address,
   * so it must be called from the click that gave consent; `retry` opens
   * nothing.
   */
  answer(id: number, answer: ExternalUrlConsentChoice): void;
}

export const externalUrlConsentApiRef = createApiRef<ExternalUrlConsentApi>({
  id: 'gs.external-url-consent',
});
