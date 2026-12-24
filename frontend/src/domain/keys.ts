export type KeySequences = Readonly<Record<string, number>>;

const KEY_PATTERN = /^([A-Za-z][A-Za-z0-9]*)-([1-9]\d*)$/;

export function formatKey(prefix: string, number: number): string {
  return `${prefix}-${String(number)}`;
}

export function parseKey(text: string): { prefix: string; number: number } | null {
  const match = KEY_PATTERN.exec(text.trim());
  if (!match?.[1] || !match[2]) return null;
  return { prefix: match[1].toUpperCase(), number: Number(match[2]) };
}

export function keySequences(keys: Iterable<string>): KeySequences {
  const seen = new Set<string>();
  const next: Record<string, number> = {};
  for (const key of keys) {
    const parsed = parseKey(key);
    if (!parsed || formatKey(parsed.prefix, parsed.number) !== key) throw new Error(`Malformed key ${key}`);
    if (seen.has(key)) throw new Error(`Key ${key} is used twice`);
    seen.add(key);
    next[parsed.prefix] = Math.max(next[parsed.prefix] ?? 1, parsed.number + 1);
  }
  return next;
}

export function takeKey(sequences: KeySequences, prefix: string): [key: string, sequences: KeySequences] {
  const number = sequences[prefix] ?? 1;
  return [formatKey(prefix, number), { ...sequences, [prefix]: number + 1 }];
}

export function matchesSearch(query: string, key: string, texts: readonly string[]): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  if (parseKey(normalized)) return key.toLowerCase() === normalized;
  return [key, ...texts].some((text) => text.toLowerCase().includes(normalized));
}

export function findByKey<T extends { key: string }>(items: readonly T[], typed: string): T | undefined {
  const parsed = parseKey(typed);
  if (!parsed) return undefined;
  const key = formatKey(parsed.prefix, parsed.number);
  return items.find((item) => item.key === key);
}
