from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from nightdokk.core.ports import (
    RunQuery,
    RunRepositoryPort,
    SessionRepositoryPort,
    TokenCounts,
    TokenUsageRepositoryPort,
)
from nightdokk.core.runs import SessionRun, WorkflowRun, add_counts, build_runs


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
    ) -> None:
        self._runs = runs
        self._sessions = sessions
        self._usage = usage

    def list_runs(
        self,
        limit: int,
        project_id: UUID | None = None,
        before: UUID | None = None,
        kind: Literal["session", "workflow"] | None = None,
    ) -> list[SessionRun | WorkflowRun]:
        query = RunQuery(limit=limit, project_id=project_id, before=before, kind=kind)
        return build_runs(self._runs.list_run_records(query))

    def get_run(self, run_id: UUID) -> SessionRun | WorkflowRun:
        runs = build_runs(self._runs.get_run_records(run_id))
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
