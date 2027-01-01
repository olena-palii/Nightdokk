from pathlib import Path

from nightdokk.adapters.git import Git
from nightdokk.adapters.remote_errors import git_error
from nightdokk.core.ports import VcsError
from nightdokk.core.pull_requests import IsStopped, ProjectCopy


class GitProjectCopies:
    def __init__(self, git_binary: Path) -> None:
        self._git = Git(git_binary)

    def refresh(self, copy: ProjectCopy, is_stopped: IsStopped) -> None:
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
