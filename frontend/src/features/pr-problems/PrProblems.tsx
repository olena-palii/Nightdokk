import { TriangleAlert } from 'lucide-react';
import { Panel } from '@/ui';
export function PrProblems({ problems }: { problems: readonly string[] }) {
  if (!problems.length) return null;
  return (
    <Panel as="ul" aria-label="Pull request problems" className="space-y-1 border-attention/30 bg-attention-soft px-3 py-2">
      {problems.map((problem) => (
        <li key={problem} className="flex items-start gap-2 text-style-body text-attention-text">
          <TriangleAlert aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
          {problem}
        </li>
      ))}
    </Panel>
  );
}
