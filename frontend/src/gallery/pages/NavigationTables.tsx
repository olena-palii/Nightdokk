import { BellRing, Bot, Inbox, Kanban, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge, CodeTag, DockMark, Panel, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, type StatusTone } from '@/ui';
import { WorkspaceNav } from '@/gallery/WorkspaceNav';
import { Section } from '@/gallery/chrome';

const NAV_DEMO_GROUPS: readonly {
  title: string;
  items: readonly { icon: LucideIcon; id: string; label: string; count: number; tone: StatusTone }[];
}[] = [
  {
    title: 'Attention',
    items: [
      { icon: BellRing, id: 'attention', label: 'Attention', count: 2, tone: 'attention' },
      { icon: Inbox, id: 'inbox', label: 'Inbox', count: 3, tone: 'quiet' },
    ],
  },
  {
    title: 'Work',
    items: [
      { icon: Kanban, id: 'boards', label: 'Boards', count: 5, tone: 'review' },
      { icon: Bot, id: 'agents', label: 'Agents', count: 1, tone: 'run' },
    ],
  },
];

const TABLE_DEMO_ROWS = [
  {
    id: 'session-41',
    title: 'Verify dark theme contrast',
    tag: 'ui-tokens',
    status: 'Running',
    tone: 'run' as const,
    updated: '2 minutes ago',
  },
  {
    id: 'session-57',
    title: 'Audit shared table header',
    tag: 'tables',
    status: 'Review',
    tone: 'review' as const,
    updated: '14 minutes ago',
  },
  { id: 'run-103', title: 'Check palette token parity', tag: 'themes', status: 'Done', tone: 'done' as const, updated: 'an hour ago' },
];

function WorkspaceExample() {
  const [activeNav, setActiveNav] = useState('boards');
  return (
    <div className="relative w-full overflow-hidden">
      <WorkspaceNav
        ariaLabel="Example navigation"
        header={
          <>
            <DockMark />
            <span className="text-style-heading">Nightdokk</span>
          </>
        }
        groups={NAV_DEMO_GROUPS.map((group) => ({
          title: group.title,
          items: group.items.map((item) => ({
            ...item,
            active: activeNav === item.id,
            onClick: () => setActiveNav(item.id),
          })),
        }))}
      />
    </div>
  );
}

function TableExample() {
  const [selectedRow, setSelectedRow] = useState('session-41');
  return (
    <Panel className="overflow-x-auto">
      <Table>
        <TableHead>
          <TableHeaderCell>Run</TableHeaderCell>
          <TableHeaderCell>Tag</TableHeaderCell>
          <TableHeaderCell>Status</TableHeaderCell>
          <TableHeaderCell align="right">Updated</TableHeaderCell>
        </TableHead>
        <TableBody>
          {TABLE_DEMO_ROWS.map((row) => (
            <TableRow key={row.id} selected={selectedRow === row.id} onClick={() => setSelectedRow(row.id)}>
              <TableCell className="text-style-subheading">{row.title}</TableCell>
              <TableCell>
                <CodeTag className="text-heading">{row.tag}</CodeTag>
              </TableCell>
              <TableCell>
                <Badge tone={row.tone}>{row.status}</Badge>
              </TableCell>
              <TableCell align="right" className="text-style-caption tabular-nums">
                {row.updated}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}

export function NavigationTablesPage() {
  return (
    <div className="flex flex-col gap-6">
      <Section title="Workspace navigation" className="flex-col items-stretch">
        <WorkspaceExample />
      </Section>

      <Section title="Shared Data Table" className="flex-col items-stretch">
        <TableExample />
      </Section>
    </div>
  );
}
