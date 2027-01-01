import re
from collections.abc import Sequence

from nightdokk.core.pull_requests import RemoteError, RemoteProblem

type Rule = tuple[re.Pattern[str], RemoteProblem]


def signed_out() -> RemoteError:
    return RemoteError(RemoteProblem.SIGNED_OUT, "GitHub is signed out. Run gh auth login")


def remote_error(said: str, rules: Sequence[Rule], otherwise: RemoteProblem) -> RemoteError:
    found = next((problem for pattern, problem in rules if pattern.search(said)), otherwise)
    return signed_out() if found == RemoteProblem.SIGNED_OUT else RemoteError(found, said)
