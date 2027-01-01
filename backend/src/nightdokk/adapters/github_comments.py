from collections.abc import Callable, Iterable
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, Field

from nightdokk.core.request_comments import Conversation, Said

_SAID = """
  id body url publishedAt lastEditedAt createdAt isMinimized
  authorAssociation viewerDidAuthor author { __typename login }
"""
COMMENTS = f"""
query($owner: String!, $name: String!, $number: Int!) {{
  repository(owner: $owner, name: $name) {{
    pullRequest(number: $number) {{
      comments(last: 100) {{ nodes {{ {_SAID} }} }}
      reviews(last: 100) {{ nodes {{ state {_SAID} }} }}
      reviewThreads(last: 100) {{ nodes {{
        id isResolved path line
        comments(last: 50) {{ nodes {{ state {_SAID} }} }}
      }} }}
    }}
  }}
}}
"""
REPLY = """
mutation($thread: ID!, $body: String!) {
  addPullRequestReviewThreadReply(
    input: {pullRequestReviewThreadId: $thread, body: $body}
  ) { comment { id } }
}
"""
RESOLVE = """
mutation($thread: ID!) {
  resolveReviewThread(input: {threadId: $thread}) { thread { isResolved } }
}
"""
REOPEN = """
mutation($thread: ID!) {
  unresolveReviewThread(input: {threadId: $thread}) { thread { isResolved } }
}
"""
_MAY_BE_TRUSTED = {"OWNER", "MEMBER", "COLLABORATOR"}


class _Author(BaseModel):
    kind: Annotated[str, Field(alias="__typename")]
    login: str


class _Said(BaseModel):
    id: str
    body: str
    url: str
    created: Annotated[datetime, Field(alias="createdAt")]
    published: Annotated[datetime | None, Field(alias="publishedAt")]
    edited: Annotated[datetime | None, Field(alias="lastEditedAt")]
    hidden: Annotated[bool, Field(alias="isMinimized")]
    association: Annotated[str, Field(alias="authorAssociation")]
    own: Annotated[bool, Field(alias="viewerDidAuthor")]
    author: _Author | None
    state: str | None = None

    @property
    def needs_right(self) -> str | None:
        trusted = self.association in _MAY_BE_TRUSTED and not self.own
        person = self.author if self.author is not None and self.author.kind == "User" else None
        return person.login if trusted and person is not None else None

    def said(self, writers: frozenset[str]) -> Said:
        return Said(
            id=self.id,
            author="someone" if self.author is None else self.author.login,
            body=self.body,
            at=max(at for at in (self.created, self.published, self.edited) if at is not None),
            may_change=self.own or self.needs_right in writers,
            by_this_account=self.own,
            is_draft=self.state == "PENDING",
        )


class _ManySaid(BaseModel):
    nodes: list[_Said]


class _Thread(BaseModel):
    id: str
    resolved: Annotated[bool, Field(alias="isResolved")]
    path: str
    line: int | None
    comments: _ManySaid


class _Threads(BaseModel):
    nodes: list[_Thread]


class _PullRequest(BaseModel):
    comments: _ManySaid
    reviews: _ManySaid
    threads: Annotated[_Threads, Field(alias="reviewThreads")]


class _Repository(BaseModel):
    pull_request: Annotated[_PullRequest, Field(alias="pullRequest")]


class _Data(BaseModel):
    repository: _Repository


class CommentsAnswer(BaseModel):
    data: _Data


class PermissionAnswer(BaseModel):
    permission: str


def _shown(found: Iterable[_Said]) -> list[_Said]:
    return [each for each in found if not each.hidden and each.body.strip()]


def conversations(
    answer: CommentsAnswer, may_write: Callable[[str], bool]
) -> tuple[Conversation, ...]:
    found = answer.data.repository.pull_request
    single = _shown((*found.comments.nodes, *found.reviews.nodes))
    threads = [(each, _shown(each.comments.nodes)) for each in found.threads.nodes]
    asked = [*single, *(each for thread, said in threads if not thread.resolved for each in said)]
    people = {each.needs_right for each in asked} - {None}
    writers = frozenset(login for login in people if login is not None and may_write(login))
    return (
        *(
            Conversation(
                url=said[0].url,
                said=tuple(each.said(writers) for each in said),
                thread=thread.id,
                resolved=thread.resolved,
                place=thread.path if thread.line is None else f"{thread.path}:{thread.line}",
            )
            for thread, said in threads
            if said
        ),
        *(Conversation(url=each.url, said=(each.said(writers),)) for each in single),
    )
