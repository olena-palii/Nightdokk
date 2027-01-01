from dataclasses import dataclass
from pathlib import Path
from typing import Protocol
from uuid import UUID

from nightdokk.core.models import CommitSha
from nightdokk.core.pull_request_checks import PullRequestState


@dataclass(frozen=True)
class PullRequestFacts:
    state: PullRequestState | None
    wanted: CommitSha | None
    has_work: bool
    has_conflict: bool = False
    may_fix_conflict: bool = False
    has_comments: bool = False
    is_merging: bool = False


class RunPullRequestsPort(Protocol):
    def facts(self, run_id: UUID, head: CommitSha | None) -> PullRequestFacts | None: ...

    def add(self, run_id: UUID, commit: CommitSha) -> None: ...

    def remarks(self, run_id: UUID, artifacts: Path) -> list[str]: ...

    def sent_back(self, run_id: UUID) -> None: ...

    def stop_merge(self, run_id: UUID) -> None: ...


class NoPullRequests:
    def facts(self, run_id: UUID, head: CommitSha | None) -> PullRequestFacts | None:
        return None

    def add(self, run_id: UUID, commit: CommitSha) -> None:
        raise ValueError(f"Run {run_id} has no pull request, so {commit} cannot be published")

    def remarks(self, run_id: UUID, artifacts: Path) -> list[str]:
        return []

    def sent_back(self, run_id: UUID) -> None:
        return None

    def stop_merge(self, run_id: UUID) -> None:
        pass


def conflict_remark(base: str, bundle: str | None) -> str:
    if bundle is None:
        return (
            f"GitHub reports a merge conflict, but your last commit already contains the newest "
            f"{base} that Nightdokk knows. Look for conflict markers that were left in the files. "
            "If there are none, change nothing and say so."
        )
    newest = f"refs/remotes/origin/{base}"
    return (
        f"The branch {base} of the project changed in the same places as your work, so your work "
        f"does not fit anymore. The newest {base} is in the file {bundle}. Take it in:\n\n"
        f"git fetch {bundle} +{newest}:{newest}\ngit merge origin/{base}\n\n"
        "Resolve every conflict so that both changes keep working, run the tests around them, and "
        "commit the merge. Do not rebase, amend or reset the commits that are already there, "
        "because they were handed over. If both sides changed the same behavior and the task does "
        "not say which one to keep, ask."
    )
