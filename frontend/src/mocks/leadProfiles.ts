import type { HelperAgent, LeadProfile } from '@/domain/leadSetup';

export const DEFAULT_LEAD_PROFILE = 'Coding';

const HELPER = { enabled: true, effort: 'medium', fallback: null, limits: { maxMinutes: 10, maxTokens: 30_000 } } as const;

const HELPERS: readonly HelperAgent[] = [
  {
    ...HELPER,
    id: 'design-reviewer',
    name: 'Design reviewer',
    does: 'Looks for gaps and unclear places. Checks every design before its approval.',
    required: true,
    model: 'claude-opus',
    effort: 'high',
    agent: 'reviewer',
    skills: ['design-review'],
  },
  {
    ...HELPER,
    id: 'bug-investigator',
    name: 'Bug investigator',
    does: 'Finds which change broke something. It only looks.',
    model: 'claude-opus',
    agent: 'investigator',
    skills: ['issue-patterns', 'repo-search'],
  },
  {
    ...HELPER,
    id: 'researcher',
    name: 'Researcher',
    does: 'Searches the internet, reads how other products do it, and compares.',
    model: 'claude-sonnet',
    agent: 'researcher',
    skills: ['note-linking', 'repo-search'],
  },
  {
    ...HELPER,
    id: 'picture-maker',
    name: 'Picture maker',
    does: 'Makes the pictures for a design: it changes the page in its own copy, takes the picture and marks what is new.',
    model: 'claude-sonnet',
    agent: 'picture-maker',
    skills: ['design-pictures'],
  },
];

export const LEAD_PROFILES: readonly LeadProfile[] = [
  {
    name: DEFAULT_LEAD_PROFILE,
    model: 'claude-opus',
    effort: 'medium',
    agent: 'project-lead',
    approver: 'auto',
    rollbacks: 'auto',
    skills: ['manager-records', 'repo-search', 'task-planning'],
    helpers: HELPERS,
  },
  {
    name: 'Game development',
    model: 'gpt-sol',
    effort: 'medium',
    agent: 'project-lead',
    approver: 'auto',
    rollbacks: 'auto',
    skills: ['manager-records', 'task-planning'],
    helpers: HELPERS,
  },
  {
    name: 'Money',
    model: 'claude-opus',
    effort: 'high',
    agent: 'project-lead',
    approver: 'you',
    rollbacks: 'you',
    skills: ['manager-records', 'repo-search', 'task-planning'],
    helpers: HELPERS,
  },
];

export const LEAD_CHOICES: Readonly<Record<string, string>> = { 'grand-capital': 'Money' };
