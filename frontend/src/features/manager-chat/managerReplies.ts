import { criterionDone, type Manager } from '@/domain/managers';
import type { ShownProof } from '@/domain/proofs';
import type { Plan } from '@/features/manager-plan/usePlan';
import type { Ticket } from '@/domain/types';
import { mentions, readPrompt, type ReplyRule } from './replyRules';

export interface DirectionContext {
  manager: Manager;
  proofs: readonly ShownProof[];
  plan: Plan;
  routingSkill: string | null;
  changeGoal: (goal: string) => void;
}

function ticketLines({ open }: Plan, tickets: readonly Ticket[]): string {
  return open
    .filter(({ ticket }) => tickets.includes(ticket))
    .map(({ ticket, label }) => `- ${ticket.key}: ${label.toLowerCase()}`)
    .join('\n');
}

export function directionSummary({ manager, proofs, plan }: DirectionContext): string {
  const done = manager.criteria.filter((item) => criterionDone(item, proofs)).length;
  const lines = [`**Goal:** ${manager.goal}`];
  if (manager.criteria.length > 0) lines.push(`${String(done)} of ${String(manager.criteria.length)} parts of Done when are done.`);
  const { inProgress, canStart } = plan.work;
  if (inProgress.length > 0) lines.push('In progress:', ticketLines(plan, inProgress));
  if (canStart.length > 0) lines.push('Can start:', ticketLines(plan, canStart));
  if (inProgress.length + canStart.length > 0) return lines.join('\n\n');
  if (manager.regularWork.length > 0) {
    lines.push(manager.regularWork.map((item) => `- ${item.work}. Last done ${item.lastDone}.`).join('\n'));
  } else {
    lines.push('Nothing is in progress, and nothing can start.');
  }
  return lines.join('\n\n');
}

function questionsText({ manager }: DirectionContext): string {
  if (manager.questions.length === 0) return 'I have no open questions about the direction.';
  return manager.questions.map(({ question, reason }, index) => `${String(index + 1)}. ${question} ${reason}`).join('\n');
}

function profileText(routingSkill: string | null): string {
  if (routingSkill === null) return 'Every task gets the default run profile of its project, because no skill with rules is chosen.';
  return `I choose the run profile for each task by the rules in \`${routingSkill}\`. When no rule fits, I take the default profile of the project.`;
}

const RULES: readonly ReplyRule<DirectionContext>[] = [
  (prompt, context) => (mentions(prompt, 'open questions', 'your questions') ? questionsText(context) : null),
  (prompt, context) => (mentions(prompt, 'where are we', 'your goal', 'the goal', 'the plan') ? directionSummary(context) : null),
  (prompt, { manager }) =>
    mentions(prompt, 'out of scope') ? manager.outOfScope.map((item) => `- ${item}`).join('\n') || 'Nothing is out of scope yet.' : null,
  (prompt, { routingSkill }) => (mentions(prompt, 'which profile', 'what profile') ? profileText(routingSkill) : null),
];

const beforeColon = (text: string) => text.split(':', 1)[0] ?? text;

export function directionReply(text: string, context: DirectionContext): string | null {
  const goal = /^\s*new goal:\s*(\S.*)$/is.exec(text)?.[1]?.trim();
  if (goal) {
    context.changeGoal(goal);
    return `The goal is now: ${goal}`;
  }
  const prompt = readPrompt(beforeColon(text));
  for (const rule of RULES) {
    const reply = rule(prompt, context);
    if (reply !== null) return reply;
  }
  return null;
}
