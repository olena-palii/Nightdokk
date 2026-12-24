import { stageItems } from '@/domain/stages';
import { RUN_AGENTS } from '@/domain/runAgents';
import { isFinished } from '@/domain/orchestratorRuns';
import {
  durationSeconds,
  formatRunsQuery,
  formatSpan,
  tokenTotal,
  whyLine,
  runStageHeadings,
  RUN_STAGE_LABELS,
  type Connection,
  type ListedRun,
  type RunsQuery,
} from '@/domain/orchestratorRuns';
import { formatRoute } from '@/domain/route';
import { CrewPortrait, StageBar, StageNames, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '@/ui';
import { RunStateBadge } from './RunStateBadge';
import { formatTokens } from '@/domain/format';

const startedAt = (run: ListedRun) => (run.started_at === null ? '—' : new Date(run.started_at).toLocaleString());

function Duration({ run }: { run: ListedRun }) {
  const seconds = durationSeconds(run);
  return <>{seconds === null ? '—' : formatSpan(seconds)}</>;
}

const COORDINATOR = RUN_AGENTS.Cove;

export function RunsTable({ runs, connection, query }: { runs: readonly ListedRun[]; connection: Connection; query: RunsQuery }) {
  return (
    <Table className="product-runs">
      <caption className="sr-only">Orchestrator runs</caption>
      <TableHead sticky>
        <TableHeaderCell>Status</TableHeaderCell>
        <TableHeaderCell>Agent &amp; run</TableHeaderCell>
        <TableHeaderCell>
          <StageNames items={runStageHeadings} />
        </TableHeaderCell>
        <TableHeaderCell>Started</TableHeaderCell>
        <TableHeaderCell align="right">Tokens · Time</TableHeaderCell>
      </TableHead>
      <TableBody>
        {runs.map((run) => {
          const tokens = tokenTotal(run);
          return (
            <TableRow key={run.id}>
              <TableCell>
                <RunStateBadge run={run} connection={connection} />
              </TableCell>
              <TableCell>
                <div className="flex min-w-48 items-center gap-3">
                  <CrewPortrait member={COORDINATOR.name} />
                  <div>
                    <a
                      href={`${formatRoute({ page: 'agents', tab: 'orchestrators', runId: run.id, detailTab: 'chat' })}${formatRunsQuery(query)}`}
                      className="text-action block text-style-body font-medium">
                      {run.title}
                    </a>
                    <div className="run-meta">
                      <b>{COORDINATOR.name}</b> · #{run.id.slice(0, 8)}
                    </div>
                  </div>
                </div>
              </TableCell>

              <TableCell className="rail-cell">
                {(connection === 'live' || isFinished(run)) && <StageBar items={stageItems(run)} />}
                <div className="stage-line">
                  <strong>{RUN_STAGE_LABELS[run.stage].label}</strong>
                  <p>{whyLine(run, connection)}</p>
                </div>
              </TableCell>
              <TableCell>{startedAt(run)}</TableCell>
              <TableCell align="right">
                <span className="usage-total">{tokens === null ? '—' : formatTokens(tokens)}</span>
                <span className="block text-text-muted">
                  <Duration run={run} />
                </span>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
