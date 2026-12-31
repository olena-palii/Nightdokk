import { pastLeads } from '@/domain/managerBoards';
import { ManagersBefore } from '@/features/design-parts/ManagersBefore';
import { useManagersStore } from '@/store/managers';

export function PastManagers({ boardId }: { boardId: string }) {
  const leads = pastLeads(useManagersStore().managers).filter((lead) => lead.boardId === boardId);
  return <ManagersBefore leads={leads.map(({ manager, from, to }) => ({ manager: manager.name, from, to }))} />;
}
