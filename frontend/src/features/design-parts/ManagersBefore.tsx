import { periodLabel } from '@/domain/runDays';
import { ManagerLink } from './ManagerLink';

export function ManagersBefore({ leads }: { leads: readonly { manager: string; from: string; to: string }[] }) {
  if (leads.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-style-caption">
      <span>Managers before:</span>
      <ul aria-label="Managers before" className="flex flex-wrap gap-x-3 gap-y-1">
        {leads.map(({ manager, from, to }, index) => (
          <li key={index}>
            <ManagerLink name={manager} /> {periodLabel(from, to)}
          </li>
        ))}
      </ul>
    </div>
  );
}
