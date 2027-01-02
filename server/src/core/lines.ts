const isInformationSeparator = (character: string): boolean => character >= '\x1c' && character <= '\x1f';

export const isBlank = (character: string): boolean => isInformationSeparator(character) || /^\p{White_Space}$/u.test(character);

export function strip(text: string): string {
  const characters = Array.from(text);
  const isShown = (character: string): boolean => !isBlank(character);
  const start = characters.findIndex(isShown);
  return start === -1 ? '' : characters.slice(start, characters.findLastIndex(isShown) + 1).join('');
}

export function linesOf(text: string): string[] {
  const plain = ['\r\n', '\x1c', '\x1d', '\x1e'].reduce((found, end) => found.replaceAll(end, '\n'), text);
  const lines = plain.split(/[\n\r\v\f\u0085\u2028\u2029]/);
  return lines.at(-1) === '' ? lines.slice(0, -1) : lines;
}
