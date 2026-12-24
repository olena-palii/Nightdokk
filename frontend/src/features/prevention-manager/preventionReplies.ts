import { TODAY } from '@/domain/today';
import type { ExperimentRecord, IssueRecord } from '@/domain/types';
import { experimentRecurrences } from '@/features/week-bars/WeekBars';
import { firstReply, mentions, readPrompt, type Prompt } from '@/features/manager-chat/replyRules';

export interface PreventionContext {
  selectedProjectIds: readonly string[];
  visibleIssues: IssueRecord[];
  tagSet: string[];
  experiments: readonly ExperimentRecord[];
  addExperiment: (input: Omit<ExperimentRecord, 'id'>) => string;
}

const isCovered = (experiments: readonly ExperimentRecord[], tag: string) => experiments.some((exp) => exp.issueTags.includes(tag));

function addMeasureReply(prompt: Prompt, context: PreventionContext): string | null {
  const addMatch = /^(?:add|create) measure:\s*(.+)$/i.exec(prompt.text);
  if (!addMatch?.[1]) return null;
  const [titlePart, tagPart] = addMatch[1].split('|').map((s) => s.trim());
  const title = titlePart || 'New prevention measure';
  const targetTag = tagPart ? tagPart.replace(/^tag:\s*/i, '').trim() : (context.tagSet[0] ?? 'general');
  context.addExperiment({
    title,
    category: 'workflow',
    status: 'active',
    startAt: `${TODAY}T11:30`,
    projectIds: [...context.selectedProjectIds],
    agentTags: ['coder', 'reviewer'],
    issueTags: targetTag ? [targetTag] : [],
  });
  return `Added prevention measure "${title}" targeting "${targetTag}".`;
}

function isRecurring(tag: string, context: PreventionContext): boolean {
  const newest = context.experiments.filter((exp) => exp.issueTags.includes(tag)).sort((a, b) => b.startAt.localeCompare(a.startAt))[0];
  return newest !== undefined && experimentRecurrences(newest, context.visibleIssues).length > 0;
}

function recurringReply(prompt: Prompt, context: PreventionContext): string | null {
  if (!mentions(prompt, 'recurring', 'top')) return null;
  const recurring = context.tagSet.filter((tag) => isRecurring(tag, context));
  if (recurring.length === 0) {
    return 'No tags are currently recurring after their newest prevention measure.';
  }
  return `Recurring tags needing stronger prevention: ${recurring.join(', ')}.`;
}

function suggestReply(prompt: Prompt, context: PreventionContext): string | null {
  if (!mentions(prompt, 'suggest')) return null;
  const unprotected = context.tagSet.find((tag) => !isCovered(context.experiments, tag));
  const target = unprotected ?? context.tagSet[0];
  if (!target) return 'No issue tags logged yet.';
  return `Suggested focus: "${target}". Type "add measure: Enforce ${target} check | tag: ${target}" to create a prevention experiment.`;
}

function summaryReply(prompt: Prompt, context: PreventionContext): string | null {
  if (!mentions(prompt, 'summary', 'summarize')) return null;
  const covered = context.tagSet.filter((tag) => isCovered(context.experiments, tag)).length;
  return `Prevention summary: ${String(context.visibleIssues.length)} issues across ${String(context.tagSet.length)} tags (${String(covered)} covered by prevention measures).`;
}

const fallbackReply = (context: PreventionContext) =>
  `Watching ${String(context.tagSet.length)} issue tags. Ask me to "summarize prevention", find "top recurring", or type "add measure: <title> | tag: <tag>".`;

export function preventionReply(prompt: string, context: PreventionContext): string {
  return firstReply(readPrompt(prompt), context, [addMeasureReply, recurringReply, suggestReply, summaryReply], fallbackReply);
}
