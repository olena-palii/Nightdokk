from collections.abc import Callable, Mapping
from dataclasses import dataclass
from uuid import UUID

from nightdokk.app.node_watch import NodeWatch
from nightdokk.core.ports import (
    RunRecords,
    RunRepositoryPort,
    SessionRepositoryPort,
    TokenCounts,
    TokenUsageRepositoryPort,
)
from nightdokk.core.queue_holds import QueueHold
from nightdokk.core.run_query import RunQuery
from nightdokk.core.runs import (
    SessionRun,
    WorkflowRun,
    add_counts,
    build_runs,
    with_hold,
    without_node,
)


@dataclass(frozen=True, kw_only=True)
class ModelUsage(TokenCounts):
    model: str | None


@dataclass(frozen=True)
class SessionUsage:
    by_model: list[ModelUsage]
    totals: TokenCounts


class RunService:
    def __init__(
        self,
        runs: RunRepositoryPort,
        sessions: SessionRepositoryPort,
        usage: TokenUsageRepositoryPort,
        node: NodeWatch,
    ) -> None:
        self.held_runs: Callable[[], Mapping[UUID, QueueHold]] = dict
        self._node = node
        self._runs = runs
        self._sessions = sessions
        self._usage = usage

    def _build(self, records: RunRecords) -> list[SessionRun | WorkflowRun]:
        holds = self.held_runs()
        runs = [with_hold(run, holds) for run in build_runs(records)]
        return [without_node(run) for run in runs] if self._node.down else runs

    def list_runs(self, query: RunQuery) -> list[SessionRun | WorkflowRun]:
        return self._build(self._runs.list_run_records(query))

    def get_run(self, run_id: UUID) -> SessionRun | WorkflowRun:
        runs = self._build(self._runs.get_run_records(run_id))
        if not runs:
            raise LookupError(f"Run not found: {run_id}")
        return runs[0]

    def session_usage(self, session_id: UUID) -> SessionUsage:
        self._sessions.get_session(session_id)
        by_model = [
            ModelUsage(
                counts.input_tokens,
                counts.output_tokens,
                counts.cache_read_tokens,
                counts.cache_write_tokens,
                model=model,
            )
            for model, counts in self._usage.usage_by_model(session_id).items()
        ]
        return SessionUsage(by_model=by_model, totals=add_counts(by_model))
