import { useState } from 'react';
import { moveRefusal, ownDecisions, type Design } from '@/domain/designs';
import { useDesignsStore } from '@/store/designs';
import { Button } from '@/ui';

export function FinishButton({ design }: { design: Design }) {
  const { moveTo } = useDesignsStore();
  const [refusal, setRefusal] = useState<string | null>(null);
  const finish = () => {
    const refused = moveRefusal(design, 'implemented');
    setRefusal(refused);
    if (refused === null) moveTo(design.id, 'implemented', ownDecisions(design));
  };
  return (
    <>
      <Button size="sm" onClick={finish}>
        Mark as implemented
      </Button>
      {refusal ? (
        <p role="alert" className="order-last basis-full text-style-caption">
          Not yet. {refusal}
        </p>
      ) : null}
    </>
  );
}
