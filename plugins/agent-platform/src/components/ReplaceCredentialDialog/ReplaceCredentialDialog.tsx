import { Alert, Flex, Text } from '@backstage/ui';
import { ConfirmDialog } from '@giantswarm/backstage-plugin-ui-react';

import type {
  CredentialReplacement,
  useReplaceOrganizationCredential,
} from '../../hooks/useReplaceOrganizationCredential';
import type { AgentManagerError } from '../../lib/agentManager';
import { credentialRequestErrorMessage } from '../../lib/credentialRequestErrors';
import { KeyNotSavedError } from '../../lib/resourceResults';
import {
  CONTENT_PULL_REQUEST_NEXT,
  CONTENT_PULL_REQUEST_UNCHANGED,
} from '../../lib/organizations';
import {
  contentNotKustomized,
  publicWriteRefusal,
} from '../../lib/publicNamespaces';
import { PullRequestOutcome } from '../PullRequestOutcome';

/**
 * What the dialog reads of the organization's credential request: a page
 * that renders it in the shared header passes these memoized.
 */
export type CredentialRequestState = Pick<
  ReturnType<typeof useReplaceOrganizationCredential>,
  'mutate' | 'reset' | 'isPending' | 'error' | 'data'
>;

/** What a Replace asks for: the object's name in the title, and the request. */
export type ReplaceCredentialTarget = { request: CredentialReplacement } & (
  { label: string } | { title: string }
);

/**
 * A credential request's refusal: the public path's missing kustomization
 * file in plain words, any other in the words of a credential refusal.
 */
function credentialRefusalMessage(error: Error): string {
  return contentNotKustomized(error as AgentManagerError)
    ? publicWriteRefusal(error)
    : credentialRequestErrorMessage(error);
}

export type ReplaceCredentialDialogProps = {
  /** Open while set. */
  target?: ReplaceCredentialTarget;
  onClose: () => void;
  /**
   * The organization's credential request, from the caller: a dialog
   * rendered in the shared page header sits outside the plugin's
   * QueryClientProvider.
   */
  request: CredentialRequestState;
};

/**
 * Asks before a new key or credential value is requested for an existing
 * object: the current one stays until the new one is saved in the window
 * that opens. A request in mode commit opens a pull request, which the
 * dialog shows.
 */
export function ReplaceCredentialDialog({
  target,
  onClose,
  request,
}: ReplaceCredentialDialogProps) {
  const commit = request.data?.commit;
  const notice =
    request.error instanceof KeyNotSavedError
      ? request.error.message
      : undefined;
  const explicitTitle = target && 'title' in target ? target.title : undefined;
  const consumer = target && 'label' in target ? target.label : undefined;
  const title =
    explicitTitle ?? (consumer ? `Replace the credential of ${consumer}?` : '');
  const connectorCredential = target?.request.kind === 'connector-credential';
  return (
    <ConfirmDialog
      isOpen={target !== undefined}
      onOpenChange={open => !open && onClose()}
      title={title}
      confirmLabel="Continue"
      busyLabel="Waiting for the new value…"
      isBusy={request.isPending}
      isDone={Boolean(commit)}
      error={
        request.error && !notice
          ? credentialRefusalMessage(request.error)
          : undefined
      }
      onConfirm={() =>
        target &&
        request.mutate(target.request, {
          onSuccess: ({ commit: opened }) => {
            if (!opened) onClose();
          },
        })
      }
    >
      <Flex direction="column" gap="3">
        {!commit && (
          <Text>
            Enter the new value in the credential window. You may need to sign
            in there. For GitOps-managed credentials, the new value takes effect
            after the pull request merges and Flux applies it.
          </Text>
        )}
        {connectorCredential && (
          <Text>
            Connected servers use the new credential after they reconnect.
          </Text>
        )}
        {notice && <Alert status="info" description={notice} />}
        {commit && (
          <PullRequestOutcome
            commit={commit}
            next={CONTENT_PULL_REQUEST_NEXT}
            unchanged={CONTENT_PULL_REQUEST_UNCHANGED}
            testId="organization-content-pull-request"
          />
        )}
      </Flex>
    </ConfirmDialog>
  );
}
