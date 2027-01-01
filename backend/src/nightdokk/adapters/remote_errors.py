import re
from collections.abc import Sequence

from nightdokk.core.ports import VcsError
from nightdokk.core.pull_requests import RemoteError, RemoteProblem

type Rule = tuple[re.Pattern[str], RemoteProblem]

_GIT_RULES = (
    (
        re.compile(r"Authentication failed|could not read (Username|Password)|gh auth login"),
        RemoteProblem.SIGNED_OUT,
    ),
    (
        re.compile(r"Permission to .* denied|error: 403|without `?workflow`? scope"),
        RemoteProblem.NO_RIGHT,
    ),
    (re.compile(r"remote rejected|GH\d{3}:|pre-receive hook declined"), RemoteProblem.REFUSED),
)


def signed_out() -> RemoteError:
    return RemoteError(RemoteProblem.SIGNED_OUT, "GitHub is signed out. Run gh auth login")


def remote_error(said: str, rules: Sequence[Rule], otherwise: RemoteProblem) -> RemoteError:
    found = next((problem for pattern, problem in rules if pattern.search(said)), otherwise)
    return signed_out() if found == RemoteProblem.SIGNED_OUT else RemoteError(found, said)


def git_error(exc: VcsError) -> RemoteError:
    return remote_error(str(exc), _GIT_RULES, RemoteProblem.UNREACHABLE)
