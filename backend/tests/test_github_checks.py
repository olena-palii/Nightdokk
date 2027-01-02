import json
from datetime import timedelta

import pytest

from fake_gh import Gh, GitHubOf
from nightdokk.adapters.host import Completed
from nightdokk.core.pull_request_checks import PullRequestReading, judge
from nightdokk.core.pull_requests import GitHubRepository, RemoteError, RemoteProblem

HEAD = "a" * 40
RULES = [
    {"type": "deletion"},
    {
        "type": "required_status_checks",
        "parameters": {"required_status_checks": [{"context": "tests", "integration_id": 1}]},
    },
]


def _job(
    conclusion: str | None, *, steps: int = 3, status: str = "COMPLETED", run: int = 5
) -> dict[str, object]:
    return {
        "__typename": "CheckRun",
        "name": "tests",
        "status": status,
        "conclusion": conclusion,
        "detailsUrl": "https://example.test/job",
        "checkSuite": {"workflowRun": {"databaseId": run}},
        "steps": {"totalCount": steps},
    }


def _status(state: str) -> dict[str, object]:
    return {"__typename": "StatusContext", "context": "ci", "state": state, "targetUrl": None}


def _suite(
    status: str,
    conclusion: str | None,
    workflow: str | None,
    ids: tuple[int, int, str] = (5, 1, "push"),
) -> dict[str, object]:
    named = {"databaseId": ids[1], "name": workflow}
    run = None if workflow is None else {"databaseId": ids[0], "event": ids[2], "workflow": named}
    return {
        "status": status,
        "conclusion": conclusion,
        "branch": {"name": "nightdokk/one"},
        "workflowRun": run,
    }


def _answer(
    *contexts: dict[str, object],
    suites: tuple[dict[str, object], ...] = (),
    more: bool = False,
    mergeable: str = "MERGEABLE",
    oid: str = HEAD,
) -> Completed:
    listed = {"contexts": {"pageInfo": {"hasNextPage": more}, "nodes": list(contexts)}}
    commit = {
        "oid": oid,
        "checkSuites": {"pageInfo": {"hasNextPage": False}, "nodes": list(suites)},
        "statusCheckRollup": listed if contexts else None,
    }
    request = {
        "title": "feat: one",
        "mergeCommit": None,
        "state": "OPEN",
        "baseRefName": "release/1",
        "baseRef": {"refUpdateRule": None, "branchProtectionRule": None},
        "headRefOid": HEAD,
        "mergeable": mergeable,
        "commits": {"nodes": [{"commit": commit}]},
        "potentialMergeCommit": None,
    }
    return Completed(0, json.dumps({"data": {"repository": {"pullRequest": request}}}), "")


def _read(
    github_of: GitHubOf, answer: Completed, rules: Completed | None = None
) -> PullRequestReading:
    gh = Gh(answer, rules or Completed(0, json.dumps(RULES), ""))
    found = github_of(gh).read(GitHubRepository("someone", "project"), 12, lambda: False)
    assert "number=12" in gh.commands[0]
    assert any(
        "repos/someone/project/rules/branches/release%2F1" in part for part in gh.commands[1]
    )
    return found


@pytest.mark.parametrize(
    ("context", "outcome"),
    [
        (_job("SUCCESS"), "passed"),
        (_job("SKIPPED", steps=0), "passed"),
        (_job("NEUTRAL"), "passed"),
        (_job("FAILURE"), "failed"),
        (_job("FAILURE", steps=0), "broken"),
        (_job("CANCELLED"), "broken"),
        (_job("TIMED_OUT"), "broken"),
        (_job(None, status="IN_PROGRESS"), "pending"),
        (_job(None, status="QUEUED"), "pending"),
        (_status("SUCCESS"), "passed"),
        (_status("FAILURE"), "failed"),
        (_status("ERROR"), "broken"),
        (_status("PENDING"), "pending"),
        (_status("EXPECTED"), "pending"),
    ],
)
def test_each_state_of_a_check_is_read(
    context: dict[str, object], outcome: str, github_of: GitHubOf
) -> None:
    (check,) = _read(github_of, _answer(context)).checks

    assert check.outcome == outcome


