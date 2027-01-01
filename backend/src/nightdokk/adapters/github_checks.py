from typing import Annotated, Literal

from pydantic import BaseModel, Field, TypeAdapter, field_validator

from nightdokk.core.pull_request_checks import (
    CheckOutcome,
    CheckResult,
    PullRequestReading,
    PullRequestState,
)

READ = """
query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      title state headRefOid mergeable baseRefName mergeCommit { oid }
      baseRef {
        refUpdateRule { requiredStatusCheckContexts }
        branchProtectionRule { requiredStatusCheckContexts }
      }
      potentialMergeCommit { ...Checks }
      commits(last: 1) { nodes { commit { ...Checks } } }
    }
  }
}
fragment Checks on Commit {
  oid
  checkSuites(first: 100) {
    pageInfo { hasNextPage }
    nodes {
      status conclusion branch { name }
      workflowRun { databaseId event workflow { databaseId name } }
    }
  }
  statusCheckRollup { contexts(first: 100) {
    pageInfo { hasNextPage }
    nodes {
      __typename
      ... on CheckRun {
        name status conclusion detailsUrl
        checkSuite { workflowRun { databaseId } }
        steps(first: 1) { totalCount }
      }
      ... on StatusContext { context state targetUrl }
    }
  } }
}
"""

_UNFILLED = "${{"
_PASSED = {"SUCCESS", "NEUTRAL", "SKIPPED"}
_BROKEN = {"ACTION_REQUIRED", "CANCELLED", "STALE", "STARTUP_FAILURE", "TIMED_OUT"}
_STATUSES = {
    "SUCCESS": CheckOutcome.PASSED,
    "FAILURE": CheckOutcome.FAILED,
    "ERROR": CheckOutcome.BROKEN,
}


class _Page(BaseModel):
    has_more: Annotated[bool, Field(alias="hasNextPage")]


class _Named(BaseModel):
    id: Annotated[int, Field(alias="databaseId")]
    name: str


class _Workflow(BaseModel):
    id: Annotated[int, Field(alias="databaseId")]
    event: str
    workflow: _Named


class _Branch(BaseModel):
    name: str


class _Suite(BaseModel):
    status: str
    branch: _Branch | None
    conclusion: str | None
    run: Annotated[_Workflow | None, Field(alias="workflowRun")]

    @property
    def starts_for(self) -> tuple[object, ...]:
        branch = None if self.branch is None else self.branch.name
        return (branch,) if self.run is None else (branch, self.run.event, self.run.workflow.id)


class _Suites(BaseModel):
    page: Annotated[_Page, Field(alias="pageInfo")]
    nodes: list[_Suite]


class _Count(BaseModel):
    total: Annotated[int, Field(alias="totalCount")]


class _JobOfRun(BaseModel):
    id: Annotated[int, Field(alias="databaseId")]


class _SuiteOfRun(BaseModel):
    run: Annotated[_JobOfRun | None, Field(alias="workflowRun")]


def _is_expanded_to(name: str, other: str) -> bool:
    start, unfilled, _ = name.partition(_UNFILLED)
    if unfilled:
        return bool(start) and other.startswith(start)
    return other.startswith((f"{name} (", f"{name} / "))


class _CheckRun(BaseModel):
    kind: Annotated[Literal["CheckRun"], Field(alias="__typename")]
    name: str
    status: str
    conclusion: str | None
    url: Annotated[str | None, Field(alias="detailsUrl")]
    suite: Annotated[_SuiteOfRun, Field(alias="checkSuite")]
    steps: _Count | None

    def is_repeated_in(self, later: "list[_CheckRun]") -> bool:
        if self.conclusion == "SKIPPED":
            return True
        passed = self._outcome() == CheckOutcome.PASSED
        same = [each for each in later if each.name == self.name] or [
            each
            for each in later
            if _is_expanded_to(self.name, each.name)
            or (passed and _is_expanded_to(each.name, self.name))
        ]
        return any(passed or each.conclusion != "SKIPPED" for each in same)

    def result(self) -> CheckResult:
        return CheckResult(name=self.name, outcome=self._outcome(), url=self.url)

    def _outcome(self) -> CheckOutcome:
        if self.status != "COMPLETED" or self.conclusion is None:
            return CheckOutcome.PENDING
        if self.conclusion in _PASSED:
            return CheckOutcome.PASSED
        never_started = self.suite.run is not None and (self.steps is None or not self.steps.total)
        broke = self.conclusion in _BROKEN or never_started
        return CheckOutcome.BROKEN if broke else CheckOutcome.FAILED


class _Status(BaseModel):
    kind: Annotated[Literal["StatusContext"], Field(alias="__typename")]
    context: str
    state: str
    url: Annotated[str | None, Field(alias="targetUrl")]

    def result(self) -> CheckResult:
        outcome = _STATUSES.get(self.state, CheckOutcome.PENDING)
        return CheckResult(name=self.context, outcome=outcome, url=self.url)


class _Contexts(BaseModel):
    page: Annotated[_Page, Field(alias="pageInfo")]
    nodes: list[Annotated[_CheckRun | _Status, Field(discriminator="kind")]]


def _run_of(context: _CheckRun | _Status) -> int | None:
    job = context.suite.run if isinstance(context, _CheckRun) else None
    return None if job is None else job.id


class _Rollup(BaseModel):
    contexts: _Contexts


