from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, Field, StrictBool, StringConstraints, field_validator

from nightdokk.core.models import DomainModel
from nightdokk.core.run_start import MAX_TAG, MAX_TAGS, normalize_tags

MAX_TITLE = 200
MAX_TEXT = 4000

IssueSource = Literal["user", "review", "check", "coordinator"]
Priority = Literal["P0", "P1", "P2", "P3", "P4"]
DecisionKind = Literal[
    "fix_now", "out_of_plan", "not_a_problem", "duplicate", "deferred", "needs_you"
]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_TITLE)]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_TEXT)]


class NewIssue(DomainModel):
    title: Title
    details: Annotated[str, StringConstraints(max_length=MAX_TEXT)] = ""
    priority: Priority
    tags: list[str] = Field(default_factory=list, max_length=MAX_TAGS)
    process_cause: Text | None = None

    @field_validator("tags")
    @classmethod
    def _clean_tags(cls, tags: list[str]) -> list[str]:
        cleaned = list(normalize_tags(tags))
        if any(len(tag) > MAX_TAG for tag in cleaned):
            raise ValueError(f"A tag is at most {MAX_TAG} characters")
        return cleaned


class Decision(DomainModel):
    kind: DecisionKind
    reason: Text
    useful: StrictBool | None = None


class Issue(DomainModel):
    id: UUID
    run_id: UUID
    source: IssueSource
    found_by: str | None
    title: str
    details: str
    priority: Priority
    tags: tuple[str, ...]
    decision: Decision | None
    process_cause: str | None
    created_at: AwareDatetime
