from pathlib import Path

from nightdokk.adapters.github import GitHubCli
from nightdokk.adapters.host import LocalHost
from nightdokk.adapters.project_copies import GitProjectCopies
from nightdokk.adapters.push import GitPush
from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.core.pull_requests import Remotes


def on_github(git: Path, projects: Path) -> Remotes:
    return Remotes(
        GitHubCli(LocalHost().run_until),
        GitPush(git),
        GitProjectCopies(git),
        GitVcsAdapter(git).remote_url,
        projects,
    )
