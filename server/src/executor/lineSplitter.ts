import type { Buffer } from 'node:buffer';
import { Buffer as Bytes } from 'node:buffer';

const NEWLINE = 0x0a;

export function lineSplitter(maxBytes: number, onLine: (line: string) => void): (chunk: Buffer) => void {
  let parts: Buffer[] = [];
  let size = 0;

  const add = (part: Buffer): void => {
    size += part.length;
    if (size > maxBytes) throw new Error(`A message is longer than ${String(maxBytes)} bytes`);
    parts.push(part);
  };

  return (chunk) => {
    let start = 0;
    for (let end = chunk.indexOf(NEWLINE); end !== -1; end = chunk.indexOf(NEWLINE, start)) {
      add(chunk.subarray(start, end));
      const line = Bytes.concat(parts).toString('utf8');
      parts = [];
      size = 0;
      start = end + 1;
      onLine(line);
    }
    add(chunk.subarray(start));
  };
}
