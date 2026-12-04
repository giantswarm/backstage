import { Flex, Text } from '@backstage/ui';
import { ConfirmDialog } from '@giantswarm/backstage-plugin-ui-react';

import type {
  CredentialRequest,
  useOrganizationCredentialRequest,
} from '../../hooks/useOrganizationCredentialRequest';
import { credentialRequestErrorMessage } from '../../lib/credentialRequestErrors';
import type { AgentManagerError } from '../../lib/agentManager';
import {
  CONTENT_PULL_REQUEST_NEXT,
  CONTENT_PULL_REQUEST_UNCHANGED,
} from '../../lib/organizations';
import {
  contentNotKustomized,
  publicWriteRefusal,
} from '../../lib/publicNamespaces';
import { PullRequestOutcome } from '../PullRequestOutcome';

/** What the dialog reads of a credential request's mutation. */
export type CredentialRequestState = Pick<
  ReturnType<typeof useOrganizationCredentialRequest>,
  'mutate' | 'reset' | 'isPending' | 'error' | 'data'
>;

/** The object whose credential is replaced: its name, and what is asked. */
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

/**
 * Asks before a new key or credential value is requested for an existing
 * object: the current one stays until the new one is saved on the form. A
 * write that ended in a pull request (mode commit) keeps the dialog open
 * with it.
 */
export function ReplaceCredentialDialog({
  target,
  onClose,
  request,
}: {
  /** Open while set. */
  target?: ReplaceCredentialTarget;
  onClose: () => void;
  request: CredentialRequestState;
}) {
  const commit = request.data?.form ? undefined : request.data?.commit;
  return (
    <ConfirmDialog
      isOpen={target !== undefined}
      onOpenChange={open => !open && onClose()}
      title={target ? `Replace the credential of ${target.label}?` : ''}
      confirmLabel="Continue"
      busyLabel="Preparing…"
      isBusy={request.isPending}
      isDone={commit !== undefined}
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
