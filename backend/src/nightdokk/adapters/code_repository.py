from collections.abc import Callable, Mapping
from contextlib import suppress
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from nightdokk.adapters.git import OwnCheckoutGit
from nightdokk.core.ports import CommitTitle, MainComparison, RunningCode, VcsError

_NO_MONITOR = ("-c", "core.fsmonitor=false")
_CHANGES = (
    *_NO_MONITOR,
    "--no-optional-locks",
    "status",
    "--porcelain",
    "--untracked-files=no",
    "--ignore-submodules=untracked",
)
_KEPT_MAIN = "refs/nightdokk/kept-main"


class GitCodeRepository:
    def __init__(self, git_binary: Path, folder: Path) -> None:
        self._git = OwnCheckoutGit(git_binary, folder)
        self._folder = folder

    def _run(self, *args: str) -> str:
        return self._git.run(args)

    def commit(self) -> str:
        return self._run("rev-parse", "--verify", "HEAD^{commit}").strip()

    def running_code(self) -> RunningCode:
        commit = self.commit()
        changes = self._run(*_CHANGES) or self._changes_hidden_by_the_index(commit)
        return RunningCode(commit, changed=bool(changes.strip()))

    def _changes_hidden_by_the_index(self, commit: str) -> str:
        with TemporaryDirectory(prefix="nightdokk-index-") as directory:
            index = Path(directory) / "index"
            for args in (["read-tree", commit], _CHANGES):
                shown = self._git.run(args, index)
        return shown

    def has_remote(self) -> bool:
        return "origin" in self._run("remote").split()

    def fetch_main(self, is_stopped: Callable[[], bool]) -> str:
        fetched = f"refs/nightdokk/fetched/{uuid4().hex}"
        try:
            self._fetch_main_into(fetched, is_stopped)
            latest = self._run("rev-parse", "--verify", f"{fetched}^{{commit}}").strip()
            with suppress(VcsError):
                self._run("update-ref", _KEPT_MAIN, latest)
        finally:
            with suppress(VcsError):
                self._run("update-ref", "-d", fetched)
        return latest

    def _fetch_main_into(self, ref: str, is_stopped: Callable[[], bool]) -> None:
        args = [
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
        self._git.run_over_network(args, is_stopped)

    def compare_with_main(self, commit: str, latest: str, limit: int) -> MainComparison:
        if self._run("rev-parse", "--is-shallow-repository").strip() != "false":
            raise VcsError(f"{self._folder} has only a part of the history")
        counts = self._run("rev-list", "--left-right", "--count", f"{commit}...{latest}")
        ahead, behind = (int(count) for count in counts.split())
        listing = self._run(
            "rev-list",
            "--no-commit-header",
            "--encoding=UTF-8",
            "--format=%H %s",
            f"--max-count={limit}",
            latest,
            f"^{commit}",
        )
        pairs = (line.partition(" ") for line in listing.split("\n") if line)
        missing = tuple(CommitTitle(sha, title) for sha, _, title in pairs)
        names = ("diff-tree", "-r", "-z", "--name-only", "--no-renames")
        changed = self._run(*_NO_MONITOR, *names, commit, latest)
        changed_files = tuple(name for name in changed.split("\0") if name)
        return MainComparison(ahead, behind, missing, changed_files)

    def has_files(self, commit: str, files: Mapping[str, str | None]) -> bool:
        listed = self._run("ls-tree", "-z", commit, "--", *files).split("\0")
        entries = (entry.partition("\t") for entry in listed if entry)
        found = {path: facts.split()[2] for facts, _, path in entries}
        return all(found.get(path) == git_id for path, git_id in files.items())
