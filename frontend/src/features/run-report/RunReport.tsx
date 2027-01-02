import { FoundNotFixed } from '@/features/found-not-fixed/FoundNotFixed';
import { DeviationsSection, OmissionsSection } from '@/features/plan-deviations/PlanDeviations';
import { Part } from '@/features/page-part/Part';
import { PullRequestLink } from '@/features/pull-request-link/PullRequestLink';
import { isReadyForYou } from '@/domain/attention';
import { hasNoReview, NO_REVIEW_NOTE } from '@/domain/stages';
import { Check, FileText } from 'lucide-react';
import { Fragment } from 'react';

import { choiceKeys, type ReportBlock, type ReportOption, type Run } from '@/domain/types';
import { cx, focusRing, Markdown, Panel } from '@/ui';
import { Comparison } from './Comparison';
import { MockShot } from './MockShot';
import { useRunsStore } from '@/store/runs';

function Criteria({ run }: { run: Run }) {
  return (
    <Part title="Acceptance criteria">
      {run.review.criteria.length === 0 ? (
        <p className="text-style-caption">No acceptance criteria recorded.</p>
      ) : (
        <ul className="space-y-1.5">
          {run.review.criteria.map((criterion) => (
            <li key={criterion.text} className="flex flex-wrap items-baseline gap-2 text-style-body">
              <span aria-hidden="true" className={criterion.met ? 'text-success-text' : 'text-attention-text'}>
                {criterion.met ? '✓' : '○'}
              </span>
              <span className={criterion.met ? undefined : 'text-attention-text'}>
                {criterion.text}
                {criterion.met ? '' : ' (not met)'}
              </span>
              <span className="text-style-code text-text-faint">{criterion.evidence}</span>
            </li>
          ))}
        </ul>
      )}
    </Part>
  );
}

function Preview({ option }: { option: ReportOption }) {
  const { preview } = option;
  if (preview.kind === 'capture') {
    return <MockShot kind={preview.screen} version={1} final label={option.label} />;
  }
  return (
    <Panel as="span" className="flex min-h-0 flex-col items-center justify-center gap-1 text-center">
      <strong className="text-[clamp(10px,6cqw,20px)]">{preview.heading}</strong>
      <span className="text-[clamp(9px,4cqw,14px)] text-text-muted">{preview.detail}</span>
      <span className="mt-1 bg-primary rounded-control px-2 py-1 text-[clamp(9px,4cqw,14px)] text-on-primary">{preview.action}</span>
    </Panel>
  );
}

function Choices({ block, run, index }: { block: Extract<ReportBlock, { kind: 'choices' }>; run: Run; index: number }) {
  const editable = isReadyForYou(run);
  const { selectReportOption } = useRunsStore();
  return (
    <Part title={block.title}>
      <div role="group" aria-label={block.title} className="grid aspect-square w-full max-w-2xl grid-cols-2 grid-rows-2 gap-3">
        {choiceKeys.map((key) => {
          const option = block.options[key];
          const selected = key === block.selected;
          return (
            <Panel
              as="button"
              kind={selected ? 'selected' : 'card'}
              type="button"
              key={key}
              disabled={!editable}
              aria-pressed={selected}
              aria-label={key + ' · ' + option.label}
              className={cx(
                '@container grid size-full min-h-0 min-w-0 enabled:cursor-pointer grid-rows-[auto_minmax(0,1fr)] gap-2 p-2 text-left transition-colors [&>svg]:h-full',
                selected ? 'ring-1 ring-accent' : 'bg-surface-subtle enabled:hover:border-accent',
                focusRing,
              )}
              onClick={() => selectReportOption(run.id, index, key)}>
              <span className="flex w-full items-center gap-2 text-style-label">
                <span
                  className={cx(
                    'grid size-6 shrink-0 rounded-badge place-items-center font-semibold',
                    selected ? 'bg-primary text-on-primary' : 'bg-surface-elevated',
                  )}>
                  {key}
                </span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{option.label}</span>
                {selected && <Check className="ml-auto shrink-0" size={16} aria-hidden />}
              </span>
              <Preview option={option} />
            </Panel>
          );
        })}
      </div>
      <p className="text-style-caption" role="status">
        {block.selected
          ? `Selected ${block.selected} · ${block.options[block.selected].label}.${editable ? ' Select again to clear.' : ''}`
          : editable
            ? 'Select one option to include it in your change request.'
            : 'No option was selected.'}
      </p>
    </Part>
  );
}

function Chart({ block }: { block: Extract<ReportBlock, { kind: 'chart' }> }) {
  const maximum = Math.max(1, ...block.rows.flatMap((row) => [row.before, row.after]));
  return (
    <Part title={block.title} note={`Median of ${String(block.samples)} runs · Before: ${block.before} · After: ${block.after}`}>
      <Panel padding="md" className="space-y-4 bg-surface-subtle">
        {block.rows.map((row) => (
          <div key={row.label} className="space-y-1">
            <h3 className="text-style-label">{row.label}</h3>
            {(['before', 'after'] as const).map((series) => (
              <div key={series} className="grid grid-cols-[4rem_1fr_5rem] items-center gap-2 text-style-caption">
                <span>{series === 'before' ? 'Before' : 'After'}</span>
                <span
                  className={cx('bar-height-2.5', series === 'before' ? 'chart-rest' : 'chart-lead')}
                  style={{ width: String((row[series] / maximum) * 100) + '%' }}
                />
                <span className="text-right tabular-nums">
                  {row[series]} {block.unit}
                </span>
              </div>
            ))}
          </div>
        ))}
      </Panel>
    </Part>
  );
}

interface ReportProps {
  run: Run;
  onOpenIssues?: () => void;
  hideNoReview?: boolean;
}

export function RunReport({ run, onOpenIssues, hideNoReview }: ReportProps) {
  return (
    <article aria-label="Agent report" className="space-y-8">
      <Part
        title="Final report"
        aside={
          <span className="flex flex-wrap items-center gap-3">
            <PullRequestLink run={run} />
            {run.artifacts.some((artifact) => artifact.name === 'REPORT.md') && (
              <span className="inline-flex items-center gap-1.5 text-style-code text-text-muted">
                <FileText size={15} aria-hidden />
                REPORT.md
              </span>
            )}
          </span>
        }>
        <div className="text-style-body">
          <Markdown>{run.review.summary}</Markdown>
        </div>
        {!hideNoReview && hasNoReview(run) && <p className="text-style-label text-attention-text">{NO_REVIEW_NOTE}</p>}
      </Part>
      {run.review.blocks.map((block, index) => {
        function renderBlock() {
          switch (block.kind) {
            case 'text':
              return (
                <Part title={block.title}>
                  <div className="text-style-body">
                    <Markdown>{block.body}</Markdown>
                  </div>
                </Part>
              );
            case 'criteria':
              return <Criteria run={run} />;
            case 'deviations':
              return <DeviationsSection items={block.items} />;
            case 'omissions':
              return <OmissionsSection items={block.items} />;
            case 'comparison':
              return <Comparison run={run} screens={block.screens} />;
            case 'choices':
              return <Choices run={run} block={block} index={index} />;
            case 'chart':
              return <Chart block={block} />;
          }
        }
        return <Fragment key={index}>{renderBlock()}</Fragment>;
      })}
      <FoundNotFixed runId={run.id} onOpenIssues={onOpenIssues} />
    </article>
  );
}
