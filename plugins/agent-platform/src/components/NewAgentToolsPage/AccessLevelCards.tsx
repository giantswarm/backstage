import { Text } from '@backstage/ui';
import type { ToolsetPreset } from '@giantswarm/backstage-plugin-muster-react';

import {
  presetLabel,
  presetSelector,
  PRESET_FULL,
  PRESET_READ_ONLY,
} from '../../lib/toolset';
import { SelectableCard, SelectableCardGrid } from '../SelectableCard';
import {
  ACCESS_CHAT_ONLY,
  ACCESS_OWN_PICKS,
  type AccessLevel,
} from './connectorChoice';

type Option = {
  level: AccessLevel;
  title: string;
  description?: string;
  warning?: string;
};

/**
 * Every preset by its own label (`presetLabel`), the one name the review, the
 * agent page and the composer use too; the built-in ones with a plain line.
 */
function presetOption(preset: ToolsetPreset): Option {
  const level = presetSelector(preset.name);
  if (level === PRESET_READ_ONLY) {
    return {
      level,
      title: `${presetLabel(preset.name)} · recommended`,
      description:
        'The agent can read through every connector but change nothing.',
    };
  }
  if (level === PRESET_FULL) {
    return {
      level,
      title: presetLabel(preset.name),
      warning:
        'It includes every tool, the platform tools too. Choose deliberately.',
    };
  }
  return {
    level,
    title: presetLabel(preset.name),
    description: preset.description,
  };
}

/**
 * The step's access level as a radio (T81): *Nothing outside the chat*
 * first, then the presets (safe first, *Full gateway* last), then *Only the
 * tools I choose below* — no preset, which is a toolset too. A preset is the
 * base the connectors and tools below add to.
 */
export function AccessLevelCards({
  presets,
  level,
  onPick,
}: {
  presets: ToolsetPreset[];
  level: AccessLevel;
  onPick: (level: AccessLevel) => void;
}) {
  const options: Option[] = [
    {
      level: ACCESS_CHAT_ONLY,
      title: 'Nothing outside the chat',
      // It turns the organization's connectors below off too (T81).
      description:
        "No connector and no tool, an organization's own connectors included.",
    },
    ...presets.map(presetOption),
    { level: ACCESS_OWN_PICKS, title: 'Only the tools I choose below' },
  ];
  return (
    <SelectableCardGrid
      role="radiogroup"
      ariaLabel="What it may do"
      minWidth={260}
    >
      {options.map(option => (
        <SelectableCard
          key={option.level}
          role="radio"
          selected={option.level === level}
          ariaLabel={option.title.replace(' · recommended', '')}
          // A radio: picking the chosen option again changes nothing.
          onSelect={() => option.level !== level && onPick(option.level)}
        >
          <Text weight="bold">{option.title}</Text>
          {option.description && (
            <Text variant="body-small" color="secondary">
              {option.description}
            </Text>
          )}
          {option.warning && (
            <Text variant="body-small" color="danger">
              {option.warning}
            </Text>
          )}
        </SelectableCard>
      ))}
    </SelectableCardGrid>
  );
}
