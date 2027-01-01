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
      baseRef { refUpdateRule { requiredStatusCheckContexts } }
      potentialMergeCommit { ...Checks }
      commits(last: 1) { nodes { commit { ...Checks } } }
    }
  }
}
fragment Checks on Commit {
  oid
  checkSuites(first: 100) {
    pageInfo { hasNextPage }
    nodes { status conclusion workflowRun { databaseId event workflow { databaseId name } } }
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


class _Suite(BaseModel):
    status: str
    conclusion: str | None
    run: Annotated[_Workflow | None, Field(alias="workflowRun")]


class _Suites(BaseModel):
    page: Annotated[_Page, Field(alias="pageInfo")]
    nodes: list[_Suite]


class _Count(BaseModel):
    total: Annotated[int, Field(alias="totalCount")]


class _JobOfRun(BaseModel):
    id: Annotated[int, Field(alias="databaseId")]


class _SuiteOfRun(BaseModel):
    run: Annotated[_JobOfRun | None, Field(alias="workflowRun")]


class _CheckRun(BaseModel):
    kind: Annotated[Literal["CheckRun"], Field(alias="__typename")]
    name: str
    status: str
    conclusion: str | None
    url: Annotated[str | None, Field(alias="detailsUrl")]
    suite: Annotated[_SuiteOfRun, Field(alias="checkSuite")]
    steps: _Count | None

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


class _Rollup(BaseModel):
    contexts: _Contexts


class _Commit(BaseModel):
    oid: str
    suites: Annotated[_Suites, Field(alias="checkSuites")]
    rollup: Annotated[_Rollup | None, Field(alias="statusCheckRollup")]

    @property
    def contexts(self) -> list[_CheckRun | _Status]:
        return [] if self.rollup is None else self.rollup.contexts.nodes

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
    protection: Annotated[_Protection | None, Field(alias="refUpdateRule")]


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
        rule = None if self.base_branch is None else self.base_branch.protection
        return frozenset(() if rule is None else rule.checks or ())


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
    explained = {
        each.suite.run.id
        for each in commit.contexts
        if isinstance(each, _CheckRun)
        and each.suite.run is not None
        and each.result().outcome in (CheckOutcome.FAILED, CheckOutcome.BROKEN)
    }
    ended = [(each.run, each.conclusion) for each in commit.suites.nodes if each.run]
    ended.sort(key=lambda each: each[0].id)
    newest = {(run.workflow.id, run.event): (run, conclusion) for run, conclusion in ended}
    return [
        CheckResult(name=run.workflow.name, outcome=CheckOutcome.BROKEN, may_be_required=False)
        for run, conclusion in newest.values()
        if conclusion is not None and conclusion not in _PASSED and run.id not in explained
    ]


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
    return PullRequestReading(
        state=found.state,
        head=found.head,
        has_conflict={"MERGEABLE": False, "CONFLICTING": True}.get(found.mergeable),
        checks=(*listed, *broken),
        all_listed=commit is not None and all(each.is_all_listed for each in checked),
        required=required | found.protected_by,
        title=found.title,
        merged_as=None if found.merged_as is None else found.merged_as.oid,
    )