def test_a_failed_check_of_an_app_without_steps_did_fail(github_of: GitHubOf) -> None:
    of_an_app = {**_job("FAILURE"), "checkSuite": {"workflowRun": None}, "steps": None}

    assert [check.outcome for check in _read(github_of, _answer(of_an_app)).checks] == ["failed"]


@pytest.mark.parametrize(
    ("mergeable", "conflict"), [("MERGEABLE", False), ("CONFLICTING", True), ("UNKNOWN", None)]
)
def test_a_conflict_that_github_still_looks_for_is_unknown(
    mergeable: str, conflict: bool | None, github_of: GitHubOf
) -> None:
    assert _read(github_of, _answer(mergeable=mergeable)).has_conflict is conflict


def test_the_list_is_complete_only_when_every_workflow_ended(github_of: GitHubOf) -> None:
    done, waits = _suite("COMPLETED", "SUCCESS", "CI"), _suite("QUEUED", None, "CI")
    idle_app = _suite("QUEUED", None, None)

    assert _read(github_of, _answer(_job("SUCCESS"), suites=(done, idle_app))).all_listed
    assert not _read(github_of, _answer(_job("SUCCESS"), suites=(done, waits))).all_listed
    assert not _read(github_of, _answer(_job("SUCCESS"), more=True)).all_listed
    assert not _read(github_of, _answer(_job("SUCCESS"), oid="b" * 40)).all_listed


def _with_test_merge(head: Completed, merged: Completed) -> Completed:
    said, other = json.loads(head.stdout), json.loads(merged.stdout)
    (node,) = other["data"]["repository"]["pullRequest"]["commits"]["nodes"]
    said["data"]["repository"]["pullRequest"]["potentialMergeCommit"] = node["commit"]
    return Completed(0, json.dumps(said), "")


@pytest.mark.parametrize("more", [False, True])
def test_checks_on_the_test_merge_of_github_count_too(more: bool, github_of: GitHubOf) -> None:
    merged = _answer(_status("FAILURE"), more=more, oid="c" * 40)

    found = _read(github_of, _with_test_merge(_answer(_job("SUCCESS")), merged))

    assert [(each.name, each.outcome) for each in found.checks] == [
        ("tests", "passed"),
        ("ci", "failed"),
    ]
    assert found.all_listed != more


def test_a_required_check_must_be_on_the_commit_that_github_decides_by(github_of: GitHubOf) -> None:
    merged = _answer(_status("SUCCESS"), oid="c" * 40)

    found = _read(github_of, _with_test_merge(_answer(_job("SUCCESS")), merged))

    judged = judge(found, HEAD, timedelta())
    assert (judged.verdict, judged.checks) == ("waiting", ("tests",))
    nothing_on_it = _with_test_merge(_answer(_job("SUCCESS")), _answer(oid="c" * 40))
    assert judge(_read(github_of, nothing_on_it), HEAD, timedelta()).verdict == "passed"


def test_a_private_project_without_rules_in_its_plan_has_no_required_checks(
    github_of: GitHubOf,
) -> None:
    upgrade = "Upgrade to GitHub Pro or make this repository public to enable this feature."
    found = _read(
        github_of, _answer(_job("SUCCESS")), Completed(1, "", f"gh: {upgrade} (HTTP 403)")
    )

    assert (found.required, found.all_listed) == (frozenset(), True)
    with pytest.raises(RemoteError):
        _read(github_of, _answer(), Completed(1, "", "gh: Resource not accessible (HTTP 403)"))


def test_a_workflow_on_the_test_merge_is_waited_for_and_can_be_broken(github_of: GitHubOf) -> None:
    def read(status: str, conclusion: str | None) -> PullRequestReading:
        merged = _answer(suites=(_suite(status, conclusion, "CI"),), oid="c" * 40)
        return _read(github_of, _with_test_merge(_answer(_job("SUCCESS")), merged))

    assert not read("QUEUED", None).all_listed
    assert [each.outcome for each in read("COMPLETED", "STARTUP_FAILURE").checks] == [
        "passed",
        "broken",
    ]


