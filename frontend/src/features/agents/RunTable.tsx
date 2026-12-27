import { Fragment, useEffect, useRef } from 'react';
import { formatElapsed, formatUsage, formatUsd, hasWorktree, runTotals } from '@/domain/format';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { runSignal } from '@/domain/stages';
import { ownerMove } from '@/domain/ownerMove';
import { DoneDayRow } from '@/features/done-days/DoneDayRow';
import { OwnerMoveLabel } from './OwnerMoveLabel';
import { runStageHeadings } from '@/domain/orchestratorRuns';
import { FailureNote, CurrentStage, RoundsCell, IssuesCell } from '@/features/run-progress/RunProgress';
import { runTrouble } from '@/domain/runTrouble';
import type { Run } from '@/domain/types';
import { Badge, RunSignal, StageNames, cx, focusRing, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '@/ui';
import { AgentName, AgentPortrait } from '@/features/run-agent/RunAgent';
import { AgentIdentity } from '@/features/agent-identity/AgentIdentity';
import { LineChanges } from '@/features/pull-request-link/LineChanges';
import { RunBottleneckBadge } from '@/features/task-bottlenecks/BottleneckBadge';

export interface ListLayout {
  matrix: boolean;
  sessions: boolean;
  detailOpen: boolean;
  days?: boolean;
}

export function listLayout(sessions: boolean, detailOpen: boolean, days = false): ListLayout {
  const matrix = !sessions && !detailOpen;
  return { matrix, sessions, detailOpen, days };
}

interface RowActions {
  onSelect: (runId: string) => void;
  onOpenPr: (runId: string) => void;
  onShowUncommitted: (runId: string) => void;
}

function RunStatusBadge({ run, onSelect }: { run: Run; onSelect: () => void }) {
  const move = ownerMove(run);
  return (
    <button
      type="button"
      className="text-action"
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}>
      <RunSignal {...runSignal(run)} />
      {move && <OwnerMoveLabel move={move} />}
    </button>
  );
}

function CostTimeCell({ run, showCost, className }: { run: Run; showCost: boolean; className: string }) {
  const totals = runTotals(run);
  return (
    <TableCell align="right" className={className}>
      {showCost && (
        <span className="usage-total" title={formatUsage(totals)}>
          {totals.costComplete ? formatUsd(totals.costUsd) : formatUsage(totals)}
        </span>
      )}
      <span className={cx('block', showCost && 'text-text-faint')}>{formatElapsed(run.elapsedSec)}</span>
    </TableCell>
  );
}

function PrLinkLabel({ prNumber, onClick }: { prNumber: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className="text-action whitespace-nowrap">
      PR #{prNumber}
    </button>
  );
}

function RunCleanlinessBadge({ run, onDirtyClick }: { run: Run; onDirtyClick: () => void }) {
  if (!hasWorktree(run)) return null;
  if (!run.files.some((file) => file.uncommitted)) return <span className="font-medium text-text-secondary">Clean</span>;

  return (
    <button
      type="button"
      title="Show uncommitted changes"
      className={cx('dirty-link cursor-pointer font-medium', focusRing)}
      onClick={(event) => {
        event.stopPropagation();
        onDirtyClick();
      }}>
      Dirty
    </button>
  );
}

function OriginBadge({ run }: { run: Run }) {
  if (run.origin && run.origin !== 'nightdokk') {
    return <Badge tone="quiet">{run.origin === 'claude-desktop' ? 'Claude Desktop' : 'Terminal'} · read-only</Badge>;
  }
  if (run.category === 'blind_test') return <Badge tone="quiet">Blind test</Badge>;
  return null;
}

function RunTitleCell({ run, layout, actions }: { run: Run; layout: ListLayout; actions: RowActions }) {
  return (
    <TableCell className={layout.matrix ? 'min-w-60 py-2 align-top' : 'py-2 align-top'}>
      <div className="run-identity">
        <AgentPortrait run={run} />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              actions.onSelect(run.id);
            }}
            className="text-action flex items-center gap-2 text-left text-style-subheading">
            {run.title}
          </button>
          <div className="run-meta">
            <AgentName run={run} />
            <span title="Orchestrator profile">{run.profile}</span>
            <ProjectLabel projectId={run.projectId} />
            <RunBottleneckBadge runId={run.id} />
            <OriginBadge run={run} />
            <span className="run-meta-tail">
              <span className="text-style-code text-text-faint">{run.id}</span>
              {run.pr && <PrLinkLabel prNumber={run.pr.number} onClick={() => actions.onOpenPr(run.id)} />}
              {run.pr && <LineChanges run={run} />}
              <RunCleanlinessBadge run={run} onDirtyClick={() => actions.onShowUncommitted(run.id)} />
            </span>
          </div>
        </div>
      </div>
    </TableCell>
  );
}

function ActivityCell({ run }: { run: Run }) {
  const failed = runTrouble(run)?.tone === 'danger';
  return (
    <TableCell className="w-2/5 max-w-64 min-w-36 py-2 align-top">
      <AgentIdentity run={run} />
      {failed ? (
        <FailureNote run={run} />
      ) : (
        <p title={run.now} className="w-0 min-w-full truncate text-style-caption">
          {run.now}
        </p>
      )}
    </TableCell>
  );
}

