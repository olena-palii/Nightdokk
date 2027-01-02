import { MAX_TABLE_ROWS } from '@/domain/proofs';
import type { PointProof, ProofEvidence } from '@/domain/types';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, TableScroll } from '@/ui';
import { ProofPictures } from './ProofPictures';

function ProofTable({ title, columns, rows }: Extract<ProofEvidence, { kind: 'table' }> & { title: string }) {
  return (
    <TableScroll label={title} className="max-w-2xl">
      <Table>
        <TableHead>
          {columns.map((column) => (
            <TableHeaderCell key={column}>{column}</TableHeaderCell>
          ))}
        </TableHead>
        <TableBody>
          {rows.slice(0, MAX_TABLE_ROWS).map((row, index) => (
            <TableRow key={index} hoverable={false}>
              {row.map((cell, column) => (
                <TableCell key={column}>{cell}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableScroll>
  );
}

function ChangedPlace({ file, text, was }: Extract<ProofEvidence, { kind: 'place' }>) {
  return (
    <div className="space-y-1.5 border-l border-divider pl-3 [overflow-wrap:anywhere]">
      <p className="text-style-code text-text-muted">{file}</p>
      {was === undefined ? null : <del className="block text-style-body text-text-muted">{was}</del>}
      <p className="text-style-body">{text}</p>
    </div>
  );
}

function Shown({ evidence, title }: { evidence: ProofEvidence; title: string }) {
  switch (evidence.kind) {
    case 'pictures':
      return <ProofPictures title={title} screen={evidence.screen} added={evidence.added} />;
    case 'test':
      return (
        <p className="text-style-body text-text-muted [overflow-wrap:anywhere]">
          <span className="text-success-text">✓ Passed</span> · {evidence.name}
        </p>
      );
    case 'table':
      return <ProofTable title={title} {...evidence} />;
    case 'place':
      return <ChangedPlace {...evidence} />;
  }
}

export function ProofBody({ proof, title, runId }: { proof: PointProof; title: string; runId: string }) {
  return (
    <div className="space-y-2">
      <p className="text-style-body">{proof.claim}</p>
      <Shown evidence={proof.evidence} title={title} />
      {proof.log ? (
        <p className="text-style-caption">
          <RecordLink to={{ page: 'run', runId, tab: 'stream' }}>Log of {runId}</RecordLink>
        </p>
      ) : null}
    </div>
  );
}
