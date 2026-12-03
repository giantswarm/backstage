import type { ReactNode } from 'react';
import { useSegmentedStyles } from '../SegmentedRadioGroup/useSegmentedStyles';

export type SegmentedToggleOption<T extends string> = {
  value: T;
  /** The option's text; the value when not given. */
  label?: ReactNode;
  isDisabled?: boolean;
};

export type SegmentedToggleGroupProps<T extends string> = {
  options: readonly SegmentedToggleOption<T>[];
  /** The option shown as chosen; none while undefined. */
  value: T | undefined;
  /** A press on an option that is not the chosen one. */
  onChange: (value: T) => void;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  /** A vertical line between the options. */
  separators?: boolean;
  className?: string;
};

/**
 * The look of {@link SegmentedRadioGroup} for a choice that does something
 * beyond itself, such as a preset that fills a whole list: a group of toggle
 * buttons (`aria-pressed`), each reached with Tab and chosen only by a click,
 * Enter or Space, never by moving the focus.
 */
export function SegmentedToggleGroup<T extends string>({
  options,
  value,
  onChange,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  separators,
  className,
}: SegmentedToggleGroupProps<T>) {
  const classes = useSegmentedStyles();
  const optionClass = [
    classes.option,
    classes.toggleOption,
    separators && classes.separated,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      className={[classes.toggleGroup, className].filter(Boolean).join(' ')}
    >
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          disabled={option.isDisabled}
          className={optionClass}
          onClick={() => {
            if (option.value !== value) {
              onChange(option.value);
            }
          }}
        >
          {option.label ?? option.value}
        </button>
      ))}
    </div>
  );
}