class _Commit(BaseModel):
    oid: str
    suites: Annotated[_Suites, Field(alias="checkSuites")]
    rollup: Annotated[_Rollup | None, Field(alias="statusCheckRollup")]

    @property
    def current_runs(self) -> dict[int, _Suite]:
        runs = {each.run.id: each for each in self.suites.nodes if each.run}
        jobs: dict[int | None, list[_CheckRun]] = {}
        for each in self._listed:
            if isinstance(each, _CheckRun):
                jobs.setdefault(_run_of(each), []).append(each)

        def repeats(later: int, run: int) -> bool:
            again = jobs.get(later, [])
            return runs[later].status != "COMPLETED" or all(
                job.is_repeated_in(again) for job in jobs.get(run, [])
            )

        def is_replaced(run: int) -> bool:
            return any(
                later > run and suite.starts_for == runs[run].starts_for and repeats(later, run)
                for later, suite in runs.items()
            )

        return {run: suite for run, suite in runs.items() if not is_replaced(run)}

    @property
    def _listed(self) -> list[_CheckRun | _Status]:
        return [] if self.rollup is None else self.rollup.contexts.nodes

    @property
    def contexts(self) -> list[_CheckRun | _Status]:
        every = {each.run.id for each in self.suites.nodes if each.run}
        replaced = every - set(self.current_runs)
        return [each for each in self._listed if _run_of(each) not in replaced]

    @property
    def is_all_listed(self) -> bool:
        pages = [self.suites.page, *([self.rollup.contexts.page] if self.rollup else [])]
        ended = all(each.status == "COMPLETED" for each in self.suites.nodes if each.run)
        return ended and not any(page.has_more for page in pages)


class _CommitNode(BaseModel):
    commit: _Commit


class _Commits(BaseModel):
    nodes: list[_CommitNode]


class _Protection(BaseModel):
    checks: Annotated[list[str] | None, Field(alias="requiredStatusCheckContexts")]


class _Base(BaseModel):
    for_viewer: Annotated[_Protection | None, Field(alias="refUpdateRule")]
    for_all: Annotated[_Protection | None, Field(alias="branchProtectionRule")]


class _Merged(BaseModel):
    oid: str


class _PullRequest(BaseModel):
    title: str
    merged_as: Annotated[_Merged | None, Field(alias="mergeCommit")]
    state: PullRequestState
    base: Annotated[str, Field(alias="baseRefName")]
    base_branch: Annotated[_Base | None, Field(alias="baseRef")]
    head: Annotated[str, Field(alias="headRefOid")]
    mergeable: Literal["MERGEABLE", "CONFLICTING", "UNKNOWN"]
    commits: _Commits
    test_merge: Annotated[_Commit | None, Field(alias="potentialMergeCommit")]

    @field_validator("state", mode="before")
    @classmethod
    def in_lower_case(cls, value: object) -> object:
        return value.lower() if isinstance(value, str) else value

    @property
    def protected_by(self) -> frozenset[str]:
        base = self.base_branch
        rules = () if base is None else (base.for_viewer, base.for_all)
        return frozenset(name for rule in rules if rule for name in rule.checks or ())


class _Repository(BaseModel):
    pull_request: Annotated[_PullRequest, Field(alias="pullRequest")]


class _Data(BaseModel):
    repository: _Repository


class ChecksAnswer(BaseModel):
    data: _Data

    @property
    def pull_request(self) -> _PullRequest:
        return self.data.repository.pull_request


class _Required(BaseModel):
    context: str


class _Parameters(BaseModel):
    checks: Annotated[list[_Required], Field(alias="required_status_checks")] = []


class _Rule(BaseModel):
    type: str
    parameters: _Parameters | None = None


RULES = TypeAdapter(list[_Rule])


def required_checks(rules: list[_Rule]) -> frozenset[str]:
    wanted = [rule.parameters for rule in rules if rule.type == "required_status_checks"]
    return frozenset(check.context for each in wanted if each for check in each.checks)


def _suite_results(commit: _Commit) -> list[CheckResult]:
    bad = (CheckOutcome.FAILED, CheckOutcome.BROKEN)
    explained = {_run_of(each) for each in commit.contexts if each.result().outcome in bad}
    return [
        CheckResult(
            name=suite.run.workflow.name, outcome=CheckOutcome.BROKEN, may_be_required=False
        )
        for run, suite in commit.current_runs.items()
        if suite.run and suite.conclusion not in (None, *_PASSED) and run not in explained
    ]


def _as_reported(required: frozenset[str], statuses: list[_Status]) -> frozenset[str]:
    spelled = {each.context.casefold(): each.context for each in statuses}
    return frozenset(spelled.get(name.casefold(), name) for name in required)


def reading(answer: ChecksAnswer, required: frozenset[str]) -> PullRequestReading:
    found = answer.pull_request
    commit = next(
        (node.commit for node in found.commits.nodes if node.commit.oid == found.head), None
    )
    checked = [each for each in (commit, found.test_merge) if each is not None]
    deciding = next((each for each in reversed(checked) if each.contexts), None)
    listed = [
        context.result().validated_copy(may_be_required=each is deciding)
        for each in checked
        for context in each.contexts
    ]
    broken = [result for each in checked for result in _suite_results(each)]
    reported = [] if deciding is None else deciding.contexts
    names = {each.result().name for each in reported}
    statuses = [each for each in reported if isinstance(each, _Status)]
    wanted = required | found.protected_by
    wanted = (wanted & names) | _as_reported(wanted - names, statuses)
    return PullRequestReading(
        state=found.state,
        head=found.head,
        has_conflict={"MERGEABLE": False, "CONFLICTING": True}.get(found.mergeable),
        checks=(*listed, *broken),
        all_listed=commit is not None and all(each.is_all_listed for each in checked),
        required=wanted,
        title=found.title,
        merged_as=None if found.merged_as is None else found.merged_as.oid,
    )
