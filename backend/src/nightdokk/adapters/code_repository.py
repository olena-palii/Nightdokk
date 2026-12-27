from pathlib import Path
from threading import Event

from nightdokk.adapters.git import Git
from nightdokk.core.ports import CommitTitle, MainComparison, RunningCode, VcsError

_LATEST_MAIN = "refs/nightdokk/latest-main"


class GitCodeRepository:
    def __init__(self, git_binary: Path, folder: Path) -> None:
        self._git = Git(git_binary)
        self._folder = folder

    def _run(self, *args: str) -> str:
        return self._git.run(args, self._folder)

    def running_code(self) -> RunningCode:
        top = Path(self._run("rev-parse", "--show-toplevel").removesuffix("\n"))
        if top.resolve() != self._folder.resolve():
            raise VcsError(f"{self._folder} is not the top folder of a Git checkout")
        commit = self._run("rev-parse", "--verify", "HEAD^{commit}").strip()
        changes = self._run("--no-optional-locks", "status", "--porcelain", "--untracked-files=no")
        return RunningCode(commit, changed=bool(changes.strip()))

    def has_remote(self) -> bool:
        return "origin" in self._run("remote").split()

    def fetch_main(self, stopped: Event) -> None:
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
            f"+refs/heads/main:{_LATEST_MAIN}",
        ]
        self._git.run_over_network(args, self._folder, stopped)

    def compare_with_main(self, commit: str, limit: int) -> MainComparison:
        latest = self._run("rev-parse", "--verify", f"{_LATEST_MAIN}^{{commit}}").strip()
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