def test_a_second_page_of_workflows_or_rules_makes_the_list_incomplete(github_of: GitHubOf) -> None:
    answer = _answer(_job("SUCCESS"))
    more = answer.stdout.replace(
        '"checkSuites": {"pageInfo": {"hasNextPage": false}',
        '"checkSuites": {"pageInfo": {"hasNextPage": true}',
    )
    assert more != answer.stdout
    assert not _read(github_of, Completed(0, more, "")).all_listed
    full = Completed(0, json.dumps([{"type": "deletion"}] * 100), "")
    assert not _read(github_of, answer, full).all_listed


def test_two_workflows_with_the_same_name_both_count(github_of: GitHubOf) -> None:
    broken = _suite("COMPLETED", "STARTUP_FAILURE", "CI", (6, 1, "push"))
    passed = _suite("COMPLETED", "SUCCESS", "CI", (7, 2, "push"))

    (check,) = _read(github_of, _answer(suites=(broken, passed))).checks

    assert check.outcome == "broken"


def test_only_a_later_run_for_the_same_event_replaces_a_broken_one(github_of: GitHubOf) -> None:
    cancelled = _suite("COMPLETED", "CANCELLED", "CI", (6, 1, "push"))
    other_event = _suite("COMPLETED", "SUCCESS", "CI", (7, 1, "pull_request"))
    again = _suite("COMPLETED", "SUCCESS", "CI", (8, 1, "push"))

    (check,) = _read(github_of, _answer(suites=(cancelled, other_event))).checks

    assert check.outcome == "broken"
    assert _read(github_of, _answer(suites=(again, other_event, cancelled))).checks == ()


def test_a_run_of_another_branch_does_not_replace_a_broken_one(github_of: GitHubOf) -> None:
    cancelled = _suite("COMPLETED", "CANCELLED", "CI", (6, 1, "push"))
    elsewhere = _suite("COMPLETED", "SUCCESS", "CI", (7, 1, "push"))
    elsewhere["branch"] = {"name": "other"}

    (check,) = _read(github_of, _answer(suites=(cancelled, elsewhere))).checks

    assert check.outcome == "broken"


def test_jobs_of_a_replaced_run_no_longer_count(github_of: GitHubOf) -> None:
    cancelled = _suite("COMPLETED", "CANCELLED", "CI", (6, 1, "pull_request"))
    again = _suite("COMPLETED", "SUCCESS", "CI", (7, 1, "pull_request"))
    jobs = _job("CANCELLED", run=6), _job("SUCCESS", run=7)

    (check,) = _read(github_of, _answer(*jobs, suites=(cancelled, again))).checks

    assert check.outcome == "passed"


def test_a_run_for_another_reason_does_not_replace_a_failed_one(github_of: GitHubOf) -> None:
    opened = _suite("COMPLETED", "FAILURE", "CI", (6, 1, "pull_request"))
    labeled = _suite("COMPLETED", "SUCCESS", "CI", (7, 1, "pull_request"))
    other_job = {**_job("SUCCESS", run=7), "name": "labels"}

    found = _read(
        github_of, _answer(_job("FAILURE", run=6), other_job, suites=(opened, labeled))
    ).checks

    assert [(each.name, each.outcome) for each in found] == [
        ("tests", "failed"),
        ("labels", "passed"),
    ]


_MATRIX = "tests (${{ matrix.part }})"


