import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  DialogBody,
  DialogFooter,
  DialogHeader,
  Flex,
  Text,
  TextField,
} from '@backstage/ui';
import {
  BusyDialog,
  useFieldValidation,
} from '@giantswarm/backstage-plugin-ui-react';

import { useBackendWrite } from '../../hooks/useModelManagerBackends';
import { useOpenGeneration } from '@giantswarm/backstage-plugin-ui-react';
import {
  BACKEND_KIND_LABEL,
  MODEL_MANAGER_SERVER,
  type BackendKind,
  type RemoveBackendResult,
} from '../../lib/modelManagerBackends';
import { ConnectAgentManagerAlert } from '../ConnectAgentManagerAlert';
import { DIALOG_FORM_STYLE } from '@giantswarm/backstage-plugin-ui-react';

export type RemoveModelBackendDialogProps = {
  installation: string;
  kind: BackendKind;
  /** The served models of the backend, by name — what goes with the group. */
  servedModels: string[];
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /**
   * After the remove: the document is gone and the ModelConfigs unwired. The
   * dialog closes; the caller's toast is the one confirmation.
   */
  onRemoved?: (result: RemoveBackendResult) => void;
};

/**
 * Remove backend — on a Serving group's header: `remove_backend` with
 * `dryRun` on open, so the confirm lists what the tool reports it would take
 * (the ConfigMap, the ModelConfigs model-manager wired for the backend), next
 * to the served models of the group; the person types the kind to confirm;
 * then the remove as the person. A refusal — a static backend from the
 * chart's values, no document — is model-manager's, shown verbatim, and the
 * confirm stays disabled. A Remove pressed before the kind is typed says so
 * on the field and moves the focus there (`useFieldValidation`), like the
 * app's other forms.
 */
export function RemoveModelBackendDialog({
  installation,
  kind,
  servedModels,
  isOpen,
  onOpenChange,
  onRemoved,
}: RemoveModelBackendDialogProps) {
  const [typed, setTyped] = useState('');
  const [plan, setPlan] = useState<RemoveBackendResult>();
  const write = useBackendWrite(installation);
  const startAnswer = useOpenGeneration(isOpen);
  const label = BACKEND_KIND_LABEL[kind];
  const scope = useRef<HTMLDivElement>(null);
  const validation = useFieldValidation(scope, { isOpen });

  /** The dry run: what the removal would take along, before any confirm. */
  const readPlan = () => {
    const isCurrent = startAnswer();
    write
      .dryRunRemove(kind)
      .then(answer => {
        if (isCurrent()) {
          setPlan(answer);
        }
      })
      .catch(() => {
        // Shown from `write.failure`; the confirm stays disabled.
      });
  };

  useEffect(() => {
    if (!isOpen) {
      setTyped('');
      setPlan(undefined);
      write.reset();
      return;
    }
    readPlan();
    // `write` changes identity every render; one dry run per open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, kind, installation]);

  const isBusy = write.isBusy;
  const notConnected = write.failure?.kind === 'not-connected';
  // Nothing to confirm until model-manager has said what would go.
  const canConfirm = Boolean(plan) && !isBusy;
  const typedError =
    typed === kind ? undefined : `Type ${kind} to confirm the removal.`;

  const onConfirm = async () => {
    if (typedError) {
      validation.reveal();
      return;
    }
    try {
      const result = await write.remove(kind, 'apply');
      onRemoved?.(result);
      onOpenChange(false);
    } catch {
      // Shown from `write.failure`.
    }
  };

  const unwired = plan?.modelConfigs ?? [];

  return (
    <BusyDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isBusy={write.isWriting}
    >
      {close => (
        <>
          <form
            noValidate
            onSubmit={event => {
              event.preventDefault();
              if (canConfirm) {
                onConfirm();
              }
            }}
            style={DIALOG_FORM_STYLE}
          >
            <DialogHeader>
              Remove {label} backend from {installation}?
            </DialogHeader>
            <DialogBody>
              <Flex direction="column" gap="3" ref={scope}>
                <Text variant="body-small" color="secondary">
                  model-manager unwires its model configs, deletes its backend
                  document and stops listing it. The backend and its models keep
                  running.
                </Text>
                {plan && (
                  <Flex direction="column" gap="1" data-testid="remove-plan">
                    <Text variant="body-small">
                      ConfigMap {plan.configMap.namespace}/{plan.configMap.name}
                    </Text>
                    <Text variant="body-small">
                      {unwired.length === 0
                        ? 'No model configs are wired for it.'
                        : `Model configs unwired: ${unwired.join(', ')}`}
                    </Text>
                    {servedModels.length > 0 && (
                      <Text variant="body-small">
                        Served models leaving this page:{' '}
                        {servedModels.join(', ')}
                      </Text>
                    )}
                  </Flex>
                )}
                {!plan && !write.failure && (
                  <Text variant="body-small" color="secondary">
                    Asking model-manager what would go…
                  </Text>
                )}
                {write.failure && !notConnected && (
                  <Alert
                    status="danger"
                    title="model-manager refused"
                    description={write.failure.message}
                  />
                )}
                {notConnected && (
                  <ConnectAgentManagerAlert
                    installation={installation}
                    message={write.failure!.message}
                    signInRequired={write.failure!.signInRequired}
                    action="Model backends are removed"
                    server={MODEL_MANAGER_SERVER}
                    // Signed in: the refusal is cleared, and a dry run that
                    // was refused asks again. The removal itself never goes
                    // again by itself: the person confirms once more.
                    onSignedIn={() => {
                      write.reset();
                      if (!plan) {
                        readPlan();
                      }
                    }}
                  />
                )}
                {plan && (
                  <TextField
                    label={`Type ${kind} to confirm`}
                    value={typed}
                    onChange={setTyped}
                    isDisabled={isBusy}
                    {...validation.textFieldProps('typed', typedError)}
                  />
                )}
              </Flex>
            </DialogBody>
            <DialogFooter>
              <Button
                variant="secondary"
                onPress={close}
                isDisabled={write.isWriting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                destructive
                isDisabled={!canConfirm}
              >
                {isBusy && plan ? 'Removing…' : 'Remove backend'}
              </Button>
            </DialogFooter>
          </form>
        </>
      )}
    </BusyDialog>
  );
}
