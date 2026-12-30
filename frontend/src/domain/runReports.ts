import type { Run } from './types';

type RoleFields = Pick<Run, 'agentOf' | 'category' | 'stage' | 'status'>;

export function runRole({ agentOf, category, stage, status }: RoleFields): 'Manager' | 'Reviewer' | null {
  if (agentOf) return null;
  if (category === 'manager') return 'Manager';
  return stage === 'review' && status.state !== 'completed' ? 'Reviewer' : null;
}

export function runCaption(run: RoleFields & Pick<Run, 'profile'>): string {
  return runRole(run) ?? run.profile;
}

export type ReportEvent =
  | 'planning'
  | 'plan_question'
  | 'plan_ready'
  | 'plan_approved'
  | 'cancel'
  | 'pause'
  | 'resume'
  | 'continue'
  | 'approve'
  | 'changes'
  | 'reply'
  | 'allowed'
  | 'denied'
  | 'finished';

const REPORTS: Record<ReportEvent, string> = {
  planning: "I'm reading the code before I ask you about the plan.",
  plan_question: 'I need an answer from you before I can write the plan.',
  plan_ready: 'The plan is ready. I start when you approve it.',
  plan_approved: 'You approved the plan. I start as soon as an agent is free.',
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
