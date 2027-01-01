from collections import Counter
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.models import (
    NoConnectionReason,
    OrchestratorLink,
    OrchestratorRun,
    OrchestratorRunState,
    PausedLimitInfo,
    Recovery,
    ResumeProblem,
    RetriesExhaustedReason,
    Session,
    SessionFailedReason,
    UsageLimitReason,
)
from nightdokk.core.ports import RunRecords, TokenCounts
from nightdokk.core.run_stages import RunFacts, RunStage, skipped_stages, stage
from nightdokk.core.runs import WorkflowRun, add_counts, build_runs
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState

NOW = datetime(2026, 12, 11, 12, 0, 0, tzinfo=UTC)
PROJECT = UUID(int=1)
NODE = UUID(int=2)
SNAPSHOT = UUID(int=3)


@dataclass(frozen=True)
class Plan:
    singles: list[SessionState]
    workflows: list[tuple[OrchestratorRunState, list[SessionState]]]
    usage: list[list[TokenCounts]]
    facts: list[RunFacts]
    offline: list[bool]


counts = st.builds(
    TokenCounts,
    st.integers(0, 10**6),
    st.integers(0, 10**6),
    st.integers(0, 10**6),
    st.integers(0, 10**6),
)


commits = st.sampled_from(["a" * 40, "b" * 40])
run_facts = st.builds(
    RunFacts,
    head=st.none() | commits,
    handed_over=st.frozensets(commits),
    checks_passed=st.dictionaries(commits, st.booleans()),
    reviewed=st.frozensets(commits),
)


@st.composite
def plans(draw: st.DrawFn) -> Plan:
    singles = draw(st.lists(st.sampled_from(SessionState), max_size=6))
    workflows = draw(
        st.lists(
            st.tuples(
                st.sampled_from(OrchestratorRunState),
                st.lists(st.sampled_from(SessionState), max_size=5),
            ),
            max_size=4,
        )
    )
    sessions = len(singles) + sum(len(steps) for _, steps in workflows)
    usage = draw(st.lists(st.lists(counts, max_size=4), min_size=sessions, max_size=sessions))
    facts = draw(st.lists(run_facts, min_size=len(workflows), max_size=len(workflows)))
    offline = draw(st.lists(st.booleans(), min_size=sessions, max_size=sessions))
    return Plan(singles, workflows, usage, facts, offline)


def _session(number: int, state: SessionState, run: UUID | None) -> Session:
    identifier = UUID(int=1000 + number)
    return Session(
        id=identifier,
        node_id=NODE,
        project_id=PROJECT,
        snapshot_id=SNAPSHOT,
        orchestrator=OrchestratorLink(run_id=run, step_id="step") if run else None,
        title=f"Session {number}",
        provider="codex",
        agent="coder",
        mode="autonomous",
        state=state,
        question_id=number + 1 if state == SessionState.WAITING_INPUT else None,
        paused_limit=PausedLimitInfo(resume_at=NOW) if state == SessionState.PAUSED_LIMIT else None,
        error_message="broke" if state == SessionState.FAILED else None,
        source_ref="main",
        branch_name=f"nightdokk/{run or identifier}",
        started_at=NOW if state != SessionState.QUEUED else None,
        finished_at=NOW if state in TERMINAL_STATES else None,
        created_at=NOW + timedelta(seconds=number),
        updated_at=NOW + timedelta(seconds=number),
    )


def _without_connection(session: Session) -> Session:
    problem = ResumeProblem(kind="no_connection", error="No connection.")
    return session.validated_copy(recovery=Recovery(problem=problem))


def _waits_for_connection(session: Session) -> bool:
    waiting = session.state in (SessionState.RUNNING, SessionState.PAUSED_LIMIT)
    return waiting and session.recovery.problem is not None


def _records(plan: Plan) -> RunRecords:
    sessions = [_session(number, state, None) for number, state in enumerate(plan.singles)]
    workflows: list[OrchestratorRun] = []
    for index, (state, steps) in enumerate(plan.workflows):
        run_id = UUID(int=500 + index)
        workflows.append(
            OrchestratorRun(
                id=run_id,
                project_id=PROJECT,
                node_id=NODE,
                snapshot_id=SNAPSHOT,
                name=f"Workflow {index}",
                current_step_id="step",
                state=state,
                failure=RetriesExhaustedReason(step_id="step")
                if state in (OrchestratorRunState.FAILED, OrchestratorRunState.CANCELLED)
                else None,
                created_at=NOW,
                updated_at=NOW + timedelta(hours=1),
            )
        )
        sessions.extend(_session(len(sessions), step, run_id) for step in steps)
    sessions = [
        _without_connection(session) if offline else session
        for session, offline in zip(sessions, plan.offline, strict=True)
    ]
    usage = {
        session.id: add_counts(rows) for session, rows in zip(sessions, plan.usage, strict=True)
    }
    heads = [session.id for session in sessions if session.orchestrator is None]
    tags = {
        head: (f"tag-{head.int % 3}", "shared")
        for head in [*heads, *(run.id for run in workflows)]
        if head.int % 2 == 0
    }
    facts = {run.id: entry for run, entry in zip(workflows, plan.facts, strict=True)}
    questions = {session.id: f"Question of {session.title}" for session in sessions}
    return RunRecords(
        sessions=sessions,
        workflows=workflows,
        usage=usage,
        models={session.id: (f"model-{session.id.int % 3}",) for session in sessions},
        tags=tags,
        facts=facts,
        questions=questions,
        pull_requests={},
    )


