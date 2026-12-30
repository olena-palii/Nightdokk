import { pastLeads } from '@/domain/managerBoards';
import { designsOf } from '@/domain/managerDesigns';
import { periodLabel } from '@/domain/runDays';
import { DesignStatusIcon } from '@/features/design-parts/DesignStatusIcon';
import { RecordLink } from '@/features/linked-text/LinkedText';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { criterionDone, type DoneCriterion, type Manager } from '@/domain/managers';
import { CriterionMark, type CriterionState } from '@/features/proof-card/CriterionMark';
import { RecordText } from '@/features/record-text/RecordText';
import { Part } from '@/features/page-part/Part';

function criterionState(criterion: DoneCriterion, { proofs }: Manager): CriterionState {
  if (criterionDone(criterion, proofs)) return 'done';
  return proofs.some(({ id, state }) => id === criterion.proofId && state === 'review') ? 'review_ready' : 'not_started';
}

function OutOfScope({ items }: { items: Manager['outOfScope'] }) {
  return (
    <Part title="Out of scope">
      <ul className="list-disc space-y-1 pl-5 text-style-body">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </Part>
  );
}

function ManagerDesigns({ manager }: { manager: Manager }) {
  const designs = designsOf(useDesignsStore().designs, manager.name);
  if (designs.length === 0) return null;
  return (
    <Part title="Designs">
      <ul className="space-y-1.5">
        {designs.map(({ id, title, status }) => (
          <li key={id} className="flex items-start gap-2.5 text-style-body">
            <span className="mt-0.5 flex">
              <DesignStatusIcon status={status} />
            </span>
            <RecordLink to={{ page: 'designs', designId: id }}>{title}</RecordLink>
          </li>
        ))}
      </ul>
    </Part>
  );
}

function PastBoards({ manager }: { manager: Manager }) {
  const { boards } = useBoardsStore();
  const leads = pastLeads([manager]).flatMap((lead) => boards.filter(({ id }) => id === lead.boardId).map((board) => ({ ...lead, board })));
  if (leads.length === 0) return null;
  return (
    <Part title="Boards before">
      <ul className="space-y-1.5">
        {leads.map(({ board, from, to }, index) => (
          <li key={index} className="flex flex-wrap items-baseline gap-x-3 text-style-body">
            <RecordLink to={{ page: 'boards', boardId: board.id }}>
              {board.key} {board.name}
            </RecordLink>
            <span className="text-style-caption">{periodLabel(from, to)}</span>
          </li>
        ))}
      </ul>
    </Part>
  );
}

export function ManagerOverview({ manager }: { manager: Manager }) {
  return (
    <div className="space-y-8">
      <Part title="Goal">
        <p className="text-style-body">{manager.goal}</p>
      </Part>
      {manager.criteria.length > 0 ? (
        <Part title="Done when">
          <ul className="space-y-1.5">
            {manager.criteria.map((criterion) => {
              return (
                <li key={criterion.text} className="flex items-start gap-2.5 text-style-body">
                  <CriterionMark state={criterionState(criterion, manager)} />
                  <span>
                    {criterion.text} {criterion.proofId ? <RecordText manager={manager}>{criterion.proofId}</RecordText> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </Part>
      ) : null}
      <ManagerDesigns manager={manager} />
      <PastBoards manager={manager} />
      {manager.outOfScope.length > 0 ? <OutOfScope items={manager.outOfScope} /> : null}
    </div>
  );
}
