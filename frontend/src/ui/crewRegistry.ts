const workers = ['Fern', 'Orbit', 'Nori', 'Bolt', 'Peach', 'Cove', 'Dusk', 'Sunny', 'Rune', 'Moss', 'Finn'] as const;
export const crewMembers = ['Quill', 'Pip', 'Byte', 'Ember', 'Scout', 'Nova', 'Mochi', ...workers] as const;
export type CrewMember = (typeof crewMembers)[number];

export const PAGE_OWNERS = {
  inbox: 'Pip',
  agents: 'Byte',
  sessions: 'Byte',
  stages: 'Byte',
  library: 'Byte',
  managers: 'Byte',
  boards: 'Ember',
  projects: 'Ember',
  docs: 'Quill',
  statistics: 'Mochi',
  'blind-tests': 'Mochi',
  issues: 'Scout',
  prevention: 'Scout',
  experiments: 'Nova',
  knowledge: 'Quill',
  designs: 'Quill',
} as const satisfies Record<string, CrewMember>;

export type OwnedPage = keyof typeof PAGE_OWNERS;
export type NavPage = OwnedPage | 'settings';

export function ownerOf(page: OwnedPage): CrewMember {
  return PAGE_OWNERS[page];
}

const MANAGER_TOPICS: Partial<Record<OwnedPage, string>> = {
  inbox: 'Inbox Manager',
  agents: 'Agents Manager',
  boards: 'Boards Manager',
  knowledge: 'Knowledge Manager',
  prevention: 'Prevention Manager',
  experiments: 'Experiment Manager',
};

function hasManager(page: OwnedPage): boolean {
  return page in MANAGER_TOPICS;
}

export function managerName(page: OwnedPage): string {
  if (!hasManager(page)) throw new RangeError(`${page} has no manager`);
  return `${ownerOf(page)} · ${MANAGER_TOPICS[page] ?? ''}`;
}
