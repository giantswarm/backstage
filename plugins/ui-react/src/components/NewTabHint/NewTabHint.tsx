import {
  Children,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { VisuallyHidden } from '@backstage/ui';
import { styled } from '@material-ui/core';
import LaunchOutlinedIcon from '@material-ui/icons/LaunchOutlined';

const StyledLaunchOutlinedIcon = styled(LaunchOutlinedIcon)(({ theme }) => ({
  marginLeft: theme.spacing(0.5),
  fontSize: 'inherit',
  // In running text, the icon sits on the line like a letter; a flex parent
  // ignores this.
  verticalAlign: 'text-bottom',
}));

/**
 * What marks a link or button that opens a new tab, inside it after its text:
 * the launch icon to the eye and "(opens in a new tab)" to a screen reader.
 * `ExternalLink`, `ExternalButtonLink` and `ExternalCellText` render it; use
 * one of them, or `NewTabLabel` in a `Button` that opens a tab from code,
 * rather than placing it by hand.
 */
export const NewTabHint = () => (
  <>
    <StyledLaunchOutlinedIcon aria-hidden />
    <VisuallyHidden> (opens in a new tab)</VisuallyHidden>
  </>
);

/** Holds the last word and the launch icon on one line. */
const NO_WRAP = { whiteSpace: 'nowrap' } as const;

/**
 * A last word longer than this (a bare URL, an identifier) may itself wrap:
 * held whole on one line, it would be wider than a phone and widen the page.
 * Only its last {@link HELD_TAIL} characters then stay with the icon.
 */
export const LONG_WORD = 24;
const HELD_TAIL = 4;

/** The pieces of `children`, with fragments opened up. */
const piecesOf = (children: ReactNode): ReactNode[] =>
  Children.toArray(children).flatMap(child =>
    isValidElement(child) && child.type === Fragment
      ? piecesOf(
          (child as ReactElement<{ children?: ReactNode }>).props.children,
        )
      : [child],
  );

const isText = (piece: ReactNode): piece is string | number =>
  typeof piece === 'string' || typeof piece === 'number';

/**
 * A link's or button's text followed by `NewTabHint`, the icon held to the
 * text's last word so a line never breaks between them and leaves the icon
 * on a line of its own. A long last word (a URL) breaks where its container
 * lets it (`overflow-wrap`), with the icon held to its last characters. Text
 * in several pieces (`{repo}#{number}`) counts as one string.
 *
 * Text is held in one inline box with the icon: in a flex link each piece
 * would be a flex item, which drops the spaces at its ends. Text mixed with
 * elements gets the same box, the icon after its last piece. Elements alone
 * stay the link's flex items, followed by the hint, so one can truncate.
 */
export const WithNewTabHint = ({ children }: { children: ReactNode }) => {
  const pieces = piecesOf(children);
  if (pieces.length > 0 && pieces.every(isText)) {
    const match = pieces.join('').match(/^([\s\S]*\s)?(\S+)\s*$/);
    if (match) {
      const word = match[2];
      const long = word.length > LONG_WORD;
      const held = long ? word.slice(-HELD_TAIL) : word;
      return (
        <span>
          {match[1]}
          {long && word.slice(0, -HELD_TAIL)}
          <span style={NO_WRAP}>
            {held}
            <NewTabHint />
          </span>
        </span>
      );
    }
  }
  if (pieces.some(isText)) {
    return (
      <span>
        {pieces.map((piece, i) => (
          <Fragment key={i}>{piece}</Fragment>
        ))}
        <NewTabHint />
      </span>
    );
  }
  return (
    <>
      {children}
      <NewTabHint />
    </>
  );
};
