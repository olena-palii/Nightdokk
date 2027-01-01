from typing import Annotated, Literal

from pydantic import BaseModel, Field, TypeAdapter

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
      state headRefOid mergeable
      commits(last: 1) { nodes { commit {
        oid
        checkSuites(first: 100) { nodes { status conclusion workflowRun { workflow { name } } } }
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
      } } }
    }
  }
}
"""

_PASSED = {"SUCCESS", "NEUTRAL", "SKIPPED"}
_BROKEN = {"ACTION_REQUIRED", "CANCELLED", "STALE", "STARTUP_FAILURE", "TIMED_OUT"}
_STATUSES = {
    "SUCCESS": CheckOutcome.PASSED,
    "FAILURE": CheckOutcome.FAILED,
    "ERROR": CheckOutcome.BROKEN,
}


class _Named(BaseModel):
    name: str


class _Workflow(BaseModel):
    workflow: _Named


class _Suite(BaseModel):
    status: str
    conclusion: str | None
    run: Annotated[_Workflow | None, Field(alias="workflowRun")]


class _Suites(BaseModel):
    nodes: list[_Suite]


class _Count(BaseModel):
    total: Annotated[int, Field(alias="totalCount")]


class _SuiteOfRun(BaseModel):
    run: Annotated[dict[str, int] | None, Field(alias="workflowRun")]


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


class _Page(BaseModel):
    has_more: Annotated[bool, Field(alias="hasNextPage")]


class _Contexts(BaseModel):
    page: Annotated[_Page, Field(alias="pageInfo")]
    nodes: list[Annotated[_CheckRun | _Status, Field(discriminator="kind")]]


class _Rollup(BaseModel):
    contexts: _Contexts


class _Commit(BaseModel):
    oid: str
    suites: Annotated[_Suites, Field(alias="checkSuites")]
    rollup: Annotated[_Rollup | None, Field(alias="statusCheckRollup")]


class _CommitNode(BaseModel):
    commit: _Commit


class _Commits(BaseModel):
    nodes: list[_CommitNode]


class _PullRequest(BaseModel):
    state: str
    head: Annotated[str, Field(alias="headRefOid")]
    mergeable: Literal["MERGEABLE", "CONFLICTING", "UNKNOWN"]
    commits: _Commits


class _Repository(BaseModel):
    pull_request: Annotated[_PullRequest, Field(alias="pullRequest")]


class _Data(BaseModel):
    repository: _Repository


class ChecksAnswer(BaseModel):
    data: _Data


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
    return [
        CheckResult(name=suite.run.workflow.name, outcome=CheckOutcome.BROKEN)
        for suite in commit.suites.nodes
        if suite.run is not None and suite.conclusion == "STARTUP_FAILURE"
    ]


def reading(answer: ChecksAnswer, required: frozenset[str]) -> PullRequestReading:
    found = answer.data.repository.pull_request
    commit = next(
        (node.commit for node in found.commits.nodes if node.commit.oid == found.head), None
    )
    contexts = commit.rollup.contexts if commit is not None and commit.rollup is not None else None
    suites = [] if commit is None else [suite for suite in commit.suites.nodes if suite.run]
    listed = [] if contexts is None else [node.result() for node in contexts.nodes]
    broken = [] if commit is None else _suite_results(commit)
    return PullRequestReading(
        state=PullRequestState(found.state.lower()),
        head=found.head,
        has_conflict={"MERGEABLE": False, "CONFLICTING": True}.get(found.mergeable),
        checks=(*listed, *broken),
        all_listed=commit is not None
        and all(suite.status == "COMPLETED" for suite in suites)
        and (contexts is None or not contexts.page.has_more),
        required=required,
    )
