import { isBlocking } from '@/domain/priority';
import {
  askCount,
  limitUsage,
  byAttention,
  formatElapsed,
  formatTokens,
  formatUsage,
  formatUsd,
  prProblems,
  runStatus,
  runTotals,
} from '@/domain/format';
import { STAGE_LABELS, stepName } from '@/domain/stages';
import type { Run } from '@/domain/types';

const named = (run: Run) => `${run.id} "${run.title}"`;

export function needsYou(run: Run): boolean {
  if (run.archived) return false;
  return run.status.state === 'waiting_input' || run.status.state === 'failed' || run.pr?.review === 'awaiting_you';
}

export function describeNeeds(runs: readonly Run[]): string {
  const waiting = runs.filter(needsYou).sort(byAttention);
  if (waiting.length === 0) return 'Nothing needs you right now.';
  return [
    `${String(waiting.length)} ${waiting.length === 1 ? 'agent needs' : 'agents need'} you:\n`,
    ...waiting.map((run) => `- **${runStatus(run).label}** · ${named(run)}: ${run.now}`),
  ].join('\n');
}

export function describeStuck(runs: readonly Run[]): string {
  const lines = runs.flatMap((run) => {
    if (run.archived) return [];
    if (run.status.state === 'failed') return [`- ${named(run)} failed: ${run.now}`];
    if (run.status.state === 'paused_limit') {
      return [`- ${named(run)} hit a limit and resumes at ${run.status.resumeAt}`];
    }
    if (run.status.state !== 'completed' && run.loops.length >= 2) {
      return [`- ${named(run)} was sent back ${String(run.loops.length)} times`];
    }
    return [];
  });
  return lines.length === 0 ? 'No agent looks stuck.' : ['These look stuck:\n', ...lines].join('\n');
}

export function describeCosts(runs: readonly Run[]): string {
  const byTokens = runs.map((run) => ({ run, ...runTotals(run) })).sort((a, b) => b.tokens - a.tokens);
  const top = byTokens[0];
  if (!top) return 'No runs match the selected projects.';
  const tokens = byTokens.reduce((sum, item) => sum + item.tokens, 0);
  const cost = byTokens.reduce((sum, item) => sum + item.costUsd, 0);
  return [
    `${String(runs.length)} ${runs.length === 1 ? 'run' : 'runs'} used ${formatTokens(tokens)} tokens. Steps that report a price cost ${formatUsd(cost)}.`,
    ...(byTokens.every((item) => item.costComplete) ? [] : ['Codex reports tokens only, so the real total is higher.']),
    `Most tokens: ${named(top.run)} with ${formatTokens(top.tokens)}.`,
    ...runs.flatMap((run) => {
      const closest = limitUsage(run).sort((a, b) => b.pct - a.pct)[0];
      return closest && closest.pct >= 65 ? [`Close to its limit: ${named(run)}, ${closest.used} of ${closest.max}.`] : [];
    }),
  ].join('\n\n');
}

export function describeRun(run: Run): string {
  const asks = askCount(run);
  return [
    `${named(run)} is in ${stepName(run)}: ${runStatus(run).label}.`,
    `${run.now}.`,
    `${formatElapsed(run.elapsedSec)}, ${formatUsage(runTotals(run))}. Asked you ${String(asks)} ${asks === 1 ? 'time' : 'times'}, sent back ${String(run.loops.length)}.`,
  ].join('\n\n');
}

export function describeLoops(run: Run): string {
  if (run.loops.length === 0) return `${named(run)} was never sent back.`;
  return [
    `${named(run)} was sent back ${String(run.loops.length)} ${run.loops.length === 1 ? 'time' : 'times'}:\n`,
    ...run.loops.map(
      (loop, index) => `${String(index + 1)}. ${STAGE_LABELS[loop.from].label} → ${STAGE_LABELS[loop.to].label}: ${loop.reason}`,
    ),
  ].join('\n');
}

export function describeMerge(run: Run): string {
  if (!run.pr) return `${named(run)} has no pull request yet.`;
  if (run.archived) return `${run.id} is archived and read-only.`;
  if (run.pr.state === 'merged') return `PR #${String(run.pr.number)} is already merged.`;
  const findings = run.findings.filter((finding) => finding.status === 'open' && isBlocking(finding.priority));
  const unmet = run.review.criteria.filter((point) => !point.proof);
  const reasons = [
    ...prProblems(run.pr),
    ...findings.map((finding) => finding.title),
    ...(run.pr.checks.failed > 0 ? [`${String(run.pr.checks.failed)} checks failed`] : []),
    ...(run.pr.checks.pending > 0 ? [`${String(run.pr.checks.pending)} checks still running`] : []),
    ...unmet.map((criterion) => `Not proven: ${criterion.text}`),
    ...(run.pr.review === 'awaiting_you' ? [] : ['The agent has not handed it over for review']),
  ];
  if (reasons.length > 0) {
    return [`PR #${String(run.pr.number)} is not ready to merge:\n`, ...reasons.map((reason) => `- ${reason}`)].join('\n');
  }
  return `Nothing blocks PR #${String(run.pr.number)}: ${String(run.pr.checks.passed)} checks passed and every point of Done when is proven. To merge it yourself, use Approve & merge in the report.`;
}