@pytest.mark.parametrize(
    ("before", "after", "verdict"),
    [
        ({"tests": "FAILURE"}, {"tests": "SUCCESS"}, "passed"),
        ({"tests": "FAILURE"}, {"tests": "SKIPPED"}, "failed"),
        ({"tests": "CANCELLED"}, {"tests": "SKIPPED"}, "broken"),
        (
            {"tests": "FAILURE", "notify": "SUCCESS"},
            {"tests": "SUCCESS", "notify": "SKIPPED"},
            "passed",
        ),
        ({"tests": "FAILURE"}, {"labels": "SUCCESS"}, "failed"),
        ({"first": "SUCCESS", "tests": "SKIPPED"}, {"labels": "SUCCESS"}, "broken"),
        ({_MATRIX: "CANCELLED"}, {"tests (1)": "SUCCESS"}, "passed"),
        ({"a": "FAILURE", "tests": "SKIPPED"}, {"a": "SUCCESS", "b": "SUCCESS"}, "passed"),
        ({"tests": "CANCELLED"}, {"tests (1)": "SUCCESS"}, "passed"),
        ({"build": "CANCELLED"}, {"build / linux": "SUCCESS"}, "passed"),
        ({"build": "CANCELLED"}, {"builder": "SUCCESS"}, "broken"),
        ({"a": "SUCCESS", "a (b)": "FAILURE"}, {"a": "SUCCESS", "a (b)": "SKIPPED"}, "failed"),
        ({"a": "FAILURE", "a (b)": "SUCCESS"}, {"a": "SKIPPED", "a (b)": "SUCCESS"}, "failed"),
        ({"a (b)": "FAILURE"}, {"a": "SUCCESS"}, "failed"),
        ({"${{ matrix.os }}": "CANCELLED"}, {"labels": "SUCCESS"}, "broken"),
        ({_MATRIX: "CANCELLED"}, {"labels": "SUCCESS"}, "broken"),
        ({_MATRIX: "CANCELLED"}, {_MATRIX: "SKIPPED"}, "broken"),
        ({"tests (1)": "SUCCESS", "a": "FAILURE"}, {_MATRIX: "SKIPPED", "a": "SUCCESS"}, "passed"),
    ],
)
def test_a_later_run_counts_instead_only_when_it_did_what_had_not_passed(
    before: dict[str, str], after: dict[str, str], verdict: str, github_of: GitHubOf
) -> None:
    jobs = [
        {**_job(conclusion, run=run), "name": name}
        for run, listed in ((6, before), (7, after))
        for name, conclusion in listed.items()
    ]
    failed = _suite("COMPLETED", "CANCELLED", "CI", (6, 1, "pull_request"))
    again = _suite("COMPLETED", "SUCCESS", "CI", (7, 1, "pull_request"))

    found = _read(github_of, _answer(*jobs, suites=(failed, again)), Completed(0, "[]", ""))

    assert judge(found, HEAD, timedelta()).verdict == verdict


def test_an_earlier_run_does_not_count_while_a_later_one_works(github_of: GitHubOf) -> None:
    failed = _suite("COMPLETED", "FAILURE", "CI", (6, 1, "pull_request"))
    again = _suite("IN_PROGRESS", None, "CI", (7, 1, "pull_request"))
    first = {**_job("SUCCESS", run=7), "name": "first"}

    found = _read(github_of, _answer(_job("FAILURE", run=6), first, suites=(failed, again)))

    assert judge(found, HEAD, timedelta()).verdict == "waiting"


def test_a_required_status_is_looked_for_only_on_the_commit_that_decides(
    github_of: GitHubOf,
) -> None:
    wanted = {"required_status_checks": [{"context": "CI"}]}
    rules = Completed(0, json.dumps([{"type": "required_status_checks", "parameters": wanted}]), "")
    on_head = {**_status("SUCCESS"), "context": "CI"}

    merged = _answer(_status("SUCCESS"), oid="c" * 40)
    found = _read(github_of, _with_test_merge(_answer(on_head), merged), rules)

    assert judge(found, HEAD, timedelta()).verdict == "passed"


def test_a_required_status_is_found_in_any_case_but_a_job_is_not(github_of: GitHubOf) -> None:
    wanted = {"required_status_checks": [{"context": "CI"}, {"context": "Tests"}]}
    rules = Completed(0, json.dumps([{"type": "required_status_checks", "parameters": wanted}]), "")

    found = _read(github_of, _answer(_status("SUCCESS"), _job("SUCCESS")), rules)

    judged = judge(found, HEAD, timedelta())
    assert (judged.verdict, judged.checks) == ("waiting", ("Tests",))


