from nightdokk.core.models import DiskFullError
from nightdokk.core.ports import BranchMovedError, NodeTimeoutError, NodeUnavailableError, VcsError
from nightdokk.core.pull_requests import RemoteError
from nightdokk.executor.messages import ErrorKind, Failure


class NoSuchArtifactError(Exception):
    pass


class NoSuchContainerError(Exception):
    pass


class NotReadyError(Exception):
    pass


_START_CHARACTERS = 4 * 1024
_END_CHARACTERS = 12 * 1024
_KINDS: tuple[tuple[type[Exception], ErrorKind], ...] = (
    (NodeTimeoutError, "node_timeout"),
    (NodeUnavailableError, "node_unavailable"),
    (NoSuchArtifactError, "no_such_artifact"),
    (NoSuchContainerError, "no_such_container"),
    (BranchMovedError, "branch_moved"),
    (VcsError, "vcs"),
    (RemoteError, "remote"),
    (DiskFullError, "disk_full"),
    (NotReadyError, "not_ready"),
)


def _kind(exc: Exception) -> ErrorKind:
    for error, kind in _KINDS:
        if isinstance(exc, error):
            return kind
    return "failed"


def sendable(text: str) -> str:
    return text.encode("utf-8", "replace").decode("utf-8")


def _shortened(text: str) -> str:
    if len(text) <= _START_CHARACTERS + _END_CHARACTERS:
        return text
    return f"{text[:_START_CHARACTERS]} [...] {text[-_END_CHARACTERS:]}"


def refusal(kind: ErrorKind, message: str) -> Failure:
    return Failure(kind=kind, message=_shortened(sendable(message)), problem=None)


def failure(exc: Exception) -> Failure:
    found = refusal(_kind(exc), str(exc) or type(exc).__name__)
    if not isinstance(exc, RemoteError):
        return found
    return Failure.model_validate({**dict(found), "problem": exc.problem.value})
