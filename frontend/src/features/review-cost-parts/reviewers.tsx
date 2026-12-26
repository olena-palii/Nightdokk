import type { CostPart, Reviewer } from '@/domain/reviewCost';
import { formatTokens } from '@/domain/format';
import type { ProviderId } from '@/domain/types';
import type { ChartFact } from '@/ui';
import { ProviderIcon } from '@/features/ai-limits/ProviderLabel';

const REVIEWER_LOOK: Record<Reviewer, { name: string; provider: ProviderId }> = {
  helium: { name: 'Gemini Helium', provider: 'antigravity' },
  astra: { name: 'Codex Astra', provider: 'codex' },
};

export const reviewerName = (reviewer: Reviewer) => REVIEWER_LOOK[reviewer].name;

export function ReviewerIcon({ reviewer }: { reviewer: Reviewer }) {
  return <ProviderIcon provider={REVIEWER_LOOK[reviewer].provider} />;
}

export const PART_LOOK: Record<CostPart, { label: string; className: string }> = {
  input: { label: 'Input', className: 'chart-work' },
  cached: { label: 'Cache reads', className: 'chart-review' },
  output: { label: 'Output', className: 'chart-checks' },
  steps: { label: 'Steps', className: 'chart-lead' },
  helium: { label: REVIEWER_LOOK.helium.name, className: 'chart-lead' },
  astra: { label: REVIEWER_LOOK.astra.name, className: 'chart-manual' },
};

export const TOKEN_PARTS = ['input', 'cached', 'output'] as const;

export function formatAmount(value: number): string {
  if (value >= 1000 && value < 10_000) return `${(value / 1000).toFixed(1).replace('.0', '')}k`;
  if (value >= 100 || value === 0) return formatTokens(value);
  if (value >= 10 || Number.isInteger(value)) return value.toFixed(0);
  if (value < 0.0001) return '<0.0001';
  if (value < 0.01) return value.toPrecision(1);
  return value.toFixed(value >= 1 ? 1 : 2);
}

export function tokenFacts(used: Record<(typeof TOKEN_PARTS)[number], number>, unit: string): ChartFact[] {
  const together = TOKEN_PARTS.reduce((sum, part) => sum + used[part], 0);
  return [
    ...TOKEN_PARTS.map((part) => [PART_LOOK[part].label, formatAmount(used[part])] as const),
    ['Together', `${formatAmount(together)} tokens${unit}`],
  ];
}

export function effortFacts({ steps, seconds }: { steps: number; seconds: number }, unit: string): ChartFact[] {
  return [
    [`Steps${unit}`, formatAmount(steps)],
    [`Time${unit}`, formatSeconds(seconds)],
  ];
}

export function formatSeconds(seconds: number): string {
  if (seconds > 0 && seconds < 10) return `${formatAmount(seconds)}s`;
  const whole = Math.round(seconds);
  return whole < 60 ? `${String(whole)}s` : `${String(Math.floor(whole / 60))}m ${String(whole % 60)}s`;
}
