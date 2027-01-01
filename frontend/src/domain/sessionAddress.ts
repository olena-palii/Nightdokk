const SESSION_TABS = ['chat', 'overview'] as const;
export type SessionDetailTab = (typeof SESSION_TABS)[number];

export const sessionDetailTab = (tab: string | undefined): SessionDetailTab => SESSION_TABS.find((id) => id === tab) ?? 'chat';

export const sessionAddress = (id: string, tab: SessionDetailTab) => `#/session/${encodeURIComponent(id)}/${tab}`;

export function sessionAt(address: string): { id: string; tab: SessionDetailTab } | null {
  const [, id, tab] = /^#\/session\/([^/?]+)(?:\/(\w+))?/.exec(address) ?? [];
  if (id === undefined) return null;
  try {
    return { id: decodeURIComponent(id), tab: sessionDetailTab(tab) };
  } catch {
    return null;
  }
}
