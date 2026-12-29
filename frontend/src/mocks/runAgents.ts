import type { Run } from '@/domain/types';
import { DEFAULT_PROFILE, DOUBLE_REVIEW, LOW_COST } from './profiles';

type AgentSeed = Pick<Run, 'agent' | 'report' | 'profile'>;

export const RUN_AGENT_SEEDS: Record<string, AgentSeed> = {
  'run-105': {
    agent: 'Fern', profile: DEFAULT_PROFILE,
    report: 'The two roundings disagree by one cent per row. I need your call on which one the export should keep.',
  },
  'run-106': {
    agent: 'Orbit', profile: DOUBLE_REVIEW,
    report: 'Idle worktrees pile up after a crash. I can keep them for a day or drop them at once. Which do you want?',
  },
  'run-104': {
    agent: 'Nori', profile: DEFAULT_PROFILE,
    report: 'The prototype is split into modules. I need to know where the gallery should open before I wire the last route.',
  },
  'run-103': {
    agent: 'Fern', profile: DEFAULT_PROFILE,
    report: 'Mixed-currency rows are rejected with the row number in the message. The pull request is ready for you.',
  },
  'run-102': {
    agent: 'Orbit', profile: DEFAULT_PROFILE,
    report: "I'm hammering the backup with concurrent writes and checking every snapshot restores to a consistent state.",
  },
  'run-101': {
    agent: 'Nori', profile: DEFAULT_PROFILE,
    report: "The chime clips at the attack. I paused on the Codex quota and I'll continue the moment it resets.",
  },
  'run-107': {
    agent: 'Nori', profile: DOUBLE_REVIEW,
    report: "The patch marks every P0 and P1 finding. I'm checking each one against the diff before I file my review.",
  },
  'run-108': {
    agent: 'Fern', profile: DEFAULT_PROFILE,
    report: 'The container ran out of memory while I was batching notifications. I stopped before handing over a commit.',
  },
  'run-109': { agent: 'Nori', profile: LOW_COST, report: "The plan for the volume slider is approved. I'm waiting for a free worker." },
  'run-110': { agent: 'Nori', profile: DEFAULT_PROFILE, report: 'The review fix for the hover colors is ready. I need your permission to push it.' },
  'run-111': { agent: 'Nori', profile: DEFAULT_PROFILE, report: 'Light and dark palettes share one set of tokens now. Merged.' },
  'run-112': { agent: 'Nori', profile: DEFAULT_PROFILE, report: 'The acceptance criteria render as a checklist on the report. Merged.' },
  'run-113': { agent: 'Nori', profile: DEFAULT_PROFILE, report: 'Runs that wait for an answer now have an inline reply box. Merged.' },
  'run-120': { agent: 'Fern', profile: DEFAULT_PROFILE, report: 'You stopped me while I compared the totals with the statement.' },
  'run-114': { agent: 'Fern', profile: DEFAULT_PROFILE, report: "Re-importing a statement no longer doubles rows. The main branch changed the same lines, so I'm merging it and answering two review comments." },
  'run-115': {
    agent: 'Nori', profile: DEFAULT_PROFILE,
    report: 'Account names show in the transfer list. The main branch changed the same lines after my checks passed, so I can fix the conflict when you say so.',
  },
  'run-116': {
    agent: 'Nori', profile: DEFAULT_PROFILE,
    report: 'The account list shows the last used account first. I resolved the conflict you sent me back for, and every check passed again.',
  },
  'run-117': {
    agent: 'Fern', profile: DOUBLE_REVIEW,
    report: "A refund split into three payments still doesn't match. Verify sent my work back, and I'm out of rounds.",
  },
  'run-118': { agent: 'Cove', profile: DEFAULT_PROFILE, report: 'The history groups by day. I stopped at the $5.00 budget while checking the grouped list.' },
  'run-119': { agent: 'Cove', profile: DEFAULT_PROFILE, report: 'The backup time shows in Settings and the pull request is open. CI cannot start until the minutes reset.' },
  'run-121': { agent: 'Orbit', profile: DEFAULT_PROFILE, report: "I'm reading how chimes end before I ask you about the plan." },
  'run-122': { agent: 'Orbit', profile: DEFAULT_PROFILE, report: 'I need one answer from you before I can write the plan.' },
  'run-123': { agent: 'Orbit', profile: DEFAULT_PROFILE, report: 'The plan is ready. I start when you approve it.' },
  'desk-7f3a': { agent: 'Cove', profile: DEFAULT_PROFILE, report: "I'm waiting for a permission in Claude Desktop before I touch the release notes script." },
  'term-91c2': { agent: 'Orbit', profile: DEFAULT_PROFILE, report: 'The statement parser re-reads the file once per row. I explained it in the terminal.' },
  'desk-2c18': { agent: 'Fern', profile: DEFAULT_PROFILE, report: 'The settings export command has its new name. I updated its help text in Claude Desktop.' },
  'mgr-inbox': { agent: 'Pip', profile: DEFAULT_PROFILE, report: "I'm triaging your inbox." },
  'mgr-boards': { agent: 'Ember', profile: DEFAULT_PROFILE, report: "I'm watching the boards." },
};

export const DEFAULT_RUN_AGENT: AgentSeed = { agent: 'Cove', profile: DEFAULT_PROFILE, report: "I'm getting started on this run." };

export function seedAgent(id: string): AgentSeed {
  return RUN_AGENT_SEEDS[id] ?? DEFAULT_RUN_AGENT;
}

const PROJECT_AGENT: Record<string, AgentSeed['agent']> = { 'nightdokk': 'Nori', 'grand-capital': 'Fern', 'orbit-audio': 'Orbit' };

const FINISHED_REPORT: Record<string, string> = {
  completed: 'Finished and handed over. The change is in.',
  failed: 'I stopped when a check failed and could not get past it.',
  cancelled: 'You stopped me before I handed over a commit.',
};

const DOERS: readonly AgentSeed['agent'][] = ['Nori', 'Fern', 'Orbit'];

export function fallbackAgent(seed: {
  projectId: string;
  status: { state: string };
  steps?: readonly { agent: string | null }[];
  findings?: readonly { foundBy: string | null }[];
}): AgentSeed {
  const reviewers = new Set(seed.findings?.map((finding) => finding.foundBy));
  const planned = seed.steps?.[0]?.agent === 'architect';
  const usual = planned ? 'Cove' : (PROJECT_AGENT[seed.projectId] ?? DEFAULT_RUN_AGENT.agent);
  const agent = [usual, ...DOERS].find((name) => !reviewers.has(name)) ?? usual;
  return { agent, profile: DEFAULT_PROFILE, report: FINISHED_REPORT[seed.status.state] ?? DEFAULT_RUN_AGENT.report };
}
