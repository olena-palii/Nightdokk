import { TODAY } from '@/domain/today';
import type { ExperimentRecord, IssueRecord } from '@/domain/types';
import { experimentRecurrences } from '@/features/week-bars/WeekBars';
import { firstReply, mentions, readPrompt, type Prompt } from '@/features/manager-chat/replyRules';

export interface ExperimentContext {
  reportExperiment: ExperimentRecord | null;
  visibleExperiments: ExperimentRecord[];
  issues: readonly IssueRecord[];
  selectedProjectIds: readonly string[];
  addExperiment: (input: Omit<ExperimentRecord, 'id'>) => string;
  updateExperiment: (id: string, input: Omit<ExperimentRecord, 'id'>) => void;
}

function parseIssueTags(tagsPart: string | undefined): string[] {
  if (!tagsPart) return [];
  return tagsPart
    .replace(/^tags:\s*/i, '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}

function createReply(prompt: Prompt, context: ExperimentContext): string | null {
  const createMatch = /^(?:create|add) experiment:\s*(.+)$/i.exec(prompt.text);
  if (!createMatch?.[1]) return null;
  const [titlePart, tagsPart] = createMatch[1].split('|').map((s) => s.trim());
  const title = titlePart || 'New experiment';
  const issueTags = parseIssueTags(tagsPart);
  context.addExperiment({
    title,
    category: 'workflow',
    status: 'active',
    startAt: `${TODAY}T11:30`,
    projectIds: [...context.selectedProjectIds],
    agentTags: ['coder'],
    issueTags,
  });
  return `Created experiment "${title}"${issueTags.length > 0 ? ` targeting ${issueTags.join(', ')}` : ' (workflow-only)'}.`;
}

function editReply(prompt: Prompt, context: ExperimentContext): string | null {
  const editMatch = /^(?:edit|rename) experiment:\s*(.+)$/i.exec(prompt.text);
  if (!editMatch?.[1]) return null;
  const target = context.visibleExperiments[0];
  if (!target) {
    return 'No visible experiments to edit yet.';
  }
  const nextTitle = editMatch[1].trim();
  context.updateExperiment(target.id, {
    title: nextTitle,
    category: target.category,
    status: target.status,
    startAt: target.startAt,
    endAt: target.endAt,
    projectIds: target.projectIds,
    agentTags: target.agentTags,
    issueTags: target.issueTags,
    notes: target.notes,
  });
  return `Renamed "${target.title}" to "${nextTitle}".`;
}

function describeReport(experiment: ExperimentRecord, issues: readonly IssueRecord[]): string {
  if (experiment.issueTags.length === 0) {
    return `Report "${experiment.title}": workflow-only experiment (no issue tags targeted).`;
  }
  const expIssues = issues.filter(
    (issue) =>
      (experiment.projectIds.length === 0 || experiment.projectIds.includes(issue.projectId)) &&
      issue.tags.some((tag) => experiment.issueTags.includes(tag)),
  );
  const recurred = experimentRecurrences(experiment, issues).length;
  return `Report "${experiment.title}": ${String(expIssues.length)} matching issues across ${experiment.issueTags.join(', ')}, ${String(recurred)} post-start recurrences.`;
}

function describeReports(experiments: readonly ExperimentRecord[], issues: readonly IssueRecord[]): string {
  const withTags = experiments.filter((exp) => exp.issueTags.length > 0);
  const recurredCount = withTags.filter((exp) => experimentRecurrences(exp, issues).length > 0).length;
  const workflowOnly = experiments.length - withTags.length;
  return `Report summary: ${String(experiments.length)} experiments (${String(withTags.length)} tracking issue tags, ${String(workflowOnly)} workflow-only). ${String(recurredCount)} showed post-start recurrences.`;
}

function reportReply(prompt: Prompt, context: ExperimentContext): string | null {
  if (!mentions(prompt, 'report')) return null;
  return context.reportExperiment
    ? describeReport(context.reportExperiment, context.issues)
    : describeReports(context.visibleExperiments, context.issues);
}

function summaryReply(prompt: Prompt, context: ExperimentContext): string | null {
  if (!mentions(prompt, 'summary', 'summarize')) return null;
  const latest = context.visibleExperiments[0];
  if (!latest) {
    return 'No experiments match the selected projects.';
  }
  return `${String(context.visibleExperiments.length)} experiments active. Latest: "${latest.title}" (started ${latest.startAt.replace('T', ' ')}).`;
}

const fallbackReply = (context: ExperimentContext) =>
  `Watching ${String(context.visibleExperiments.length)} experiments. Ask me to "summarize report", or type "create experiment: <title> | tags: <tag1, tag2>" or "edit experiment: <new title>".`;

export function experimentReply(prompt: string, context: ExperimentContext): string {
  return firstReply(readPrompt(prompt), context, [createReply, editReply, reportReply, summaryReply], fallbackReply);
}
