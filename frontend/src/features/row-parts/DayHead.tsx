import { dayHeading } from '@/domain/runDays';
import { cx } from '@/ui';

export interface DayHeadProps {
  day: string;
  first: boolean;
  columnCount: number;
  hiddenLater?: readonly string[];
}

export function DayHead({ day, first, columnCount, hiddenLater = [] }: DayHeadProps) {
  const { name, date } = dayHeading(day);
  return (
    <tr className="run-day">
      <th
        scope="rowgroup"
        colSpan={columnCount - hiddenLater.length}
        className={cx('px-cell-edge pb-2 text-left', first ? 'pt-3' : 'pt-5')}>
        <span className="text-style-subheading">{name}</span> <span className="ml-1 text-style-caption">{date}</span>
      </th>
      {hiddenLater.map((className) => (
        <td key={className} className={className} />
      ))}
    </tr>
  );
}