function RunRow({ run, layout, selected, actions }: { run: Run; layout: ListLayout; selected: boolean; actions: RowActions }) {
  const { matrix, sessions, detailOpen } = layout;
  const numberCell = 'py-2 align-top text-style-caption tabular-nums whitespace-nowrap';
  return (
    <TableRow selected={selected} onClick={() => actions.onSelect(run.id)}>
      <TableCell className={cx('py-2 align-top', matrix && 'w-px pr-1')}>
        <RunStatusBadge run={run} onSelect={() => actions.onSelect(run.id)} />
      </TableCell>
      <RunTitleCell run={run} layout={layout} actions={actions} />
      {sessions && !detailOpen && <ActivityCell run={run} />}
      {matrix && <CurrentStage run={run} />}
      {matrix && <RoundsCell run={run} />}
      {matrix && <IssuesCell run={run} />}
      <CostTimeCell run={run} showCost={!detailOpen} className={numberCell} />
    </TableRow>
  );
}

function columnCount({ matrix, sessions, detailOpen }: ListLayout): number {
  if (matrix) return 6;
  return sessions && !detailOpen ? 4 : 3;
}

function tableBox({ matrix, sessions, detailOpen }: ListLayout): string {
  if (matrix) return 'run-matrix-box';
  return sessions && !detailOpen ? 'run-sessions-box' : 'run-narrow-box';
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return true;
  return Boolean(target.closest('[role="dialog"], [role="tablist"], [role="menu"]'));
}

function nextRunIndex(runs: readonly Run[], selectedRunId: string | undefined, key: 'ArrowUp' | 'ArrowDown'): number {
  const currentIdx = runs.findIndex((run) => run.id === selectedRunId);
  if (key === 'ArrowDown') return currentIdx < 0 ? 0 : Math.min(runs.length - 1, currentIdx + 1);
  return currentIdx <= 0 ? 0 : currentIdx - 1;
}

function arrowKey(event: KeyboardEvent): 'ArrowUp' | 'ArrowDown' | null {
  if (event.altKey || event.ctrlKey || event.metaKey || isEditableTarget(event.target)) return null;
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') return event.key;
  return null;
}

function ownsArrowKeys(container: HTMLElement, hasSelection: boolean): boolean {
  const focused = document.activeElement;
  if (container.contains(focused)) return true;
  return hasSelection && (focused === null || focused === document.body);
}

function useArrowNavigation(
  containerRef: React.RefObject<HTMLDivElement | null>,
  runs: readonly Run[],
  selectedRunId: string | undefined,
  onSelect: (runId: string) => void,
) {
  useEffect(() => {
    if (runs.length === 0) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      const key = arrowKey(event);
      if (!key) return;
      const container = containerRef.current;
      if (!container || !ownsArrowKeys(container, selectedRunId !== undefined)) return;
      const nextRun = runs[nextRunIndex(runs, selectedRunId, key)];
      if (!nextRun || nextRun.id === selectedRunId) return;
      event.preventDefault();
      onSelect(nextRun.id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [containerRef, runs, selectedRunId, onSelect]);

  useEffect(() => {
    containerRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [containerRef, selectedRunId]);
}

function RunHead({ matrix, sessions, detailOpen }: ListLayout) {
  return (
    <TableHead sticky>
      <TableHeaderCell>Status</TableHeaderCell>
      <TableHeaderCell>{matrix ? 'Agent & run' : 'Run'}</TableHeaderCell>
      {sessions && !detailOpen && <TableHeaderCell>Activity</TableHeaderCell>}
      {matrix && (
        <>
          <TableHeaderCell>
            <StageNames items={runStageHeadings} />
          </TableHeaderCell>
          <TableHeaderCell>Round</TableHeaderCell>
          <TableHeaderCell>Issues</TableHeaderCell>
        </>
      )}
      <TableHeaderCell align="right" className="whitespace-nowrap">
        {detailOpen ? 'Time' : matrix ? 'Cost · Time' : 'Cost / Time'}
      </TableHeaderCell>
    </TableHead>
  );
}
export function RunTable({
  runs,
  layout,
  selectedRunId,
  actions,
}: {
  runs: readonly Run[];
  layout: ListLayout;
  selectedRunId: string | undefined;
  actions: RowActions;
}) {
  const { matrix } = layout;
  const containerRef = useRef<HTMLDivElement>(null);
  useArrowNavigation(containerRef, runs, selectedRunId, actions.onSelect);

  return (
    <div ref={containerRef} className={tableBox(layout)}>
      <Table className={matrix ? 'run-grid run-matrix' : 'run-grid'}>
        <RunHead {...layout} />
        <TableBody>
          {runs.map((run, index) => (
            <Fragment key={run.id}>
              {layout.days && <DoneDayRow runs={runs} index={index} columns={columnCount(layout)} />}
              <RunRow run={run} layout={layout} selected={selectedRunId === run.id} actions={actions} />
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
