import { ReactNode, useId, useState } from 'react';
import {
  Accordion,
  AccordionGroup,
  AccordionPanel,
  AccordionTrigger,
} from '@backstage/ui';
import { makeStyles } from '@material-ui/core';

const useStyles = makeStyles(theme => ({
  group: {
    // bui's accordion trigger has no bottom padding, so an expanded header sits
    // flush against its panel and the whole thing reads top-heavy. Added only
    // when expanded — a collapsed header would otherwise look padded on one side.
    //
    // The selector must reach the *button*. `AccordionTrigger` renders an
    // `<h3 class="bui-AccordionTrigger">` wrapping a
    // `<button class="bui-AccordionTriggerButton" aria-expanded>`, so
    // `&[aria-expanded="true"]` on the trigger's own element matches nothing.
    '& .bui-AccordionTriggerButton[aria-expanded="true"]': {
      paddingBottom: theme.spacing(1),
    },
  },
  // The line style of TechnicalDetailsFoldOut.
  outlined: {
    border: '1px solid var(--bui-border-1)',
    borderRadius: 12,
  },
}));

export type SimpleAccordionProps = {
  /**
   * The clickable header. A plain string for the common case; any node when the
   * header carries more than a label (a status, a timestamp, a badge).
   */
  title: ReactNode;
  children: ReactNode;
  /** Open on first render. Only applies on mount — see the note below. */
  defaultExpanded?: boolean;
  /**
   * Heading level of the trigger, which bui renders as a heading wrapping the
   * button. Set it to sit one below the surrounding section's heading.
   */
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  /**
   * A 1px line around the section with rounded corners, as
   * `TechnicalDetailsFoldOut` has: for a section on its own on a page, where
   * the caret would otherwise sit in empty space.
   */
  outlined?: boolean;
  /**
   * Mount the content only while the section is open. bui keeps a closed
   * panel mounted, merely hidden, so content that reads data on mount would
   * read it before anyone asked.
   */
  lazy?: boolean;
};

/**
 * A single collapsible section, with the spacing bui leaves out.
 *
 * Prefer this over composing `Accordion`/`AccordionTrigger`/`AccordionPanel`
 * directly — a hand-composed accordion needs the trigger-padding fix above, and
 * the selector it requires is easy to get wrong in a way that fails silently.
 *
 * Each instance is its own `AccordionGroup`, so sections expand independently.
 * For a set where only one may be open at a time, or where expansion is
 * controlled, compose bui's primitives directly and apply
 * {@link useSimpleAccordionStyles} to keep the spacing.
 *
 * `defaultExpanded` maps to the group's `defaultExpandedKeys`, which bui reads
 * only on mount: to re-seed it when the content changes, give the element a
 * React `key` that changes with it.
 */
export const SimpleAccordion = ({
  title,
  children,
  defaultExpanded,
  headingLevel = 3,
  outlined = false,
  lazy = false,
}: SimpleAccordionProps) => {
  const classes = useStyles();
  // bui identifies an accordion within its group by id, and this component owns
  // the group — so generate one rather than making every caller invent a unique
  // string. A title-derived id would not work for a node title anyway.
  const id = useId();
  const [isExpanded, setExpanded] = useState(Boolean(defaultExpanded));

  return (
    <AccordionGroup
      className={classes.group}
      defaultExpandedKeys={defaultExpanded ? new Set([id]) : undefined}
      onExpandedChange={keys => setExpanded(keys.has(id))}
    >
      <Accordion id={id} className={outlined ? classes.outlined : undefined}>
        <AccordionTrigger level={headingLevel}>{title}</AccordionTrigger>
        <AccordionPanel>{!lazy || isExpanded ? children : null}</AccordionPanel>
      </Accordion>
    </AccordionGroup>
  );
};

/**
 * The trigger-spacing fix on its own, for the cases {@link SimpleAccordion}
 * cannot serve (controlled expansion, exclusive groups). Apply the returned
 * `group` class to the `AccordionGroup` — or to any element wrapping the
 * accordions.
 */
export const useSimpleAccordionStyles = useStyles;
