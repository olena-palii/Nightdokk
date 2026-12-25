import { Ban, Check } from 'lucide-react';
import { Badge } from '@/ui';

export function ExpectationBadge({ expected, name, className }: { expected: boolean; name?: string; className?: string }) {
  const state = expected ? 'Expected' : 'Not expected';
  return (
    <Badge tone={expected ? 'done' : 'danger'} icon={expected ? Check : Ban} className={className}>
      {name === undefined ? (
        state
      ) : (
        <span title={state}>
          <span className="sr-only">{state}: </span>
          {name}
        </span>
      )}
    </Badge>
  );
}
