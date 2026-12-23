/**
 * A value as JSON on one line, cut at `max` characters. Stops writing there:
 * YAML aliases nest a few hundred bytes into a value too large to write out.
 */
export function preview(value: unknown, max = 80): string {
  let text = '';
  const write = (entry: unknown): void => {
    if (text.length > max) {
      return;
    }
    if (typeof entry === 'string') {
      text += JSON.stringify(entry.slice(0, max + 1));
    } else if (Array.isArray(entry)) {
      text += '[';
      for (let i = 0; i < entry.length && text.length <= max; i++) {
        text += i > 0 ? ', ' : '';
        write(entry[i]);
      }
      text += ']';
    } else if (typeof entry === 'object' && entry !== null) {
      text += '{';
      let isFirst = true;
      for (const key in entry) {
        if (Object.hasOwn(entry, key) && text.length <= max) {
          text += `${isFirst ? '' : ', '}${JSON.stringify(key.slice(0, max + 1))}: `;
          write((entry as Record<string, unknown>)[key]);
          isFirst = false;
        }
      }
      text += '}';
    } else {
      text += String(entry);
    }
  };
  write(value);
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
