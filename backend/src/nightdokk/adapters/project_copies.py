from pathlib import Path
from tempfile import TemporaryDirectory

from nightdokk.adapters.git import Git
from nightdokk.adapters.remote_errors import git_error
from nightdokk.core.ports import VcsError
from nightdokk.core.pull_requests import BaseCopy, IsStopped, ProjectCopy


class GitProjectCopies:
    def __init__(self, git_binary: Path) -> None:
        self._git = Git(git_binary)

    def refresh(self, copy: ProjectCopy, is_stopped: IsStopped) -> None:
        copy.folder.mkdir(parents=True, exist_ok=True)
        base = copy.base
        newest = f"refs/remotes/origin/{base}"
        fetched = [f"+refs/heads/{base}:{ref}" for ref in (f"refs/heads/{base}", newest)]
        try:
            self._on_github(copy, ["init", "--quiet"])
            self._on_github(copy, ["config", "remote.origin.url", copy.url])
            args = ["fetch", "--quiet", "--no-tags", "--update-head-ok", copy.url, *fetched]
            self._git.run_on_github(args, copy.folder, is_stopped)
            self._on_github(copy, ["checkout", "--quiet", "--force", "--detach", newest])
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

    def _on_github(self, copy: ProjectCopy, args: list[str]) -> None:
        self._git.run_on_github(args, copy.folder, lambda: False)
