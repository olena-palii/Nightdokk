import { useState } from 'react';
import { moveRefusal, ownDecisions, type Design } from '@/domain/designs';
import { useDesignsStore } from '@/store/designs';
import { useRunsStore } from '@/store/runs';
import { Button } from '@/ui';

export function FinishButton({ design }: { design: Design }) {
  const { moveTo } = useDesignsStore();
  const { runs } = useRunsStore();
  const [asked, setAsked] = useState(false);
  const refusal = moveRefusal(design, 'implemented', runs);
  const finish = () => {
    setAsked(true);
    if (refusal === null) moveTo(design.id, 'implemented', ownDecisions(design));
  };
  return (
    <>
      <Button size="sm" onClick={finish}>
        Mark as implemented
      </Button>
      {asked && refusal ? (
        <p role="alert" className="order-last basis-full text-style-caption">
          Not yet. {refusal}
        </p>
      ) : null}
    </>
  );
}
