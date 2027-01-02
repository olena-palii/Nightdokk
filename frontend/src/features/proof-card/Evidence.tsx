import type { DesignPicture } from '@/domain/designs';
import { SwipeCompare } from '@/ui';

function Screen({ title, columns, rows }: Pick<DesignPicture, 'title' | 'columns'> & { rows: DesignPicture['before'] }) {
  return (
    <div className="bg-surface-elevated p-4">
      <p className="mb-2 text-style-heading">{title}</p>
      <table className="w-full table-fixed text-left text-style-caption">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col" className="truncate border-b border-divider py-1.5 pr-2 font-medium">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, column) => (
                <td key={column} className="truncate border-b border-divider py-1.5 pr-2 text-text">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Evidence({ evidence: { title, columns, before, after } }: { evidence: DesignPicture }) {
  return (
    <div className="max-w-3xl">
      <SwipeCompare
        label={`${title}, before and after`}
        before={<Screen title={title} columns={columns} rows={before} />}
        after={<Screen title={title} columns={columns} rows={after} />}
      />
    </div>
  );
}
