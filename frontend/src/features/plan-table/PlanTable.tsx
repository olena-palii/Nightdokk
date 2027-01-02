import type { TicketSignal } from '@/domain/ticketSignal';
import type { Ticket } from '@/domain/types';
import { LinkedText } from '@/features/linked-text/LinkedText';
import { StateIcon } from '@/features/row-parts/StateIcon';
import { ParentName } from '@/features/task-type/ParentName';
import { Panel, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, TableScroll } from '@/ui';

export interface PlanTableRow extends TicketSignal {
  ticket: string;
  title: string | undefined;
  runId: string | undefined;
  parent?: Ticket;
  about?: string | null;
}

export function PlanTable({ label, rows }: { label: string; rows: readonly PlanTableRow[] }) {
  return (
    <Panel className="plan-box overflow-hidden">
      <TableScroll label={label}>
        <Table className="plan-grid min-w-[20rem] table-fixed">
          <TableHead>
            <TableHeaderCell className="w-12">
              <span className="sr-only">Status</span>
            </TableHeaderCell>
            <TableHeaderCell className="w-18">Ticket</TableHeaderCell>
            <TableHeaderCell>Work</TableHeaderCell>
            <TableHeaderCell className="w-22">Run</TableHeaderCell>
          </TableHead>
          <TableBody>
            {rows.map(({ ticket, title, runId, parent, about, state, label: status }) => (
              <TableRow key={ticket || runId}>
                <TableCell className="align-middle">
                  <StateIcon state={state} label={status} />
                </TableCell>
                <TableCell>
                  <LinkedText>{ticket}</LinkedText>
                </TableCell>
                <TableCell className="plan-cell-work">
                  {title}
                  <ParentName parent={parent} />
                  {about ? (
                    <p className="text-style-caption">
                      <LinkedText>{about}</LinkedText>
                    </p>
                  ) : null}
                </TableCell>
                <TableCell className="plan-cell-run">{runId ? <LinkedText>{runId}</LinkedText> : null}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableScroll>
    </Panel>
  );
}
