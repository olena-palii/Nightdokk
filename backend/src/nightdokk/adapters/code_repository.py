from contextlib import suppress
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from uuid import uuid4

from nightdokk.adapters.git import Git
from nightdokk.core.ports import CommitTitle, MainComparison, RunningCode, VcsError

_OWN_CHECKOUT = ("--git-dir=.git", "--work-tree=.")
_CHANGES = ("--no-optional-locks", "status", "--porcelain", "--untracked-files=no")
_LATEST_MAIN = "refs/nightdokk/latest-main"


class GitCodeRepository:
    def __init__(self, git_binary: Path, folder: Path) -> None:
        self._git = Git(git_binary)
        self._folder = folder

    def _run(self, *args: str) -> str:
        return self._git.run([*_OWN_CHECKOUT, *args], self._folder)

    def running_code(self) -> RunningCode:
        commit = self._run("rev-parse", "--verify", "HEAD^{commit}").strip()
        changes = self._run(*_CHANGES) or self._changes_hidden_by_the_index(commit)
        return RunningCode(commit, changed=bool(changes.strip()))

    def _changes_hidden_by_the_index(self, commit: str) -> str:
        with TemporaryDirectory(prefix="nightdokk-index-") as directory:
            index = Path(directory) / "index"
            for args in (["read-tree", commit], _CHANGES):
                shown = self._git.run_with_index(index, [*_OWN_CHECKOUT, *args], self._folder)
        return shown

    def has_remote(self) -> bool:
        return "origin" in self._run("remote").split()

    def fetch_main(self, stopped: Event) -> str:
        fetched = f"refs/nightdokk/fetched/{uuid4().hex}"
        try:
            self._fetch_main_into(fetched, stopped)
            latest = self._run("rev-parse", "--verify", f"{fetched}^{{commit}}").strip()
            with suppress(VcsError):
                self._run("update-ref", _LATEST_MAIN, latest)
        finally:
            with suppress(VcsError):
                self._run("update-ref", "-d", fetched)
        return latest

    def _fetch_main_into(self, ref: str, stopped: Event) -> None:
        args = [
            *_OWN_CHECKOUT,
            "fetch",
            "--quiet",
            "--no-tags",
            "--no-prune",
            "--no-recurse-submodules",
            "--no-write-fetch-head",
            "--no-auto-maintenance",
            "--refmap=",
            "origin",
            f"+refs/heads/main:{ref}",
        ]
        self._git.run_over_network(args, self._folder, stopped)

    def compare_with_main(self, commit: str, latest: str, limit: int) -> MainComparison:
        if self._run("rev-parse", "--is-shallow-repository").strip() != "false":
            raise VcsError(f"{self._folder} has only a part of the history")
        counts = self._run("rev-list", "--left-right", "--count", f"{commit}...{latest}")
        ahead, behind = (int(count) for count in counts.split())
        listing = self._run(
            "rev-list",
            "--no-commit-header",
            "--format=%H %s",
            f"--max-count={limit}",
            latest,
            f"^{commit}",
        )
        pairs = (line.partition(" ") for line in listing.split("\n") if line)
        missing = tuple(CommitTitle(sha, title) for sha, _, title in pairs)
        return MainComparison(ahead, behind, missing)
