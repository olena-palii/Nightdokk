import type { Manager } from '@/domain/managers';
import { useHomeStore } from '@/store/home';
import { useManagersStore } from '@/store/managers';
import { useProjectsStore } from '@/store/projects';

export function useHomeLead(): { lead: Manager; chooseLead: (id: string) => void } {
  const { leads } = useManagersStore();
  const { selectedProjectIds } = useProjectsStore();
  const { pickedLead, pickLead } = useHomeStore();
  const filter = selectedProjectIds.join(' ');
  const picked = pickedLead?.filter === filter ? leads.find(({ id }) => id === pickedLead.id) : undefined;
  const onlyProject = selectedProjectIds.length === 1 ? selectedProjectIds[0] : undefined;
  const lead = picked ?? leads.find(({ projectId }) => projectId === onlyProject) ?? leads[0];
  if (!lead) throw new Error('Every project has a lead');
  return { lead, chooseLead: (id) => pickLead({ id, filter }) };
}
