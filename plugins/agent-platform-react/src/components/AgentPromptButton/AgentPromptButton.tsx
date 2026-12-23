import { useSyncExternalStore } from 'react';
import { useApiHolder } from '@backstage/core-plugin-api';
import { Button, Menu, MenuItem, MenuTrigger } from '@backstage/ui';
import {
  AIChatButtonBui,
  AIChatIcon,
} from '@giantswarm/backstage-plugin-ai-chat-react';
import { useShellScope } from '@giantswarm/backstage-plugin-ui-react';
import { agentSessionPanelApiRef, type AgentSessionPanelApi } from '../../api';

/** One prompt the button offers; several make it a menu. */
export type AgentPromptItem = {
  /** The menu item's text, when the button offers several prompts. */
  label?: string;
  /** The session's first message. */
  message: string;
  /** The session's title in the Agent Platform; derived from the message when absent. */
  title?: string;
};

export type AgentPromptButtonProps = {
  items: AgentPromptItem[];
  /** Defaults to "Troubleshoot with AI" or "Inspect with AI". */
  label?: string;
  /** Something is wrong with what the page shows: bui's destructive style. */
  troubleshoot?: boolean;
  variant?: 'primary' | 'secondary' | 'tertiary';
};

/**
 * Asks an agent about what the page shows, with a prompt the page wrote.
 *
 * In the Agent Platform shell (`useShellScope`) it starts an agent platform
 * session in the session panel (`agentSessionPanelApiRef`), and renders
 * nothing while the panel has no agent to start one with. On classic pages
 * it is the legacy AI chat button (`AIChatButtonBui`), which opens the AI
 * Assistant's drawer, and renders nothing without the AI Assistant.
 */
export function AgentPromptButton(props: AgentPromptButtonProps) {
  const inShell = useShellScope();
  const panel = useApiHolder().get(agentSessionPanelApiRef);
  if (props.items.length === 0) {
    return null;
  }
  if (inShell) {
    return panel ? <SessionPanelButton {...props} panel={panel} /> : null;
  }
  const { items, label, troubleshoot, variant } = props;
  return (
    <AIChatButtonBui
      items={items.map(item => ({ label: item.label, message: item.message }))}
      label={label}
      troubleshoot={troubleshoot}
      variant={variant}
    />
  );
}

function SessionPanelButton({
  items,
  label,
  troubleshoot,
  variant = 'secondary',
  panel,
}: AgentPromptButtonProps & { panel: AgentSessionPanelApi }) {
  const availability = useSyncExternalStore(
    panel.subscribe,
    panel.getAvailability,
  );
  if (availability !== 'available') {
    return null;
  }

  const displayLabel =
    label ?? (troubleshoot ? 'Troubleshoot with AI' : 'Inspect with AI');
  const icon = <AIChatIcon fontSize="inherit" />;
  const open = (item: AgentPromptItem) =>
    panel.open({ prompt: item.message, title: item.title });

  if (items.length === 1) {
    return (
      <Button
        variant={variant}
        destructive={troubleshoot}
        iconStart={icon}
        onPress={() => open(items[0])}
      >
        {displayLabel}
      </Button>
    );
  }

  return (
    <MenuTrigger>
      <Button variant={variant} destructive={troubleshoot} iconStart={icon}>
        {displayLabel}
      </Button>
      <Menu>
        {items.map((item, index) => (
          <MenuItem key={item.label ?? index} onAction={() => open(item)}>
            {item.label ?? displayLabel}
          </MenuItem>
        ))}
      </Menu>
    </MenuTrigger>
  );
}
