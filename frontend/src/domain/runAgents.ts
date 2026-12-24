import { type Run, type RunAgentName } from './types';

export interface RunAgentCharacter {
  name: RunAgentName;
  role: string | null;
  bio: string;
}

export const RUN_AGENTS: Record<RunAgentName, RunAgentCharacter> = {
  Cove: {
    name: 'Cove',
    role: null,
    bio: 'I keep the queue moving and hand each run to whoever fits it. Nobody gets a shortcut past the gates.',
  },
  Fern: { name: 'Fern', role: null, bio: 'I make retries boring. If a request lands twice, you should still get one receipt.' },
  Nori: { name: 'Nori', role: null, bio: 'My mouse is unplugged until every dialog works with a keyboard.' },
  Orbit: { name: 'Orbit', role: null, bio: 'Give me the logs and a reproducible failure. I bring the stopwatch.' },
  Sunny: { name: 'Sunny', role: null, bio: 'I am new on the shift. I write the page you open when you forget how something works.' },
  Dusk: { name: 'Dusk', role: 'Reviewer', bio: 'I look for the case nobody put in the happy path. Then I file it.' },
  Rune: { name: 'Rune', role: 'Reviewer', bio: 'I read every line twice and say what I see, even the small things.' },
  Moss: { name: 'Moss', role: 'Reviewer', bio: 'I file few issues, and each one comes with the test that proves it.' },
  Pip: { name: 'Pip', role: 'Inbox manager', bio: 'I read your letters to yourself and file each one where it belongs.' },
  Ember: { name: 'Ember', role: 'Boards manager', bio: 'I keep the boards honest: every card has an owner and a next step.' },
};

const REVIEWER: RunAgentName = 'Dusk';

export function runAgent(run: Pick<Run, 'agent' | 'stage' | 'status'>): RunAgentCharacter {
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
