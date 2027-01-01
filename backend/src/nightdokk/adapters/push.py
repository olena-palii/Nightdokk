from pathlib import Path

from nightdokk.adapters.git import Git
from nightdokk.adapters.remote_errors import git_error
from nightdokk.core.ports import VcsError
from nightdokk.core.pull_requests import BranchPush, IsStopped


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
            raise git_error(exc) from exc
        return True

    def _contains(self, push: BranchPush, tip: str) -> bool:
        try:
            args = ["merge-base", "--is-ancestor", tip, push.commit]
            self._git.run_on_github(args, push.folder, lambda: False)
        except VcsError:
            return False
        return True

    def new_subjects(self, folder: Path, commit: str) -> list[str]:
        shown = ["log", "--reverse", "--no-merges", "--no-show-signature", "--format=%s", commit]
        args = [*shown, "--not", "--exclude=*/nightdokk/*", "--remotes"]
        said = self._git.run_on_github(args, folder, lambda: False)
        return [line for line in said.splitlines() if line]

    def has_work(self, folder: Path, commit: str, base: str) -> bool:
        newest = f"refs/remotes/origin/{base}"
        args = ["rev-list", "--count", "--max-count=1", commit, "--not", newest]
        return self._git.run_on_github(args, folder, lambda: False).strip() != "0"
