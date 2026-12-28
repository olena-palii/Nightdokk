import type { ProofEvidence } from '@/domain/proofs';
import { CodeBlock, SwipeCompare } from '@/ui';

type Comparison = Extract<ProofEvidence, { kind: 'comparison' }>;

function Screen({ title, columns, rows }: Pick<Comparison, 'title' | 'columns'> & { rows: Comparison['before'] }) {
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

export function Evidence({ evidence }: { evidence: ProofEvidence }) {
  if (evidence.kind === 'command') return <CodeBlock code={evidence.output} />;
  const { title, columns, before, after } = evidence;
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
