import { FormEvent, useRef, useState } from 'react';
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
  useOnDialogOpen,
} from '@giantswarm/backstage-plugin-ui-react';
import { DIALOG_FORM_STYLE } from '@giantswarm/backstage-plugin-ui-react';

/**
 * Longest name this dialog will submit.
 *
 * kagent's own limit: the controller caps a Session name at 200 characters
 * (`UpdateSessionNameRequest.name`, `max_len: 200`) and refuses control
 * characters and surrounding whitespace. Bounded here so the field says so up
 * front instead of a rejected rename, and enforced again by the backend, because
 * a `maxLength` on an input is a courtesy and not a guard.
 *
 * Must match SESSION_NAME_MAX_LENGTH in plugins/agent-platform-backend.
 */
export const SESSION_NAME_MAX_LENGTH = 200;

export type SessionRenameDialogProps = {
  /** The session's current title, used to seed the field each time it opens. */
  title: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  isRenaming: boolean;
  error?: string;
  /** Receives the trimmed name. Failure is reported through `error`. */
  onConfirm: (name: string) => void;
  /**
   * From the `/me` probe. `false` means this kagent runs without per-user session
   * scoping, so the session may not be the reader's own — the same caveat the
   * delete dialog carries, for the same reason. `undefined` claims nothing.
   */
  isUserScoped?: boolean;
};

/**
 * Renames a session.
 *
 * Deliberately not built on `ConfirmDialog`: this asks for a value rather than
 * for a yes, so it needs a `<form>` — which is what makes Enter submit. Save
 * stays pressable: with the field emptied, it says so on the field and
 * focuses it instead (the `forms` skill).
 *
 * It does keep that component's two conventions, both of which matter here.
 * Confirming does **not** close it: the rename can fail, and a dialog that
 * dismissed itself on submit would have thrown away the only place left to say
 * so. And while the request is in flight the dialog cannot be dismissed, so a
 * stray click outside cannot orphan a write already on its way to kagent.
 *
 * The field is re-seeded from `title` whenever the dialog opens, so a cancelled
 * edit does not linger into the next attempt.
 */
export function SessionRenameDialog({
  title,
  isOpen,
  onOpenChange,
  isRenaming,
  error,
  onConfirm,
  isUserScoped,
}: SessionRenameDialogProps) {
  const [value, setValue] = useState(title);
  const scope = useRef<HTMLDivElement>(null);
  const validation = useFieldValidation(scope, { isOpen });

  // Seeded on the closed → open transition only, never on a `title` change.
  //
  // `title` is live data: the session read polls, so it moves under an open
  // dialog whenever the session is renamed elsewhere — kagent's own UI, another
  // tab, another device. Depending on it here would replace whatever the user
  // has typed, mid-sentence and with no indication anything happened.
  useOnDialogOpen(isOpen, () => setValue(title));

  const trimmed = value.trim();
  let nameError: string | undefined;
  if (trimmed.length === 0) {
    nameError = 'Enter a name for the session.';
  } else if (trimmed.length > SESSION_NAME_MAX_LENGTH) {
    nameError = `Shorten the name to ${SESSION_NAME_MAX_LENGTH} characters or fewer.`;
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (isRenaming) {
      return;
    }
    if (nameError) {
      validation.reveal();
      return;
    }
    onConfirm(trimmed);
  };

  return (
    <BusyDialog
      isOpen={isOpen}
      // While the rename is in flight, closing would leave the mutation
      // running with nowhere to report a failure, and the user looking at the
      // old title believing the rename worked.
      onOpenChange={onOpenChange}
      isBusy={isRenaming}
      width="min(90vw, 520px)"
    >
      {close => (
        <>
          <form onSubmit={handleSubmit} noValidate style={DIALOG_FORM_STYLE}>
            <DialogHeader>Rename session</DialogHeader>
            <DialogBody>
              <Flex direction="column" gap="3" ref={scope}>
                <TextField
                  label="Session name"
                  value={value}
                  onChange={setValue}
                  maxLength={SESSION_NAME_MAX_LENGTH}
                  {...validation.textFieldProps('name', nameError)}
                  // The rule guards against stealing focus on page load. This is a
                  // modal the user just opened in order to type a name, and react-aria
                  // focuses the dialog container rather than the field — so without
                  // this the cursor is nowhere and the field has to be clicked first.
                  // Focusing the first meaningful control is what the ARIA dialog
                  // pattern asks for. Pinned by a test.
                  // eslint-disable-next-line jsx-a11y/no-autofocus
                  autoFocus
                />
                {isUserScoped === false && (
                  <Text variant="body-medium">
                    This kagent does not scope sessions to users, so someone
                    else may have started this session.
                  </Text>
                )}
                {error ? <Alert status="danger" description={error} /> : null}
              </Flex>
            </DialogBody>
            <DialogFooter>
              <Button
                variant="secondary"
                isDisabled={isRenaming}
                onClick={close}
              >
                Cancel
              </Button>
              <Button variant="primary" type="submit" isPending={isRenaming}>
                {isRenaming ? 'Saving…' : 'Save'}
              </Button>
            </DialogFooter>
          </form>
        </>
      )}
    </BusyDialog>
  );
}
