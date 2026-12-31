const REFERENCE = /\b(?:(?:run|proof|design|session)-\d+|[A-Z][A-Z0-9]*-[1-9]\d*|[a-z]+(?:-[a-z]+)+)\b/g;

export interface TextPart {
  text: string;
  reference: boolean;
}

export function splitReferences(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of text.matchAll(REFERENCE)) {
    if (match.index > end) parts.push({ text: text.slice(end, match.index), reference: false });
    parts.push({ text: match[0], reference: true });
    end = match.index + match[0].length;
  }
  if (end < text.length) parts.push({ text: text.slice(end), reference: false });
  return parts;
}
