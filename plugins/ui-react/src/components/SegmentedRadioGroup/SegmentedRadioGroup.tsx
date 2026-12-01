import type { ReactNode } from 'react';
import { Radio, RadioGroup } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';

const useStyles = makeStyles({
  // bui's styles sit in a cascade layer, so these unlayered rules win.
  group: {
    display: 'inline-flex',
    flex: 'none',
    maxWidth: '100%',
    '& .bui-RadioGroupContent': {
      display: 'inline-flex',
      flexDirection: 'row',
      gap: 0,
      padding: 'var(--bui-space-0_5)',
      background: 'var(--bui-bg-neutral-2)',
      border: '1px solid var(--bui-border-1)',
      borderRadius: 'var(--bui-radius-3)',
    },
  },
  // The same box, weight and color whether chosen or not: only the radio's
  // dot says which one is.
  option: {
    padding: 'var(--bui-space-1) var(--bui-space-3)',
    borderRadius: 'var(--bui-radius-2)',
    fontSize: 'var(--bui-font-size-3)',
    fontWeight: 'var(--bui-font-weight-regular)' as unknown as number,
    lineHeight: 1.43,
    whiteSpace: 'nowrap',
    '&[data-hovered]:not([data-disabled])': {
      background: 'var(--bui-bg-neutral-3)',
    },
    // The focus ring goes round the whole option, not only its dot.
    '&[data-focus-visible]': {
      outline: '2px solid var(--bui-ring)',
      outlineOffset: -2,
    },
    '&[data-focus-visible]:before': {
      outline: 'none',
    },
  },
  separated: {
    '& + &': {
      borderTopLeftRadius: 0,
      borderBottomLeftRadius: 0,
      boxShadow: 'inset 1px 0 0 var(--bui-border-1)',
    },
    '&:has(+ &)': {
      borderTopRightRadius: 0,
      borderBottomRightRadius: 0,
    },
  },
});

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
 * keyboard (arrow keys) and screen readers, built on bui's `RadioGroup`. A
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
  const classes = useStyles();
  const optionClass = [classes.option, separators && classes.separated]
    .filter(Boolean)
    .join(' ');
  return (
    <RadioGroup
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      orientation="horizontal"
      className={[classes.group, className].filter(Boolean).join(' ')}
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
