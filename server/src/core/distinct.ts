export function distinctBy<T>(items: Iterable<T>, valuesOf: (item: T) => readonly string[]): T[] {
  const seen = new Set<string>();
  return [...items].filter((item) => {
    const key = JSON.stringify(valuesOf(item));
    const isNew = !seen.has(key);
    seen.add(key);
    return isNew;
  });
}
