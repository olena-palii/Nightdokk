from collections import defaultdict
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock

from nightdokk.adapters.git import Git
from nightdokk.adapters.remote_errors import git_error
from nightdokk.core.ports import VcsError
from nightdokk.core.pull_requests import BaseCopy, IsStopped, ProjectCopy


class GitProjectCopies:
    def __init__(self, git_binary: Path) -> None:
        self._git = Git(git_binary)
        self._one_at_a_time: defaultdict[Path, Lock] = defaultdict(Lock)

    def refresh(self, copy: ProjectCopy, is_stopped: IsStopped) -> None:
        lock = self._one_at_a_time[copy.folder]
        while not lock.acquire(timeout=1):
            if is_stopped():
                raise git_error(VcsError("Nightdokk is stopping"))
        try:
            self._refresh(copy, is_stopped)
        finally:
            lock.release()

    def _refresh(self, copy: ProjectCopy, is_stopped: IsStopped) -> None:
        copy.folder.mkdir(parents=True, exist_ok=True)
        base = copy.base
        for left in (
            "index",
            "HEAD",
            "config",
            f"refs/heads/{base}",
            f"refs/remotes/origin/{base}",
        ):
            (copy.folder / ".git" / f"{left}.lock").unlink(missing_ok=True)
        newest = f"refs/remotes/origin/{base}"
        fetched = [f"+refs/heads/{base}:{ref}" for ref in (f"refs/heads/{base}", newest)]
        steps = (
            ["init", "--quiet"],
            ["config", "remote.origin.url", copy.url],
            ["fetch", "--quiet", "--no-tags", "--update-head-ok", copy.url, *fetched],
            ["checkout", "--quiet", "--force", "--detach", newest],
        )
        try:
            for step in steps:
                self._git.run_on_github(step, copy.folder, is_stopped)
        except VcsError as exc:
            raise git_error(exc) from exc

    def newest_base(self, copy: BaseCopy, target: Path) -> bool:
        wanted = [f"refs/remotes/origin/{copy.base}", f"^{copy.known}"]
        if not self._git.run(["rev-list", "-n", "1", *wanted], copy.folder).strip():
            return False
        with TemporaryDirectory(prefix=".base-", dir=target.parent.parent) as directory:
            made = Path(directory) / target.name
            self._git.run(["bundle", "create", "--quiet", str(made), *wanted], copy.folder)
            made.replace(target)
        return True
