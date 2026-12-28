import type { PlanRow } from '@/domain/planWaves';
import { LinkedText } from '@/features/linked-text/LinkedText';
import { StateIcon } from '@/features/row-parts/StateIcon';
import { Panel, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, TableScroll } from '@/ui';

export function PlanTable({ label, rows }: { label: string; rows: readonly PlanRow[] }) {
  return (
    <Panel className="overflow-hidden">
      <TableScroll label={label}>
        <Table className="min-w-[20rem] table-fixed">
          <TableHead>
            <TableHeaderCell className="w-12">
              <span className="sr-only">Status</span>
            </TableHeaderCell>
            <TableHeaderCell className="w-18">Ticket</TableHeaderCell>
            <TableHeaderCell>Work</TableHeaderCell>
            <TableHeaderCell className="w-22">Run</TableHeaderCell>
          </TableHead>
          <TableBody>
            {rows.map(({ ticket, task, run, state, label: status }) => (
              <TableRow key={ticket || run?.id}>
                <TableCell className="align-middle">
                  <StateIcon state={state} label={status} />
                </TableCell>
                <TableCell>
                  <LinkedText>{ticket}</LinkedText>
                </TableCell>
                <TableCell>{task?.title ?? run?.title}</TableCell>
                <TableCell>{run ? <LinkedText>{run.id}</LinkedText> : null}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableScroll>
    </Panel>
  );
}