@pytest.mark.parametrize(
    "conclusion",
    ["ACTION_REQUIRED", "CANCELLED", "FAILURE", "STALE", "STARTUP_FAILURE", "TIMED_OUT"],
)
def test_a_workflow_that_ended_badly_without_a_job_is_a_broken_check(
    conclusion: str, github_of: GitHubOf
) -> None:
    (check,) = _read(github_of, _answer(suites=(_suite("COMPLETED", conclusion, "CI"),))).checks

    assert (check.name, check.outcome) == ("CI", "broken")


def test_a_workflow_cancelled_before_its_first_job_is_a_broken_check(github_of: GitHubOf) -> None:
    passed, cancelled = (
        _suite("COMPLETED", "SUCCESS", "CI"),
        _suite("COMPLETED", "CANCELLED", "B", (6, 2, "push")),
    )
    again = _suite("COMPLETED", "SUCCESS", "B", (7, 2, "push"))

    found = _read(github_of, _answer(_job("SUCCESS"), suites=(passed, cancelled))).checks
    assert [(check.name, check.outcome) for check in found] == [
        ("tests", "passed"),
        ("B", "broken"),
    ]
    found = _read(github_of, _answer(_job("SUCCESS"), suites=(passed, cancelled, again))).checks
    assert [check.name for check in found] == ["tests"]
    with_job = _suite("COMPLETED", "CANCELLED", "CI")
    assert len(_read(github_of, _answer(_job("CANCELLED"), suites=(with_job,))).checks) == 1


def test_a_workflow_cancelled_after_a_job_passed_is_a_broken_check(github_of: GitHubOf) -> None:
    cancelled = _suite("COMPLETED", "CANCELLED", "CI")

    found = _read(github_of, _answer(_job("SUCCESS"), suites=(cancelled,))).checks

    assert [(check.name, check.outcome) for check in found] == [
        ("tests", "passed"),
        ("CI", "broken"),
    ]


def test_a_broken_workflow_does_not_count_as_the_required_check_of_its_name(
    github_of: GitHubOf,
) -> None:
    found = _read(github_of, _answer(suites=(_suite("COMPLETED", "STARTUP_FAILURE", "tests"),)))

    judged = judge(found, HEAD, timedelta())

    assert (judged.verdict, judged.checks) == ("waiting", ("tests",))


def test_the_checks_that_the_project_requires_are_read(github_of: GitHubOf) -> None:
    assert _read(github_of, _answer()).required == {"tests"}
    said = json.loads(_answer().stdout)
    rule = {
        "refUpdateRule": {"requiredStatusCheckContexts": ["old"]},
        "branchProtectionRule": {"requiredStatusCheckContexts": ["classic"]},
    }
    said["data"]["repository"]["pullRequest"] |= {"baseRef": rule}
    assert _read(github_of, Completed(0, json.dumps(said), "")).required == {
        "classic",
        "old",
        "tests",
    }


@pytest.mark.parametrize("state", ["MERGED", "CLOSED"])
def test_a_pull_request_that_ended_is_read_without_the_rules_of_its_branch(
    state: str, github_of: GitHubOf
) -> None:
    said = json.loads(_answer().stdout)
    said["data"]["repository"]["pullRequest"] |= {"state": state, "baseRef": None}
    gh = Gh(Completed(0, json.dumps(said), ""))

    found = github_of(gh).read(GitHubRepository("someone", "project"), 12, lambda: False)

    assert found.state == state.lower()


def test_an_answer_that_cannot_be_read_is_no_answer(github_of: GitHubOf) -> None:
    with pytest.raises(RemoteError) as failed:
        _read(github_of, Completed(0, '{"data": {"repository": {"pullRequest": null}}}', ""))

    assert failed.value.problem == RemoteProblem.UNREACHABLE
