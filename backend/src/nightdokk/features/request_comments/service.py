import logging
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID

from pydantic import TypeAdapter, ValidationError

from nightdokk.app.repeated_looks import RepeatedLooks
from nightdokk.core.forbidden import ForbiddenPhrases
from nightdokk.core.ports import AddedText, ClockPort
from nightdokk.core.pull_requests import (
    IsStopped,
    RemoteError,
    RemoteProblem,
    Remotes,
    repository_of,
)
from nightdokk.core.request_comments import (
    ANSWERS_FILE,
    AnswerStep,
    Conversation,
    NewAnswer,
    answer_step,
    are_settled,
    can_be_answered,
    open_comments,
)
from nightdokk.core.secret_search import SecretSearchPort
from nightdokk.core.session_files import SessionFilesPort
from nightdokk.features.request_comments.models import SentComment, Watched
from nightdokk.features.request_comments.ports import RequestCommentsRepositoryPort

_logger = logging.getLogger(__name__)
_READ_AGAIN = timedelta(minutes=1)
_ANSWERS_BYTES = 256_000
_ANSWERS = TypeAdapter(dict[str, str])


@dataclass(frozen=True)
class AgentAnswers:
    files: SessionFilesPort
    secrets: SecretSearchPort | None
    environment: Mapping[str, str]

    def can_be_shown(self) -> bool:
        return self.secrets is None or self.secrets.is_ready()

    def read(self, sent: SentComment) -> str | None:
        try:
            with self.files.open_artifact(sent.session_id, ANSWERS_FILE) as file:
                content = file.read(_ANSWERS_BYTES + 1)
            answers = _ANSWERS.validate_json(content[:_ANSWERS_BYTES].decode(errors="replace"))
        except (OSError, ValidationError):
            return None
        text = answers.get(str(sent.key), "")
        if not text.strip():
            return None
        refused = ForbiddenPhrases.load(self.environment).mentions(text)
        leaks = self.secrets is not None and self.secrets.find([AddedText("an answer", text)])
        return None if refused or leaks else text


class RequestComments(RepeatedLooks[Watched]):
    at_what = "the comments of the pull requests"

    def __init__(
        self,
        repository: RequestCommentsRepositoryPort,
        answers: AgentAnswers,
        remotes: Remotes,
        clock: ClockPort,
    ) -> None:
        super().__init__(clock)
        self._repository, self._answers, self._remotes = repository, answers, remotes

    def _listed(self) -> list[Watched]:
        return self._repository.watched()

    def _key(self, each: Watched) -> UUID:
        return each.run_id

    def _look(self, each: Watched, is_stopped: IsStopped) -> None:
        self._not_before[each.run_id] = self._clock.now() + _READ_AGAIN
        try:
            remote = repository_of(each.url)
            read = self._remotes.github.comments(remote, each.number, is_stopped)
            handled = self._repository.sent_ids(each.run_id)
            found = open_comments(read, handled)
            settled = are_settled(found, self._clock.now())
            self._repository.save_open(each.run_id, found, settled=settled)
            if self._answers.can_be_shown():
                for sent in self._repository.to_answer(each.run_id):
                    self._try_to_answer(each, sent, read, is_stopped)
        except RemoteError as exc:
            _logger.warning("The comments of run %s wait for GitHub: %s", each.run_id, exc)
        except Exception:
            _logger.exception("The comments of run %s were not read", each.run_id)

    def _try_to_answer(
        self,
        watched: Watched,
        sent: SentComment,
        read: tuple[Conversation, ...],
        is_stopped: IsStopped,
    ) -> None:
        try:
            self._answer(watched, sent, read, is_stopped)
        except RemoteError as exc:
            if exc.problem in (RemoteProblem.UNREACHABLE, RemoteProblem.SIGNED_OUT):
                raise
            _logger.warning("GitHub refused the answer to comment %s: %s", sent.comment, exc)

    def _answer(
        self,
        watched: Watched,
        sent: SentComment,
        read: tuple[Conversation, ...],
        is_stopped: IsStopped,
    ) -> None:
        remote, github = repository_of(watched.url), self._remotes.github
        text = self._answers.read(sent)
        is_there = can_be_answered(read, sent.comment, sent.thread)
        step = answer_step(read, sent.comment, has_text=text is not None)
        step = step if is_there else AnswerStep.DONE
        if step == AnswerStep.WRITE:
            new = NewAnswer(sent.comment, sent.thread, sent.url, text)
            github.answer(remote, watched.number, new, is_stopped)
        elif step != AnswerStep.DONE and sent.thread is not None:
            resolved = step == AnswerStep.RESOLVE
            github.set_resolved(sent.thread, resolved, is_stopped)
        else:
            self._repository.save_answered(sent.key)
            return
        self._not_before[watched.run_id] = self._clock.now()
