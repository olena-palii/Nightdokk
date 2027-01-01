import { RecordLink } from '@/features/linked-text/RecordLink';
import { useManagersStore } from '@/store/managers';

export function ManagerLink({ name }: { name: string }) {
  const manager = useManagersStore().managers.find((item) => item.name === name);
  return manager ? <RecordLink to={{ page: 'managers', managerId: manager.id, tab: 'overview' }}>{name}</RecordLink> : name;
}
