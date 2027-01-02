const LOG_LINES = 5000;
const LOG_CHARACTERS = 1024 * 1024;

const ownCopy = (text: string): string => Buffer.from(text, 'utf16le').toString('utf16le');

const withoutLineEnd = (line: string): string => (line.endsWith('\n') ? line.slice(0, -1) : line);

export class LogEnd {
  readonly #lines: string[] = [];
  #characters = 0;

  add(line: string): void {
    const text = withoutLineEnd(line);
    const kept = text.length > LOG_CHARACTERS ? ownCopy(text.slice(-LOG_CHARACTERS)) : text;
    this.#lines.push(kept);
    this.#characters += kept.length;
    while (this.#hasSpareLine()) this.#characters -= this.#lines.shift()?.length ?? 0;
  }

  get lines(): readonly string[] {
    return this.#lines;
  }

  #hasSpareLine(): boolean {
    return this.#lines.length > LOG_LINES || this.#characters - (this.#lines[0]?.length ?? 0) >= LOG_CHARACTERS;
  }
}
