import re
from pathlib import Path

from nightdokk.adapters.git import Git
from nightdokk.adapters.remote_errors import remote_error
from nightdokk.core.ports import VcsError
from nightdokk.core.pull_requests import BranchPush, IsStopped, RemoteProblem

_RULES = (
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


class GitPush:
    def __init__(self, git_binary: Path) -> None:
        self._git = Git(git_binary)

    def push(self, push: BranchPush, is_stopped: IsStopped) -> bool:
        ref = f"refs/heads/{push.branch}"
        try:
            listed = self._git.run_on_github(["ls-remote", push.url, ref], push.folder, is_stopped)
            tip = listed.partition("\t")[0]
            if tip == push.commit:
                return True
            if tip and not self._contains(push, tip):
                return False
            args = ["push", "--no-verify", push.url, f"{push.commit}:{ref}"]
            self._git.run_on_github(args, push.folder, is_stopped)
        except VcsError as exc:
            raise remote_error(str(exc), _RULES, RemoteProblem.UNREACHABLE) from exc
        return True

    def _contains(self, push: BranchPush, tip: str) -> bool:
        try:
            self._git.run(["merge-base", "--is-ancestor", tip, push.commit], push.folder)
        except VcsError:
            return False
        return True

    def new_subjects(self, folder: Path, commit: str) -> list[str]:
        args = ["log", "--reverse", "--no-merges", "--format=%s", commit, "--not", "--remotes"]
        return [line for line in self._git.run(args, folder).splitlines() if line]
