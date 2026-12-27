import { type Run, type RunAgentName } from './types';

export interface RunAgentLook {
  name: RunAgentName;
  role: string | null;
}

export const RUN_AGENTS: Record<RunAgentName, RunAgentLook> = {
  Cove: { name: 'Cove', role: null },
  Fern: { name: 'Fern', role: null },
  Nori: { name: 'Nori', role: null },
  Orbit: { name: 'Orbit', role: null },
  Sunny: { name: 'Sunny', role: null },
  Dusk: { name: 'Dusk', role: 'Reviewer' },
  Rune: { name: 'Rune', role: 'Reviewer' },
  Moss: { name: 'Moss', role: 'Reviewer' },
  Pip: { name: 'Pip', role: 'Inbox manager' },
  Ember: { name: 'Ember', role: 'Boards manager' },
};

const REVIEWER: RunAgentName = 'Dusk';

export function runAgent(run: Pick<Run, 'agent' | 'stage' | 'status'>): RunAgentLook {
  const reviewing = run.stage === 'review' && run.status.state !== 'completed';
  return RUN_AGENTS[reviewing ? REVIEWER : run.agent];
}

export function runAgentCaption(run: Pick<Run, 'agent' | 'profile' | 'stage' | 'status'>): string {
  return runAgent(run).role ?? run.profile;
}

export function coordinators(runs: readonly Run[]): RunAgentName[] {
  const counts = new Map<RunAgentName, number>();
  for (const { agent } of runs) counts.set(agent, (counts.get(agent) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
}

export type ReportEvent = 'cancel' | 'pause' | 'resume' | 'continue' | 'approve' | 'changes' | 'reply' | 'allowed' | 'denied' | 'finished';

const REPORTS: Record<ReportEvent, string> = {
  cancel: 'You stopped me before I handed over a commit.',
  pause: 'Paused by you. I keep my place until you say go.',
  resume: 'Back at it, from where I stopped.',
  continue: 'Thanks. I keep going with the extra room you gave me.',
  approve: 'Thanks for the sign-off. I marked this run complete.',
  changes: "I'll revise the patch and send the new commit through both gates.",
  reply: 'Got your answer. I carry on with it.',
  allowed: "You allowed it, so I'm carrying on.",
  denied: "You said no, so I'm looking for another way.",
  finished: 'Finished and handed over. The change is in.',
};

export function reported(run: Run, event: ReportEvent): Run {
  return { ...run, report: REPORTS[event] };
}
