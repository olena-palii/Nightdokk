import type { ReactNode } from 'react';
import { Button } from './Button';
import { InPageHead } from './PageFrame';

export interface BackRowProps {
  destination: string;
  onBack: () => void;
  trailing?: ReactNode;
}

export function BackRow({ destination, onBack, trailing }: BackRowProps) {
  return (
    <InPageHead>
      <div className="back-row">
        <Button variant="ghost" size="sm" onClick={onBack}>
          ← Back to {destination}
        </Button>
        {trailing}
      </div>
    </InPageHead>
  );
}
