import { runCounts } from '@/domain/runCounts';
import type { IssueRecord, Run } from '@/domain/types';

import { firstReply, mentions, readPrompt, type Prompt } from '@/features/manager-chat/replyRules';
import { changesRequested } from '@/features/pr-problems/PrReviewActions';
import { describeCosts, describeLoops, describeMerge, describeNeeds, describeRun, describeStuck } from './agentReplies';
import type { PrDecision } from '@/store/runs';

export interface AgentActions {
  replyToRun: (runId: string, reply: string) => void;
  addRunIssue: (runId: string, input: Pick<IssueRecord, 'title' | 'severity' | 'tags'>) => void;
  decidePr: (runId: string, decision: PrDecision) => void;
  pauseRun: (runId: string) => void;
  resumeRun: (runId: string) => void;
}

export interface AgentsContext {
  visibleRuns: readonly Run[];
  activeRun: Run | null;
  actions: AgentActions;
}

interface TargetContext extends AgentsContext {
  run: Run | null;
  named: boolean;
  command: RegExpExecArray | null;
}

const COMMAND_RE = /^(reply|log issue|request changes)(?:\s+((?:run|session)-\d+))?:\s*(.+)$/is;

const archivedReply = (run: Run) => `${run.id} is archived and read-only.`;

function sendReply(run: Run, text: string, actions: AgentActions): string {
  if (run.status.state !== 'waiting_input') return `${run.id} is not waiting for an answer.`;
  if (run.status.reason === 'auth') return `${run.id} waits for a sign-in. Sign in under Settings, Accounts.`;
  if (run.status.reason === 'plan_approval') return `${run.id} has a plan to approve. Approve it or ask for a change in its chat.`;
  actions.replyToRun(run.id, text);
  return run.planning ? `Sent your answer to ${run.id}. It goes on with the plan.` : `Sent your reply to ${run.id}. It is working again.`;
}

function runCommand(command: string, run: Run, text: string, actions: AgentActions): string {
  if (run.archived && command !== 'log issue') return archivedReply(run);
  switch (command) {
    case 'reply':
      return sendReply(run, text, actions);
    case 'log issue':
      actions.addRunIssue(run.id, { title: text, severity: 'P2', tags: [] });
      return `Logged "${text}" for ${run.id} as P2.`;
    default:
      if (run.pr?.review !== 'awaiting_you') return `${run.id} is not waiting for your review.`;
      actions.decidePr(run.id, changesRequested(run.pr, run.base, text));
      return `Sent ${run.id} back to Work: ${text}`;
  }
}

function commandReply(_prompt: Prompt, ctx: TargetContext): string | null {
  const name = ctx.command?.[1]?.toLowerCase();
  const text = ctx.command?.[3];
  if (!name || !text) return null;
  if (!ctx.run) return `Open a run first, or name it: "${name} run-105: …".`;
  return runCommand(name, ctx.run, text.trim(), ctx.actions);
}

function pause(run: Run, actions: AgentActions): string {
  if (run.status.state !== 'running') return `${run.id} is not running, so there is nothing to pause.`;
  actions.pauseRun(run.id);
  return `Paused ${run.id}. Type "resume ${run.id}" to continue.`;
}

function resume(run: Run, actions: AgentActions): string {
  if (run.status.state !== 'paused_user') return `${run.id} was not paused by you.`;
  actions.resumeRun(run.id);
  return `${run.id} is running again.`;
}

function pauseResumeReply(prompt: Prompt, ctx: TargetContext): string | null {
  const action = /^(pause|resume)\b/.exec(prompt.lower)?.[1];
  if (!action) return null;
  if (!ctx.run) return `Open a run first, or name it: "${action} session-57".`;
  if (ctx.run.archived) return archivedReply(ctx.run);
  return action === 'pause' ? pause(ctx.run, ctx.actions) : resume(ctx.run, ctx.actions);
}

function runQuestionReply(prompt: Prompt, { run, named }: TargetContext): string | null {
  if (!run) return null;
  if (mentions(prompt, 'merge', 'ready')) return describeMerge(run);
  if (mentions(prompt, 'sent back', 'loop')) return describeLoops(run);
  if (mentions(prompt, 'cost')) return describeCosts([run]);
  if (named || mentions(prompt, 'summar', 'status')) return describeRun(run);
  return null;
}

function overviewReply(prompt: Prompt, { visibleRuns }: TargetContext): string | null {
  if (mentions(prompt, 'need', 'waiting')) return describeNeeds(visibleRuns);
  if (mentions(prompt, 'stuck', 'fail')) return describeStuck(visibleRuns);
  if (mentions(prompt, 'cost', 'spend', 'token')) return describeCosts(visibleRuns);
  return null;
}

function fallbackReply({ run, visibleRuns }: TargetContext): string {
  return run
    ? `I'm following ${run.id}. Ask for a summary or if it's ready to merge, or type "reply: …", "pause", "log issue: …", or "request changes: …".`
    : `I'm watching ${String(runCounts(visibleRuns).running)} running runs; ${String(runCounts(visibleRuns).needYou)} need you. Ask what needs you, what's stuck, or what it costs. Name a run to ask about it, e.g. "summarize run-103".`;
}

export function agentsReply(text: string, ctx: AgentsContext): string {
  const prompt = readPrompt(text);
  const command = COMMAND_RE.exec(prompt.text);
  const mentionedId = command ? command[2]?.toLowerCase() : /\b(?:run|session)-\d+\b/.exec(prompt.lower)?.[0];
  const mentionedRun = ctx.visibleRuns.find((run) => run.id === mentionedId);
  if (mentionedId && !mentionedRun) return `I can't find ${mentionedId} in the selected projects.`;
  return firstReply(
    prompt,
    { ...ctx, run: mentionedRun ?? ctx.activeRun, named: mentionedRun !== undefined, command },
    [commandReply, pauseResumeReply, runQuestionReply, overviewReply],
    fallbackReply,
  );
}
