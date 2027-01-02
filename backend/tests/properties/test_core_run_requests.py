from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.models import OrchestratorRunState
from nightdokk.core.pull_request_checks import Judgement, Verdict
from nightdokk.core.pull_requests import RemoteProblem
from nightdokk.core.run_requests import RunPullRequest, request_question
from nightdokk.core.run_stages import RunFacts

COMMIT, OTHER = "a" * 40, "b" * 40
GOING = st.sampled_from([OrchestratorRunState.RUNNING, OrchestratorRunState.WAITING_INPUT])
REQUESTS = st.builds(
    RunPullRequest,
    commit=st.sampled_from([None, COMMIT, OTHER]),
    judgement=st.none() | st.builds(Judgement, verdict=st.sampled_from(Verdict)),
    problem=st.none() | st.sampled_from(RemoteProblem),
)
FACTS = st.builds(
    RunFacts,
    head=st.just(COMMIT),
    checks_passed=st.sampled_from([dict[str, bool](), {COMMIT: True}, {COMMIT: False}]),
    unchecked=st.sampled_from([frozenset[str](), frozenset({COMMIT})]),
)


@given(REQUESTS, FACTS, st.sampled_from(OrchestratorRunState))
def test_only_a_run_that_goes_on_asks(
    request: RunPullRequest, facts: RunFacts, run: OrchestratorRunState
) -> None:
    if request_question(request, facts, run) is not None:
        assert run in (OrchestratorRunState.RUNNING, OrchestratorRunState.WAITING_INPUT)


@given(REQUESTS, FACTS, GOING)
def test_a_problem_asks_unless_it_goes_away_by_itself(
    request: RunPullRequest, facts: RunFacts, run: OrchestratorRunState
) -> None:
    question = request_question(request, facts, run)
    if request.problem in (RemoteProblem.UNREACHABLE, RemoteProblem.LOCAL_GIT):
        assert question == request_question(request.validated_copy(problem=None), facts, run)
    elif request.problem is not None:
        assert question == request.problem.value


@given(REQUESTS, FACTS, GOING)
def test_checks_are_asked_about_only_for_the_newest_commit_without_an_answer(
    request: RunPullRequest, facts: RunFacts, run: OrchestratorRunState
) -> None:
    question = request_question(request.validated_copy(problem=None), facts, run)
    verdict = None if request.judgement is None else request.judgement.verdict
    if verdict is not None and verdict in (Verdict.BROKEN, Verdict.NO_CHECKS, Verdict.SILENT):
        open_question = request.commit == COMMIT and not (facts.unchecked or facts.checks_passed)
        assert question == (verdict.value if open_question else None)
    else:
        assert question is None or verdict == Verdict.OTHER_HEAD
