import { pastLeads } from '@/domain/managerBoards';
import { periodLabel } from '@/domain/runDays';
import { ManagerLink } from '@/features/design-parts/ManagerLink';
import { useManagersStore } from '@/store/managers';

export function PastManagers({ boardId }: { boardId: string }) {
  const leads = pastLeads(useManagersStore().managers).filter((lead) => lead.boardId === boardId);
  if (leads.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-style-caption">
      <span>Managers before:</span>
      <ul aria-label="Managers before" className="flex flex-wrap gap-x-3 gap-y-1">
        {leads.map(({ manager, from, to }, index) => (
          <li key={index}>
            <ManagerLink name={manager.name} /> {periodLabel(from, to)}
          </li>
        ))}
      </ul>
    </div>
  );
}
