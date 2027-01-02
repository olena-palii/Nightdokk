import type { ReactNode } from 'react';
import type { DesignPart } from '@/domain/designParts';
import { Button } from '@/ui';

export interface Paging {
  step: number | null;
  setStep: (step: number | null) => void;
}

interface PartsPagerProps {
  parts: readonly DesignPart[];
  paging: Paging;
  card: (part: DesignPart) => ReactNode;
}

export function PartsPager({ parts, paging: { step, setStep }, card }: PartsPagerProps) {
  if (step === null) {
    return (
      <Button size="sm" onClick={() => setStep(0)}>
        One part at a time
      </Button>
    );
  }
  const at = Math.min(step, parts.length - 1);
  const part = parts[at];
  if (!part) return null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-style-caption">
          Part {at + 1} of {parts.length}
        </p>
        <Button size="sm" onClick={() => setStep(null)}>
          All parts
        </Button>
      </div>
      {card(part)}
      <div className="flex justify-between gap-2">
        <Button disabled={at === 0} onClick={() => setStep(at - 1)}>
          Back
        </Button>
        <Button variant="primary" disabled={at === parts.length - 1} onClick={() => setStep(at + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}
