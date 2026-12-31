import { pastLeads } from '@/domain/managerBoards';
import { designsOf, pastDesignLeads } from '@/domain/managerDesigns';
import type { PrototypeRoute } from '@/domain/route';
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

interface PastWork {
  name: string;
  route: PrototypeRoute;
  from: string;
  to: string;
}

function WorkBefore({ title, items }: { title: string; items: readonly PastWork[] }) {
  if (items.length === 0) return null;
  return (
    <Part title={title}>
      <ul className="space-y-1.5">
        {items.map(({ name, route, from, to }, index) => (
          <li key={index} className="flex flex-wrap items-baseline gap-x-3 text-style-body">
            <RecordLink to={route}>{name}</RecordLink>
            <span className="text-style-caption">{periodLabel(from, to)}</span>
          </li>
        ))}
      </ul>
    </Part>
  );
}

function PastDesigns({ manager }: { manager: Manager }) {
  const leads = pastDesignLeads(useDesignsStore().designs).filter((lead) => lead.manager === manager.name);
  const items = leads.map(({ design, from, to }): PastWork => ({
    name: design.title,
    route: { page: 'designs', designId: design.id },
    from,
    to,
  }));
  return <WorkBefore title="Designs before" items={items} />;
}

function PastBoards({ manager }: { manager: Manager }) {
  const { boards } = useBoardsStore();
  const items = pastLeads([manager]).flatMap(({ boardId, from, to }) =>
    boards
      .filter(({ id }) => id === boardId)
      .map(({ key, name }): PastWork => ({ name: `${key} ${name}`, route: { page: 'boards', boardId }, from, to })),
  );
  return <WorkBefore title="Boards before" items={items} />;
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
      <PastDesigns manager={manager} />
      <PastBoards manager={manager} />
      {manager.outOfScope.length > 0 ? <OutOfScope items={manager.outOfScope} /> : null}
    </div>
  );
}
