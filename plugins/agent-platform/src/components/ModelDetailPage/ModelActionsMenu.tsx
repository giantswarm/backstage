import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toastApiRef, useApi } from '@backstage/frontend-plugin-api';
import {
  ButtonIcon,
  Flex,
  Menu,
  MenuItem,
  MenuTrigger,
  Text,
} from '@backstage/ui';
import DeleteOutlineIcon from '@material-ui/icons/DeleteOutline';
import MoreVertIcon from '@material-ui/icons/MoreVert';
import VpnKeyOutlinedIcon from '@material-ui/icons/VpnKeyOutlined';
import { makeStyles } from '@material-ui/core';
import { ModelConfig } from '@giantswarm/backstage-plugin-kubernetes-react';
import { MENU_WIDTH } from '@giantswarm/backstage-plugin-ui-react';

import type { UseDeleteModelConfigResult } from '../../hooks/useDeleteModelConfig';
import { useCustomizePaths } from '../../hooks/useCustomizePaths';
import {
  type CredentialRequestState,
  ReplaceCredentialDialog,
  type ReplaceCredentialTarget,
} from '../ReplaceCredentialDialog';
import { ModelDeleteDialog } from './ModelDeleteDialog';

const useStyles = makeStyles({
  // bui sets a menu item one line high: this one holds its reason too.
  twoLines: {
    // Doubled, to win over bui's own class whichever loads last.
    '&&': {
      height: 'auto',
      minHeight: '2rem',
      paddingBlock: 'var(--bui-space-1)',
    },
  },
});

/** Long enough to read two lines, short enough not to follow you to the next page. */
const TOAST_TIMEOUT_MS = 6000;

/**
 * The model detail page's kebab menu. Owns its dialog's open state itself
 * (the page hands this element to `useProvidePageHeaderActions`, which renders
 * it in the shared plugin header, a different part of the tree), while the
 * deletion arrives as a prop — the shared header renders **outside the
 * plugin's `QueryClientProvider`**, so anything backed by react-query has to
 * be called by the page and passed down. See AgentActionsMenu.
 *
 * Replace key shows with `keyRequest`, which the page passes for an
 * organization's model (its organization namespace or its public one) to a
 * person who may replace its key: it asks agent-manager for a new key, and
 * the person enters it in the window that opens. With `keyOff` (the
 * organization is deleted: Pending erase or Erasing) it stays in the menu,
 * disabled, with the reason.
 */
export function ModelActionsMenu({
  modelConfig,
  deletion,
  keyRequest,
  keyOff = false,
}: {
  modelConfig: ModelConfig;
  deletion: UseDeleteModelConfigResult;
  /** The organization's credential request, where Replace key is offered. */
  keyRequest?: CredentialRequestState;
  /** Replace key is off: the organization's changes are. */
  keyOff?: boolean;
}) {
  const classes = useStyles();
  const [isDeleteOpen, setDeleteOpen] = useState(false);
  const [replacing, setReplacing] = useState<ReplaceCredentialTarget>();
  const toastApi = useApi(toastApiRef);
  const navigate = useNavigate();
  const { models: modelsPath } = useCustomizePaths();

  const {
    isDeletable,
    isCheckingDeletable,
    deleteModelConfig,
    isDeleting,
    error,
    pullRequest,
    reset,
  } = deletion;

  // Withheld while the checks are still running, not only when they come back
  // negative, so the item never appears and then disappears under the pointer
  // of someone who was never allowed to use it.
  const offersDelete = isDeletable && !isCheckingDeletable;
  if (!offersDelete && !keyRequest) {
    return null;
  }

  const openReplaceDialog = () => {
    keyRequest?.reset();
    setReplacing({
      label: modelConfig.getDisplayName(),
      request: { kind: 'model-key', name: modelConfig.getName() },
    });
  };

  const openDeleteDialog = () => {
    // Clear a previous attempt's error, so the dialog does not open still
    // showing it.
    reset();
    setDeleteOpen(true);
  };

  const confirmDelete = async () => {
    let deleted: { commit?: unknown };
    try {
      deleted = await deleteModelConfig();
    } catch {
      // Left to the dialog, which stays open and renders the hook's `error` —
      // including the refusal when agents still reference the model.
      return;
    }
    // A pull request removes the model once merged: the dialog shows it, and
    // the page stays on the model, which is still there.
    if (deleted.commit) {
      return;
    }

    setDeleteOpen(false);
    toastApi.post({
      title: `Model "${modelConfig.getDisplayName()}" deleted`,
      status: 'success',
      timeout: TOAST_TIMEOUT_MS,
    });

    // Back to the list the page sits beside. The app renders this page on its
    // Customize page, the target of the bound route, so it is always there.
    if (modelsPath) {
      navigate(modelsPath);
    }
  };

  return (
    <>
      <MenuTrigger>
        <ButtonIcon
          icon={<MoreVertIcon />}
          aria-label="Model actions"
          variant="tertiary"
        />
        <Menu maxWidth={MENU_WIDTH}>
          {keyRequest && (
            <MenuItem
              iconStart={<VpnKeyOutlinedIcon />}
              onAction={openReplaceDialog}
              isDisabled={keyOff}
              className={keyOff ? classes.twoLines : undefined}
              textValue="Replace key…"
            >
              {keyOff ? (
                <Flex direction="column" gap="0.5">
                  <span>Replace key…</span>
                  <Text variant="body-small" color="secondary">
                    Its organization is deleted: its keys can no longer be
                    changed.
                  </Text>
                </Flex>
              ) : (
                'Replace key…'
              )}
            </MenuItem>
          )}
          {offersDelete && (
            <MenuItem
              color="danger"
              iconStart={<DeleteOutlineIcon />}
              onAction={openDeleteDialog}
            >
              Delete model…
            </MenuItem>
          )}
        </Menu>
      </MenuTrigger>

      {keyRequest && (
        <ReplaceCredentialDialog
          target={replacing}
          onClose={() => {
            setReplacing(undefined);
            keyRequest.reset();
          }}
          request={keyRequest}
        />
      )}

      <ModelDeleteDialog
        modelConfig={modelConfig}
        isOpen={isDeleteOpen}
        onOpenChange={setDeleteOpen}
        isDeleting={isDeleting}
        error={error?.message}
        onConfirm={confirmDelete}
        pullRequest={pullRequest}
      />
    </>
  );
}
