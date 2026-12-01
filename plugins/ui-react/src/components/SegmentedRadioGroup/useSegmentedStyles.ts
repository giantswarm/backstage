import { makeStyles } from '@material-ui/core';

/** The shared frame round the options. */
const frame = {
  display: 'inline-flex',
  flexDirection: 'row' as const,
  gap: 0,
  padding: 'var(--bui-space-0_5)',
  background: 'var(--bui-bg-neutral-2)',
  border: '1px solid var(--bui-border-1)',
  borderRadius: 'var(--bui-radius-3)',
};

/** The radio dot, as bui's `Radio` draws it, chosen in the accent. */
const dot = {
  content: '""',
  display: 'block',
  width: '1rem',
  height: '1rem',
  boxSizing: 'border-box' as const,
  border: '0.125rem solid var(--bui-border-2)',
  background: 'var(--bui-bg-neutral-1)',
  borderRadius: 'var(--bui-radius-full)',
  transition: 'all 200ms',
  flex: 'none',
};

/**
 * The look {@link SegmentedRadioGroup} and {@link SegmentedToggleGroup}
 * share: one framed row of options of the same box, weight and color
 * whether chosen or not, where only the dot says which one is.
 */
export const useSegmentedStyles = makeStyles({
  // bui's styles sit in a cascade layer, so these unlayered rules win.
  radioGroup: {
    display: 'inline-flex',
    flex: 'none',
    maxWidth: '100%',
    '& .bui-RadioGroupContent': frame,
  },
  toggleGroup: {
    ...frame,
    flex: 'none',
    maxWidth: '100%',
  },
  option: {
    display: 'flex',
    alignItems: 'center',
    gap: 'var(--bui-space-2)',
    margin: 0,
    border: 'none',
    background: 'none',
    color: 'var(--bui-fg-primary)',
    fontFamily: 'inherit',
    cursor: 'pointer',
    padding: 'var(--bui-space-1) var(--bui-space-3)',
    borderRadius: 'var(--bui-radius-2)',
    fontSize: 'var(--bui-font-size-3)',
    fontWeight: 'var(--bui-font-weight-regular)' as unknown as number,
    lineHeight: 1.43,
    whiteSpace: 'nowrap',
    '&[data-selected]:before, &[aria-pressed="true"]:before': {
      borderColor: 'var(--bui-accent-bg)',
      borderWidth: '0.25rem',
    },
    '&[data-hovered]:not([data-disabled])': {
      background: 'var(--bui-bg-neutral-3)',
    },
    // The focus ring goes round the whole option, not only its dot.
    '&[data-focus-visible], &:focus-visible': {
      outline: '2px solid var(--bui-ring)',
      outlineOffset: -2,
    },
    '&[data-focus-visible]:before': {
      outline: 'none',
    },
    '&:disabled, &[data-disabled]': {
      cursor: 'not-allowed',
      color: 'var(--bui-fg-disabled)',
    },
  },
  // A toggle option draws its dot itself; bui's `Radio` draws its own.
  toggleOption: {
    '&:before': dot,
    '&:hover:not(:disabled)': {
      background: 'var(--bui-bg-neutral-3)',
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
