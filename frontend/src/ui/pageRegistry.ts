export const WORKSPACE_PAGES = [
  'home',
  'agents',
  'sessions',
  'stages',
  'library',
  'managers',
  'project-setup',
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
  'history',
  'settings',
] as const;

export type WorkspacePage = (typeof WORKSPACE_PAGES)[number];
