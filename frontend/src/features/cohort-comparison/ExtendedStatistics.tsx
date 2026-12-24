import { inkOf } from '@/styles/theme';
import { comparisonBars, winnerOf, type Bar, type ComparedValues } from '@/domain/comparisonBars';
import { TableScroll } from '@/ui';

export interface StatisticRow extends ComparedValues {
  label: string;
  format: (value: number) => string;
  points?: true;
}

interface Side {
  name: string;
  colour: string;
}

function difference(row: StatisticRow, a: Side, b: Side): string {
  const winner = winnerOf(row);
  if (row.better === null) return '';
  if (winner === null) return 'Even';
  const [won, lost, name] = winner === 'a' ? [row.a, row.b, a.name] : [row.b, row.a, b.name];
  const gap = Math.abs(won - lost);
  const size = row.points
    ? `${String(Math.round(gap))} points `
    : lost === 0
      ? `${row.format(gap)} `
      : `${String(Math.round((100 * gap) / lost))}% `;
  return `${name}: ${size}${row.better === 'low' ? 'lower' : 'higher'}`;
}

function Value({ text, colour, bar }: { text: string; colour: string; bar: Bar }) {
  return (
    <td className="py-2 align-middle">
      <span className={bar.strong ? 'tabular-nums text-style-heading text-heading' : 'tabular-nums text-style-label text-text-muted'}>
        {text}
      </span>
      <span aria-hidden className="chart-track mt-1 block bar-height-1.5">
        <span className="block h-full rounded-(--token-bar-radius)" style={{ width: `${String(bar.share)}%`, background: colour }} />
      </span>
    </td>
  );
}

export function ExtendedStatistics({ rows, a, b }: { rows: readonly StatisticRow[]; a: Side; b: Side }) {
  const label = `${a.name} against ${b.name}, absolute numbers`;
  return (
    <section className="space-y-2">
      <div>
        <h3 className="text-style-subheading">Extended statistics</h3>
        <p className="text-style-caption">All runs of each group. The better figure of a row is large.</p>
      </div>
      <TableScroll label={label} className="border rounded-panel border-border">
        <table className="w-full text-style-label [&_td]:px-2 [&_th]:px-2 sm:[&_td]:px-3 sm:[&_th]:px-3" aria-label={label}>
          <thead>
            <tr className="border-b border-divider text-style-caption">
              <th scope="col" className="py-2 text-left font-normal">
                Metric
              </th>
              <th scope="col" className="w-1/4 py-2 text-left" style={{ color: inkOf(a.colour) }}>
                {a.name}
              </th>
              <th scope="col" className="w-1/4 py-2 text-left" style={{ color: inkOf(b.colour) }}>
                {b.name}
              </th>
              <th scope="col" className="py-2 text-left font-normal">
                Better
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const winner = winnerOf(row);
              const bars = comparisonBars(row);
              return (
                <tr key={row.label} className="border-b border-divider last:border-0">
                  <th scope="row" className="py-2 text-left font-normal">
                    {row.label}
                  </th>
                  <Value text={row.format(row.a)} colour={a.colour} bar={bars.a} />
                  <Value text={row.format(row.b)} colour={b.colour} bar={bars.b} />
                  <td
                    className="py-2 font-bold"
                    style={{ color: winner === 'a' ? inkOf(a.colour) : winner === 'b' ? inkOf(b.colour) : undefined }}>
                    {difference(row, a, b)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
    </section>
  );
}
