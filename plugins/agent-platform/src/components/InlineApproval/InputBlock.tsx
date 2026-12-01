import { Fragment, useMemo } from 'react';
import { makeStyles } from '@material-ui/core';

/** A piece of the laid-out Input: a key, a string value, or anything else. */
export type InputToken = {
  text: string;
  kind: 'key' | 'string' | 'other';
  /** Which string value a string token belongs to (it may span lines). */
  str?: number;
  /** A structural bracket of a non-empty array or object. */
  bracket?: '{' | '[' | '}' | ']';
  /** A line break (only in the flat form the block renders). */
  nl?: true;
};

/**
 * Lays out muster's canonical arguments (`canonicalArguments`, the exact
 * text the arguments hash covers, invisible characters already marked
 * `⟨U+XXXX⟩` by muster) as indented lines. Only whitespace is added: every
 * character of the canonical text stays, escapes included, in order (no
 * parse, so no reordering of keys and no rounding of numbers). A string's
 * `\n` escape stays visible and is followed by a real line break, so a
 * multi-line value reads as lines but cannot pass for further keys: its
 * continuation is part of the same string token, and its quotes stay
 * escaped. Text that is not JSON comes out as it is.
 */
export function layoutInput(canonical: string): InputToken[][] {
  const lines: InputToken[][] = [[]];
  let indent = 0;
  let token: InputToken | undefined;
  let strings = 0;
  const push = (text: string, kind: InputToken['kind']) => {
    if (token && token.kind === kind) {
      token.text += text;
      return;
    }
    token = { text, kind };
    lines[lines.length - 1].push(token);
  };
  const pushBracket = (c: '{' | '[' | '}' | ']') => {
    token = undefined;
    push(c, 'other');
    token!.bracket = c;
    token = undefined;
  };
  const newline = (depth: number) => {
    token = undefined;
    lines.push([]);
    if (depth > 0) {
      push('  '.repeat(depth), 'other');
      token = undefined;
    }
  };
  for (let i = 0; i < canonical.length; i++) {
    const c = canonical[i];
    if (c === '"') {
      // A string: a key when a colon follows it.
      let end = i + 1;
      while (end < canonical.length && canonical[end] !== '"') {
        end += canonical[end] === '\\' ? 2 : 1;
      }
      const kind = canonical[end + 1] === ':' ? 'key' : 'string';
      const sid = kind === 'string' ? strings++ : undefined;
      token = undefined;
      let j = i;
      while (j <= end && j < canonical.length) {
        if (canonical[j] === '\\' && canonical[j + 1] === 'n') {
          push('\\n', kind);
          if (sid !== undefined) {
            token!.str = sid;
          }
          lines.push([]);
          token = undefined;
          j += 2;
          continue;
        }
        const step = canonical[j] === '\\' ? 2 : 1;
        push(canonical.slice(j, j + step), kind);
        if (sid !== undefined) {
          token!.str = sid;
        }
        j += step;
      }
      token = undefined;
      i = end;
      continue;
    }
    if (
      (c === '{' || c === '[') &&
      canonical[i + 1] === (c === '{' ? '}' : ']')
    ) {
      push(c + canonical[i + 1], 'other');
      i++;
      continue;
    }
    if (c === '{' || c === '[') {
      pushBracket(c);
      indent++;
      newline(indent);
      continue;
    }
    if (c === '}' || c === ']') {
      indent = Math.max(0, indent - 1);
      newline(indent);
      pushBracket(c);
      continue;
    }
    if (c === ',') {
      push(c, 'other');
      newline(indent);
      continue;
    }
    if (c === ':') {
      push(': ', 'other');
      continue;
    }
    push(c, 'other');
  }
  return lines;
}

/** Whether muster's canonical arguments carry no argument. */
export function isEmptyInput(canonical: string): boolean {
  const trimmed = canonical.trim();
  return trimmed === '' || trimmed === '{}' || trimmed === 'null';
}

const useStyles = makeStyles(theme => ({
  block: {
    display: 'block',
    margin: 0,
    padding: theme.spacing(0.75, 1),
    border: '1px solid var(--bui-border-1, #c0c0c0)',
    borderRadius: 8,
    // Code, so a code font: every character the digest covers is told apart,
    // `0` from `O` and two spaces from one. The size of the rows around it.
    fontFamily: 'var(--bui-font-monospace, monospace)',
    fontSize: 'inherit',
    color: 'inherit',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
  },
  key: { fontWeight: 600 },
  // A string value, its continuation lines included: the same text as the
  // rest, told apart from keys by its weight and by its quotes and `\n`
  // escapes, which stay visible.
  string: {},
}));

function Pieces({ pieces }: { pieces: InputToken[] }) {
  const classes = useStyles();
  return (
    <>
      {pieces.map((p, i) =>
        p.kind === 'other' ? (
          <Fragment key={i}>{p.text}</Fragment>
        ) : (
          <span
            key={i}
            className={p.kind === 'key' ? classes.key : classes.string}
          >
            {p.text}
          </span>
        ),
      )}
    </>
  );
}

/** The laid-out lines as one stream, a line break piece between lines. */
function flatten(lines: InputToken[][]): InputToken[] {
  const out: InputToken[] = [];
  lines.forEach((line, n) => {
    if (n > 0) {
      out.push({ text: '\n', kind: 'other', nl: true });
    }
    out.push(...line);
  });
  return out;
}

/**
 * The tool's input as one block: muster's canonical arguments, pretty
 * printed, in full. It sits behind *Show details* already, so whoever opens
 * it sees every key and every character; Approve does not wait for it.
 */
export function InputBlock({ canonical }: { canonical: string }) {
  const classes = useStyles();
  const pieces = useMemo(() => flatten(layoutInput(canonical)), [canonical]);
  if (isEmptyInput(canonical)) {
    return <span data-testid="approval-input">none</span>;
  }
  return (
    <div data-testid="approval-input">
      <pre className={classes.block}>
        <Pieces pieces={pieces} />
      </pre>
    </div>
  );
}
