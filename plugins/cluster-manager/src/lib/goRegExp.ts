/** `[[:name:]]` classes as the inside of a JavaScript class. */
const POSIX_CLASSES: Record<string, string> = {
  alnum: '0-9A-Za-z',
  alpha: 'A-Za-z',
  digit: '0-9',
  lower: 'a-z',
  upper: 'A-Z',
  word: '\\w',
  xdigit: '0-9A-Fa-f',
  space: '\\t\\n\\v\\f\\r ',
};

/** Go's `\s`: ASCII, and without the vertical tab. */
const GO_SPACE = '\\t\\n\\f\\r ';

/**
 * A pattern of Go's `regexp`, which cluster-manager checks a schema's
 * patterns with, as a JavaScript one that matches the same; `undefined`
 * where there is none to be sure of. JavaScript reads some of Go's escapes
 * as plain letters (`\A`, `\p{L}`), so what is not known here is not guessed.
 */
export function goRegExp(pattern: string): RegExp | undefined {
  const isCaseInsensitive = pattern.startsWith('(?i)');
  const source = isCaseInsensitive ? pattern.slice(4) : pattern;
  const translated = translate(source);
  if (translated === undefined) {
    return undefined;
  }
  try {
    return new RegExp(translated, isCaseInsensitive ? 'iu' : 'u');
  } catch {
    return undefined;
  }
}

function translate(source: string): string | undefined {
  let out = '';
  let inClass = false;
  let rest = source;
  const take = (length: number, written: string) => {
    out += written;
    rest = rest.slice(length);
  };
  while (rest) {
    if (rest.startsWith('\\')) {
      const [length, written] = translateEscape(rest, inClass) ?? [];
      if (length === undefined || written === undefined) {
        return undefined;
      }
      take(length, written);
    } else if (inClass) {
      const posix = /^\[:(\w+):\]/.exec(rest);
      if (posix) {
        if (!Object.hasOwn(POSIX_CLASSES, posix[1])) {
          return undefined;
        }
        take(posix[0].length, POSIX_CLASSES[posix[1]]);
      } else if (rest.startsWith('[')) {
        // `[:^name:]` is Go's too.
        if (rest.startsWith('[:')) {
          return undefined;
        }
        take(1, '\\[');
      } else {
        inClass = !rest.startsWith(']');
        take(1, rest[0]);
      }
    } else if (rest.startsWith('[')) {
      // A `]` that comes first is a literal one.
      const [opening, negated, bracket] = /^\[(\^?)(\]?)/.exec(rest)!;
      inClass = true;
      take(opening.length, `[${negated}${bracket && '\\]'}`);
    } else if (rest.startsWith('(?')) {
      const group = /^\(\?(?::|P?<(?=\w))/.exec(rest);
      if (!group) {
        return undefined;
      }
      take(group[0].length, group[0].replace('P', ''));
    } else if (rest.startsWith('{')) {
      const repeat = /^\{\d+(,\d*)?\}/.exec(rest);
      take(repeat ? repeat[0].length : 1, repeat ? repeat[0] : '\\{');
    } else if (/^[\]}]/.test(rest)) {
      take(1, `\\${rest[0]}`);
    } else if (rest.startsWith('.')) {
      take(1, '[^\\n]');
    } else {
      take(1, rest[0]);
    }
  }
  return out;
}

/** The escape a text starts with: its length, and how JavaScript writes it. */
function translateEscape(
  text: string,
  inClass: boolean,
): [number, string] | undefined {
  const property = /^\\([pP])(?:(\w)|\{(\w+)\})/.exec(text);
  if (property) {
    const name = property[2] ?? property[3];
    // A general category, or else a script.
    const value = name.length <= 2 ? name : `Script=${name}`;
    return [property[0].length, `\\${property[1]}{${value}}`];
  }
  const hex = /^\\x(?:([0-9A-Fa-f]{2})|\{([0-9A-Fa-f]+)\})/.exec(text);
  if (hex) {
    return [hex[0].length, `\\u{${hex[1] ?? hex[2]}}`];
  }
  const char = text[1];
  if (char === undefined) {
    return undefined;
  }
  if (/[dDwWtnrfv]/.test(char)) {
    return [2, `\\${char}`];
  }
  if (char === 's') {
    return [2, inClass ? GO_SPACE : `[${GO_SPACE}]`];
  }
  if (!inClass) {
    const outside: Record<string, string> = {
      S: `[^${GO_SPACE}]`,
      b: '\\b',
      B: '\\B',
      A: '^',
      z: '$',
    };
    if (Object.hasOwn(outside, char)) {
      return [2, outside[char]];
    }
  }
  // Go escapes any ASCII punctuation; JavaScript only what is syntax.
  if (/[!-/:-@[-`{-~]/.test(char)) {
    const isSyntax = /[\^$\\.*+?()[\]{}|/]/.test(char);
    return [2, isSyntax || (inClass && char === '-') ? `\\${char}` : char];
  }
  return undefined;
}
