from collections.abc import Sequence
from typing import Protocol
from uuid import UUID

from nightdokk.core.request_comments import OpenComment
from nightdokk.features.request_comments.models import SentComment, Watched


class RequestCommentsRepositoryPort(Protocol):
    def watched(self) -> list[Watched]: ...

    def sent_ids(self, run_id: UUID) -> frozenset[str]: ...

    def save_open(self, run_id: UUID, found: Sequence[OpenComment], *, settled: bool) -> None: ...

    def to_answer(self, run_id: UUID) -> list[SentComment]: ...

    def save_answered(self, key: int) -> None: ...
