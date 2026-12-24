export function updateById<T extends { id: string }>(items: readonly T[], id: string, change: (item: T) => T): T[] {
  return items.map((item) => (item.id === id ? change(item) : item));
}

export function patchById<T extends { id: string }>(items: readonly T[], id: string, patch: Partial<T>): T[] {
  return updateById(items, id, (item) => ({ ...item, ...patch }));
}

export function withMember<T>(list: readonly T[], value: T, present: boolean): T[] {
  if (!present) return list.filter((item) => item !== value);
  return list.includes(value) ? [...list] : [...list, value];
}

type ListField<T> = { [K in keyof T]: T[K] extends readonly string[] ? K : never }[keyof T];

export function addToListOf<T extends { id: string }>(items: readonly T[], id: string, field: ListField<T>, value: string): T[] {
  return updateById(items, id, (item) => ({ ...item, [field]: withMember(item[field] as readonly string[], value, true) }));
}

export function removeFromListOf<T extends { id: string }>(items: readonly T[], id: string, field: ListField<T>, value: string): T[] {
  return updateById(items, id, (item) => ({ ...item, [field]: withMember(item[field] as readonly string[], value, false) }));
}
