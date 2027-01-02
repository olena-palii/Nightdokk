import { Check } from 'lucide-react';
import { effortLabel } from '@/domain/effort';
import { formatElapsed, formatTokens } from '@/domain/format';
import { modelName, runModels } from '@/domain/types';
import { ProviderLabel } from '@/features/ai-limits/ProviderLabel';
import type { BlindOptionResult, BlindVariantConfig } from '@/features/blind-test-data/blindTestTypes';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { SkillLinks } from '@/features/definition-link/SkillLinks';
import { formatStageLimits } from '@/features/stage-config/stageData';
import { ProfileSummary } from '@/features/blind-test-profiles/ProfilePicker';
import { RunReport } from '@/features/run-report/RunReport';

import { Badge, Button, Panel, cx } from '@/ui';
import { useRunsStore } from '@/store/runs';

function VariantConfigReveal({ variant, option }: { variant: BlindVariantConfig; option: BlindOptionResult }) {
  if (variant.kind === 'orchestrator') {
    return (
      <Panel padding="sm" className="space-y-2 bg-surface-muted">
        <span className="text-style-overline">Orchestrator · {variant.label}</span>
        <ProfileSummary profile={variant.profile} showManager versions={option.modelVersions} />
        <p className="text-style-caption">
          {formatTokens(option.tokens)} tokens · {formatElapsed(option.elapsedSec)}
        </p>
      </Panel>
    );
  }
  const model = runModels[variant.model];
  const limitsText = formatStageLimits(variant.limits);
  return (
    <Panel className="space-y-1 bg-surface-muted px-2.5 py-2 text-style-caption">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <span className="text-style-overline">Agent</span>
        <span className="font-medium text-heading">{variant.label}</span>
        <span aria-hidden>·</span>
        <ProviderLabel provider={model.provider} />
        <span>{modelName(variant.model, option.modelVersions[variant.model])}</span>
        <span aria-hidden>·</span>
        <span>{effortLabel(variant.effort)} effort</span>
        <span aria-hidden>·</span>
        <DefinitionLink name={variant.agent} />
      </div>
      <SkillLinks skills={variant.skills} empty="None" />
      <div className="flex flex-wrap items-center gap-x-2 text-text-faint tabular-nums">
        <span>{formatTokens(option.tokens)} tokens</span>
        <span aria-hidden>·</span>
        <span>{formatElapsed(option.elapsedSec)}</span>
        {limitsText ? (
          <>
            <span aria-hidden>·</span>
            <span>Limits: {limitsText}</span>
          </>
        ) : null}
      </div>
    </Panel>
  );
}

export function BlindOptionCard({
  option,
  variant,
  picked,
  judging,
  revealed,
  onPick,
}: {
  option: BlindOptionResult;
  variant: BlindVariantConfig;
  picked: boolean;
  judging: boolean;
  revealed: boolean;
  onPick: () => void;
}) {
  const run = useRunsStore().runs.find((item) => item.id === option.runId);
  if (!run) throw new Error(`Missing session for ${option.runId}`);
  return (
    <Panel
      padding="md"
      className={cx(
        'flex min-w-0 flex-col justify-between gap-3 transition-colors in-data-short:gap-1.5 in-data-short:px-3! in-data-short:py-1.5!',
        picked && 'border-accent ring-1 ring-accent',
      )}>
      <div className="space-y-3 in-data-short:space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-style-heading in-data-short:text-body!">Option {option.optionKey}</h3>
          {picked ? (
            <Badge tone="done">
              <Check size={12} aria-hidden />
              Picked
            </Badge>
          ) : null}
        </div>

        {revealed ? <VariantConfigReveal variant={variant} option={option} /> : null}

        <RunReport run={run} hideNoReview={!revealed} />
      </div>

      <div className="space-y-2.5 border-t border-divider pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-style-caption text-text-muted">
          <span className="tabular-nums">{option.diffStats}</span>
          <span>{option.checksPassed}</span>
        </div>
        {judging ? (
          <Button size="sm" variant={picked ? 'primary' : 'secondary'} className="w-full" aria-pressed={picked} onClick={onPick}>
            {picked ? `Picked Option ${option.optionKey}` : `Pick Option ${option.optionKey}`}
          </Button>
        ) : null}
      </div>
    </Panel>
  );
}
