export const WORKSPACE_PAGES = [
  'inbox',
  'agents',
  'sessions',
  'stages',
  'library',
  'managers',
  'manager-setup',
  'boards',
  'projects',
  'statistics',
  'blind-tests',
  'issues',
  'prevention',
  'experiments',
  'knowledge',
  'designs',
  'docs',
  'settings',
] as const;

export type WorkspacePage = (typeof WORKSPACE_PAGES)[number];

const MANAGER_NAMES: Partial<Record<WorkspacePage, string>> = {
  inbox: 'Inbox Manager',
  agents: 'Agents Manager',
  boards: 'Boards Manager',
  knowledge: 'Knowledge Manager',
  prevention: 'Prevention Manager',
  experiments: 'Experiment Manager',
};

export function managerName(page: WorkspacePage): string {
  const name = MANAGER_NAMES[page];
  if (!name) throw new RangeError(`${page} has no manager`);
  return name;
}
