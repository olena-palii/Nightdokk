import type { InboxItem } from './types';

export function inboxTitle(item: InboxItem): string {
  if (item.text) return item.text;
  const [first, ...rest] = item.images ?? [];
  if (!first) return 'Untitled';
  return rest.length > 0 ? `${first.name} and ${String(rest.length)} more` : first.name;
}
