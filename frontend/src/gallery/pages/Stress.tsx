import { useState } from 'react';
import { BoardTabsBar } from '@/features/board-tabs/BoardTabsBar';
import { DefinitionFilter } from '@/features/definition-filter/DefinitionFilter';
import { VersionInsight } from '@/features/usage-comparison/VersionInsight';
import { PrototypeStoreProvider } from '@/prototype/store';
import type { DefinitionUsage } from '@/domain/usageMetrics';
import type { Usage } from '@/domain/usage';
import type { Board } from '@/domain/types';
import { Panel, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '@/ui';
import { Section } from '@/gallery/chrome';

const STRESS_BOARDS: Board[] = Array.from({ length: 50 }, (_, index) => {
  const num = index + 1;
  return {
    id: `stress-board-${String(num)}`,
    key: `ND-${String(100 + num)}`,
    projectId: 'nightdokk',
    name: num % 7 === 0 ? `Board ${String(num)} · Autonomous Refactoring & Regression Pipeline` : `Board ${String(num)}`,
  };
});

const STRESS_DEFINITIONS: string[] = Array.from({ length: 100 }, (_, index) => {
  const num = index + 1;
  return num % 2 === 0 ? `agent-worker-${String(num).padStart(3, '0')}` : `skill-check-${String(num).padStart(3, '0')}`;
});

const STRESS_ROWS: Usage[] = Array.from({ length: 20 }, (_, index) => {
  const version = index + 1;
  return {
    runId: `stress-run-${String(version)}`,
    day: `2026-12-${String((index % 14) + 1).padStart(2, '0')}`,
    name: 'stress-reviewer',
    version,
    tokens: 4_000 + version * 350,
    events: 8 + (version % 5),
    errors: version % 4 === 0 ? 1 : 0,
    reviewRejections: version % 5 === 0 ? 1 : 0,
    issues: [],
  };
});

const STRESS_DEFINITION_USAGE: DefinitionUsage = {
  name: 'stress-reviewer',
  totals: {
    runs: STRESS_ROWS.length,
    tokens: STRESS_ROWS.reduce((sum, row) => sum + row.tokens, 0),
    events: STRESS_ROWS.reduce((sum, row) => sum + row.events, 0),
    errors: STRESS_ROWS.reduce((sum, row) => sum + row.errors, 0),
    reviewRejections: STRESS_ROWS.reduce((sum, row) => sum + row.reviewRejections, 0),
  },
  versions: [...STRESS_ROWS].reverse().map((row) => ({
    version: row.version,
    totals: {
      runs: 1,
      tokens: row.tokens,
      events: row.events,
      errors: row.errors,
      reviewRejections: row.reviewRejections,
    },
  })),
};

export function StressGalleryPage() {
  const [activeBoardId, setActiveBoardId] = useState<string>(STRESS_BOARDS[0]?.id ?? 'stress-board-1');
  const [selectedDefinitions, setSelectedDefinitions] = useState<string[]>([]);
  const [together, setTogether] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <Section title="50 Boards Overflow Tabs" className="flex-col flex-nowrap items-stretch">
        <Panel padding="sm" className="min-w-0">
          <PrototypeStoreProvider>
            <BoardTabsBar
              boards={STRESS_BOARDS}
              activeBoardId={activeBoardId}
              archivedCount={0}
              showArchived={false}
              canArchiveActive={false}
              notifications={{}}
              onSelect={setActiveBoardId}
              onAdd={() => {}}
              onArchiveActive={() => {}}
              onToggleArchived={() => {}}
            />
          </PrototypeStoreProvider>
        </Panel>
      </Section>

      <Section title="100 Definitions Filter" className="flex-col flex-nowrap items-stretch">
        <Panel padding="md" className="min-w-0">
          <DefinitionFilter
            options={STRESS_DEFINITIONS}
            selected={selectedDefinitions}
            onChange={setSelectedDefinitions}
            together={together}
            onTogetherChange={setTogether}
          />
        </Panel>
      </Section>

      <Section title="20 Versions Comparison" className="flex-col flex-nowrap items-stretch">
        <VersionInsight definition={STRESS_DEFINITION_USAGE} rows={STRESS_ROWS} />
      </Section>

      <Section title="Table with Hidden Caption & Long Unbreakable Content" className="flex-col flex-nowrap items-stretch">
        <Panel className="min-w-0 overflow-x-auto">
          <Table>
            <caption className="sr-only">Stress table with visually hidden caption</caption>
            <TableHead>
              <TableHeaderCell>Identifier</TableHeaderCell>
              <TableHeaderCell>Unbreakable path</TableHeaderCell>
              <TableHeaderCell align="right">Tokens</TableHeaderCell>
            </TableHead>
            <TableBody>
              {Array.from({ length: 8 }, (_, index) => (
                <TableRow key={index}>
                  <TableCell>stress-{String(index + 1)}</TableCell>
                  <TableCell className="max-w-xs [overflow-wrap:anywhere]">
                    {'/very/long/unbreakable/worktree_segment_'.repeat(4)}run_{String(index + 1)}
                  </TableCell>
                  <TableCell align="right">{(12_500 + index * 1_100).toLocaleString()}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      </Section>
    </div>
  );
}
