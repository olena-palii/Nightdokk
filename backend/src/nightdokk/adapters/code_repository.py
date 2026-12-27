from contextlib import suppress
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from uuid import uuid4

from nightdokk.adapters.git import OwnCheckoutGit
from nightdokk.core.ports import CommitTitle, MainComparison, RunningCode, VcsError

_CHANGES = (
    "-c",
    "core.fsmonitor=false",
    "--no-optional-locks",
    "status",
    "--porcelain",
    "--untracked-files=no",
    "--ignore-submodules=untracked",
)
_KEPT_MAIN = "refs/nightdokk/kept-main"
_REMOTE = "origin-of-the-project"


class GitCodeRepository:
    def __init__(self, git_binary: Path, folder: Path, project: Path | None = None) -> None:
        self._git = OwnCheckoutGit(git_binary, folder)
        self._folder = folder
        self._project = project or folder
        self._project_git = OwnCheckoutGit(git_binary, self._project)

    def _run(self, *args: str) -> str:
        return self._git.run(args)

    def running_code(self) -> RunningCode:
        commit = self._run("rev-parse", "--verify", "HEAD^{commit}").strip()
        changes = self._run(*_CHANGES) or self._changes_hidden_by_the_index(commit)
        return RunningCode(commit, changed=bool(changes.strip()))

    def _changes_hidden_by_the_index(self, commit: str) -> str:
        with TemporaryDirectory(prefix="nightdokk-index-") as directory:
            index = Path(directory) / "index"
            for args in (["read-tree", commit], _CHANGES):
                shown = self._git.run(args, index)
        return shown

    def has_remote(self) -> bool:
        return "origin" in self._project_git.run(["remote"]).split()

    def _remote(self) -> str:
        url = self._project_git.run(["remote", "get-url", "origin"]).strip()
        before_colon, colon, _ = url.partition(":")
        is_path = not colon or "/" in before_colon
        return str((self._project / url).resolve()) if is_path else url

    def fetch_main(self, stopped: Event) -> str:
        fetched = f"refs/nightdokk/fetched/{uuid4().hex}"
        try:
            self._fetch_main_into(fetched, stopped)
            latest = self._run("rev-parse", "--verify", f"{fetched}^{{commit}}").strip()
            with suppress(VcsError):
                self._run("update-ref", _KEPT_MAIN, latest)
        finally:
            with suppress(VcsError):
                self._run("update-ref", "-d", fetched)
        return latest

    def _fetch_main_into(self, ref: str, stopped: Event) -> None:
        remote = self._remote()
        args = [
            "fetch",
            "--quiet",
            "--no-tags",
            "--no-prune",
            "--no-recurse-submodules",
            "--no-write-fetch-head",
            "--no-auto-maintenance",
            "--refmap=",
            _REMOTE,
            f"+refs/heads/main:{ref}",
        ]
        try:
            self._git.run_over_network(args, stopped, {f"remote.{_REMOTE}.url": remote})
        except VcsError as exc:
            raise VcsError(str(exc).replace(remote, "origin")) from None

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
        return MainComparison(ahead, behind, missing)
