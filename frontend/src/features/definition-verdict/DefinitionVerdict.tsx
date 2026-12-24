import { ArrowRight, CircleAlert, CircleCheck, Info } from 'lucide-react';

import { definitionSignals, signalVerdict, type SignalTone } from '@/domain/definitionSignals';
import { formatRoute } from '@/domain/route';
import type { Usage } from '@/domain/usage';
import type { DefinitionUsage } from '@/domain/usageMetrics';
import { cx, focusRing, Panel } from '@/ui';

const TONE: Record<SignalTone, { icon: typeof Info; text: string; edge: string }> = {
  good: { icon: CircleCheck, text: 'text-success-text', edge: 'border-l-success' },
  bad: { icon: CircleAlert, text: 'text-attention-text', edge: 'border-l-attention' },
  note: { icon: Info, text: 'text-text-secondary', edge: 'border-l-border-strong' },
};

export function DefinitionVerdict({ definition, usage }: { definition: DefinitionUsage; usage: readonly Usage[] }) {
  const signals = definitionSignals(definition, usage);
  const verdict = signalVerdict(signals);
  const Verdict = TONE[verdict.tone].icon;
  return (
    <Panel padding="md" className="space-y-3">
      <h3 className="text-style-overline">What to pay attention to</h3>
      <p className={cx('flex items-start gap-2 text-style-heading', TONE[verdict.tone].text)}>
        <Verdict size={18} aria-hidden className="mt-0.5 shrink-0" />
        {verdict.text}
      </p>
      {signals.length > 0 ? (
        <ul className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr))]">
          {signals.map(({ tone, title, detail, issueTag }) => {
            const Icon = TONE[tone].icon;
            return (
              <li
                key={title}
                className={cx(
                  'space-y-1 border rounded-panel border-l-(length:--token-line-width-accent) border-border bg-surface px-3 py-2',
                  TONE[tone].edge,
                )}>
                <p className={cx('flex items-start gap-1.5 text-style-label', TONE[tone].text)}>
                  <Icon size={14} aria-hidden className="mt-0.5 shrink-0" />
                  {title}
                </p>
                <p className="text-style-caption tabular-nums">{detail}</p>
                {issueTag ? (
                  <a
                    className={cx('inline-flex items-center gap-1 text-style-caption text-heading hover:underline', focusRing)}
                    href={formatRoute({ page: 'issues', tab: 'issues', tag: issueTag })}>
                    Open {issueTag} issues <ArrowRight size={12} aria-hidden />
                  </a>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </Panel>
  );
}
