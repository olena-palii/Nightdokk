import { criterionDone, type Manager } from '@/domain/managers';
import type { PlanWave } from '@/domain/planWaves';
import { mentions, readPrompt, type ReplyRule } from './replyRules';

export interface DirectionContext {
  manager: Manager;
  current: PlanWave | null;
  routingSkill: string | null;
  changeGoal: (goal: string) => void;
}

export function directionSummary({ manager, current }: DirectionContext): string {
  const done = manager.criteria.filter((item) => criterionDone(item, manager.proofs)).length;
  const lines = [`**Goal:** ${manager.goal}`];
  if (manager.criteria.length > 0) lines.push(`${String(done)} of ${String(manager.criteria.length)} parts of Done when are done.`);
  if (current) {
    lines.push(`Wave ${String(current.number)}:`, current.rows.map((row) => `- ${row.ticket}: ${row.label.toLowerCase()}`).join('\n'));
  } else if (manager.regularWork.length > 0) {
    lines.push(manager.regularWork.map((item) => `- ${item.work}. Last done ${item.lastDone}.`).join('\n'));
  } else {
    lines.push('There is no wave in work.');
  }
  return lines.join('\n\n');
}

function questionsText({ manager }: DirectionContext): string {
  if (manager.questions.length === 0) return 'I have no open questions about the direction.';
  return manager.questions.map(({ question, reason }, index) => `${String(index + 1)}. ${question} ${reason}`).join('\n');
}

function profileText(routingSkill: string | null): string {
  if (routingSkill === null) return 'Every task gets the default orchestrator profile, because no skill with rules is chosen.';
  return `I choose the orchestrator profile for each task by the rules in \`${routingSkill}\`. When no rule fits, I take the default profile.`;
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
