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
  'notes',
  'designs',
  'docs',
  'settings',
] as const;

export type WorkspacePage = (typeof WORKSPACE_PAGES)[number];