@given(plans())
def test_every_session_belongs_to_exactly_one_run(plan: Plan) -> None:
    records = _records(plan)

    runs = build_runs(records)

    owners = Counter(session_id for run in runs for session_id in run.session_ids)
    assert owners == Counter(session.id for session in records.sessions)
    assert len(runs) == len(plan.singles) + len(plan.workflows)


@given(plans())
def test_run_usage_adds_up_to_every_recorded_row(plan: Plan) -> None:
    records = _records(plan)

    runs = build_runs(records)

    every_row = add_counts(row for rows in plan.usage for row in rows)
    assert add_counts(run.usage for run in runs) == every_row
    for run in runs:
        assert run.usage == add_counts(records.usage[session] for session in run.session_ids)


def _workflow_state(stored: OrchestratorRun, latest: Session | None) -> SessionState:
    state = SessionState(stored.state.value)
    asking = latest is not None and latest.state == SessionState.WAITING_INPUT
    return SessionState.WAITING_INPUT if asking and state not in TERMINAL_STATES else state


def _workflow_reason(stored: OrchestratorRun, latest: Session | None) -> object:
    paused = stored.state == OrchestratorRunState.PAUSED_LIMIT
    if latest is None or not (paused or stored.state == OrchestratorRunState.RUNNING):
        return stored.failure
    if _waits_for_connection(latest):
        return NoConnectionReason()
    if paused and latest.state == SessionState.PAUSED_LIMIT:
        return UsageLimitReason(resume_at=NOW)
    return stored.failure


def _session_reason(session: Session) -> object:
    if _waits_for_connection(session):
        return NoConnectionReason()
    if session.state == SessionState.PAUSED_LIMIT:
        return UsageLimitReason(resume_at=NOW)
    failed = session.state == SessionState.FAILED
    return SessionFailedReason(error="broke") if failed else None


@given(plans())
def test_a_run_reports_the_state_and_reason_it_is_in(plan: Plan) -> None:
    records = _records(plan)
    stored = {run.id: run for run in records.workflows}
    sessions = {session.id: session for session in records.sessions}

    for run in build_runs(records):
        assert (run.finished_at is not None) == (run.state in TERMINAL_STATES)
        if run.kind == "workflow":
            latest = next((s for s in reversed(records.sessions) if s.id in run.session_ids), None)
            assert run.state == _workflow_state(stored[run.id], latest)
            assert run.reason == _workflow_reason(stored[run.id], latest)
        else:
            assert run.state == sessions[run.id].state
            assert run.reason == _session_reason(sessions[run.id])


def _workflows(plan: Plan) -> list[WorkflowRun]:
    runs = [run for run in build_runs(_records(plan)) if isinstance(run, WorkflowRun)]
    return sorted(runs, key=lambda run: run.id)


@given(plans())
def test_a_run_carries_the_tags_stored_under_its_id(plan: Plan) -> None:
    records = _records(plan)

    for run in build_runs(records):
        assert run.tags == records.tags.get(run.id, ())


@given(plans())
def test_a_workflow_run_is_in_the_stage_its_facts_give(plan: Plan) -> None:
    records = _records(plan)

    for run in build_runs(records):
        if isinstance(run, WorkflowRun):
            finished = run.state == SessionState.COMPLETED or run.approval is not None
            facts = records.facts[run.id]
            steps = [each for each in records.sessions if each.id in run.session_ids]
            works = bool(steps) and steps[-1].state not in TERMINAL_STATES
            assert run.stage == (RunStage.WORK if works else stage(facts, finished=finished))
            assert run.skipped_stages == skipped_stages(facts, finished=finished)


@given(plans())
def test_runs_are_listed_newest_first(plan: Plan) -> None:
    runs = build_runs(_records(plan))

    keys = [(run.created_at, run.id) for run in runs]
    assert keys == sorted(keys, reverse=True)


def test_a_step_of_a_run_that_was_not_read_is_rejected() -> None:
    orphan = _session(0, SessionState.RUNNING, UUID(int=99))

    with pytest.raises(ValueError, match="was not read"):
        build_runs(
            RunRecords(
                sessions=[orphan],
                workflows=[],
                usage={},
                models={},
                tags={},
                facts={},
                questions={},
                pull_requests={},
            )
        )


@given(plans())
def test_a_run_shows_the_question_of_the_step_that_waits_for_you(plan: Plan) -> None:
    records = _records(plan)
    sessions = {entry.id: entry for entry in records.sessions}

    for run in build_runs(records):
        latest = sessions[run.session_ids[-1]] if run.session_ids else None
        if latest is None or latest.question_id is None or run.state in TERMINAL_STATES:
            assert run.question is None
            continue
        assert run.state == SessionState.WAITING_INPUT
        assert run.question is not None
        assert (run.question.session_id, run.question.id) == (latest.id, latest.question_id)
        assert run.question.prompt == records.questions[latest.id]


@given(plans())
def test_a_workflow_run_lists_the_effort_of_each_step_in_order(plan: Plan) -> None:
    records = _records(plan)
    for run in build_runs(records):
        if not isinstance(run, WorkflowRun):
            continue
        assert [step.session_id for step in run.steps] == list(run.session_ids)
        assert add_counts(step.usage for step in run.steps) == run.usage
        for step in run.steps:
            assert step.models == records.models[step.session_id]


@given(plans())
def test_a_workflow_run_shows_an_approval_only_while_its_gate_waits(plan: Plan) -> None:
    for run, (state, steps) in zip(_workflows(plan), plan.workflows, strict=True):
        waits = state == OrchestratorRunState.WAITING_INPUT and len(steps) > 0
        assert (run.approval is not None) == waits
        if run.approval is not None:
            assert run.approval.session_id == run.session_ids[-1]
