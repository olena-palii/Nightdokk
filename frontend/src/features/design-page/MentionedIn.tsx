import type { ReactNode } from 'react';
import type { Design } from '@/domain/designs';
import { mentionsOf } from '@/domain/mentions';
import type { PrototypeRoute } from '@/domain/route';
import { ticketType } from '@/domain/tickets';
import { DesignStatusIcon } from '@/features/design-parts/DesignStatusIcon';
import { RecordLink } from '@/features/linked-text/LinkedText';
import { Part } from '@/features/page-part/Part';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { Panel } from '@/ui';

function Mention({ icon, to, children }: { icon: ReactNode; to: PrototypeRoute; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-style-body">
      <span className="mt-0.5 flex">{icon}</span>
      <span className="min-w-0 wrap-anywhere">
        <RecordLink to={to}>{children}</RecordLink>
      </span>
    </li>
  );
}

export function MentionedIn({ design }: { design: Design }) {
  const { tickets: everyTicket } = useBoardsStore();
  const { designs: everyDesign } = useDesignsStore();
  const { tickets, designs } = mentionsOf(design.id, { designs: everyDesign, tickets: everyTicket });
  if (tickets.length + designs.length === 0) return null;
  return (
    <Panel padding="md">
      <Part title="Mentioned in">
        <ul className="space-y-2">
          {tickets.map((ticket) => (
            <Mention key={ticket.id} icon={<TypeIcon type={ticketType(ticket)} />} to={{ page: 'task', taskId: ticket.id }}>
              {ticket.key} {ticket.title}
            </Mention>
          ))}
          {designs.map(({ id, title, status }) => (
            <Mention key={id} icon={<DesignStatusIcon status={status} />} to={{ page: 'designs', designId: id }}>
              {id} {title}
            </Mention>
          ))}
        </ul>
      </Part>
    </Panel>
  );
}
