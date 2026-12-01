import type { ReactNode } from 'react';
import { Radio, RadioGroup } from '@backstage/ui';
import { useSegmentedStyles } from './useSegmentedStyles';

export type SegmentedRadioOption<T extends string> = {
  value: T;
  /** The option's text; the value when not given. */
  label?: ReactNode;
  /** Shown but not choosable; say why with the group's `aria-describedby`. */
  isDisabled?: boolean;
  /** The id of the text that says what the option means. */
  'aria-describedby'?: string;
};

export type SegmentedRadioGroupProps<T extends string> = {
  options: readonly SegmentedRadioOption<T>[];
  /** The chosen option; none chosen while undefined. */
  value: T | undefined;
  onChange: (value: T) => void;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  /** A vertical line between the options. */
  separators?: boolean;
  className?: string;
};

/**
 * A short choice of a few plain labels as one row of radio options in a
 * shared frame, e.g. a tool's `Allow · Ask · Disable`. A radio group for
 * keyboard (arrow keys) and screen readers, built on bui's `RadioGroup`:
 * moving the focus with the arrow keys chooses, so use it only where a
 * choice is cheap to undo. Where choosing does something to other settings
 * (a preset that fills a list), use {@link SegmentedToggleGroup}, which
 * looks the same and needs a press. A
 * choice, not an action: it does not look like a button, and an option keeps
 * its width, weight and color when chosen; its radio dot shows the choice.
 */
export function SegmentedRadioGroup<T extends string>({
  options,
  value,
  onChange,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  separators,
  className,
}: SegmentedRadioGroupProps<T>) {
  const classes = useSegmentedStyles();
  const optionClass = [classes.option, separators && classes.separated]
    .filter(Boolean)
    .join(' ');
  return (
    <RadioGroup
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      orientation="horizontal"
      className={[classes.radioGroup, className].filter(Boolean).join(' ')}
      value={value ?? null}
      onChange={next => {
        if (next !== value) {
          onChange(next as T);
        }
      }}
    >
      {options.map(option => (
        <Radio
          key={option.value}
          value={option.value}
          isDisabled={option.isDisabled}
          aria-describedby={option['aria-describedby']}
          className={optionClass}
        >
          {option.label ?? option.value}
        </Radio>
      ))}
    </RadioGroup>
  );
}
