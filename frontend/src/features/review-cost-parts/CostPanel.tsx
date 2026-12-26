import { useState, type ReactNode } from 'react';
import { Panel } from '@/ui';
import { ChoiceChips } from './ChoiceChips';

export interface CostPanelProps {
  title: string;
  hint?: ReactNode;
  otherCount?: string;
  children: (perLine: boolean) => ReactNode;
}

export function CostPanel({ title, hint, otherCount = 'Total', children }: CostPanelProps) {
  const [count, setCount] = useState<'line' | 'total'>('line');
  const counts = [
    { value: 'line', label: 'Per changed line' },
    { value: 'total', label: otherCount },
  ] as const;
  return (
    <Panel as="section" aria-label={title} padding="md" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 items-center gap-1">
          <h2 className="text-style-heading">{title}</h2>
          {hint}
        </div>
        <ChoiceChips label={`Count in ${title}`} options={counts} value={count} onChange={setCount} />
      </div>
      {children(count === 'line')}
    </Panel>
  );
}
