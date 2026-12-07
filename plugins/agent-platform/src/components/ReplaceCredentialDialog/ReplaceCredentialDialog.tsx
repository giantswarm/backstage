import { Flex, Text } from '@backstage/ui';
import { ConfirmDialog } from '@giantswarm/backstage-plugin-ui-react';

import type {
  CredentialRequest,
  useOrganizationCredentialRequest,
} from '../../hooks/useOrganizationCredentialRequest';
import type { AgentManagerError } from '../../lib/agentManager';
import { credentialRequestErrorMessage } from '../../lib/credentialRequestErrors';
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
  ReturnType<typeof useOrganizationCredentialRequest>,
  'mutate' | 'reset' | 'isPending' | 'error' | 'data'
>;

/** What a Replace asks for: the object's name in the title, and the request. */
export type ReplaceCredentialTarget = {
  label: string;
  request: CredentialRequest;
};

/**
 * A credential request's refusal: the public path's missing kustomization
 * file in plain words, any other as the credential form words it.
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
 * object: the current one stays until the new one is saved on the form. A
 * request in mode commit opens a pull request, which the dialog shows.
 */
export function ReplaceCredentialDialog({
  target,
  onClose,
  request,
}: ReplaceCredentialDialogProps) {
  const commit = request.data?.form ? undefined : request.data?.commit;
  return (
    <ConfirmDialog
      isOpen={target !== undefined}
      onOpenChange={open => !open && onClose()}
      title={target ? `Replace the credential of ${target.label}?` : ''}
      confirmLabel="Continue"
      busyLabel="Preparing…"
      isBusy={request.isPending}
      isDone={Boolean(commit)}
      error={
        request.error ? credentialRefusalMessage(request.error) : undefined
      }
      onConfirm={() =>
        target &&
        request.mutate(target.request, {
          onSuccess: ({ form, commit: opened }) => {
            if (!form && !opened) onClose();
          },
        })
      }
    >
      <Flex direction="column" gap="3">
        <Text>
          You enter the new value on the next page, which lists every object
          that uses this credential and where each sends it. The current value
          stays in use until you save the new one there.
        </Text>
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
