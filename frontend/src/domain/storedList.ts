export function parseStoredList(stored: string | null, what: string): string[] {
  if (!stored) return [];
  const parsed: unknown = JSON.parse(stored);
  if (!Array.isArray(parsed) || !parsed.every((item): item is string => typeof item === 'string')) {
    throw new Error(`Invalid ${what} in session storage`);
  }
  return parsed;
}
