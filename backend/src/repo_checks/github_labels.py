import shutil
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path, PurePosixPath
from urllib.parse import quote

from pydantic import BaseModel, ConfigDict, TypeAdapter

from repo_checks.labels import GROUP_STYLES, ChangedFile, compute_labels, label_group
from repo_checks.project_config import LabelRules, load_project_config_yaml

type GhRunner = Callable[[tuple[str, ...]], str]

USAGE = (
    "usage: python -m repo_checks.github_labels "
    "<owner/repo> <pr-number> <project-config.yml> [--dry-run]"
)


class _File(BaseModel):
    model_config = ConfigDict(extra="ignore")

    filename: str
    previous_filename: str | None = None
    additions: int
    deletions: int


class _Label(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str


_FILE_PAGES = TypeAdapter(list[list[_File]])
_LABEL_PAGES = TypeAdapter(list[list[_Label]])


class LabelChanges(BaseModel):
    model_config = ConfigDict(frozen=True)

    created: tuple[str, ...]
    added: tuple[str, ...]
    removed: tuple[str, ...]


class GitHubLabels:
    def __init__(self, binary: Path, repo: str, runner: GhRunner) -> None:
        self._gh = str(binary)
        self._repo = repo
        self._run = runner

    def _api(self, *arguments: str) -> str:
        return self._run((self._gh, "api", *arguments))

    def _pages(self, path: str) -> str:
        return self._api("--paginate", "--slurp", f"repos/{self._repo}/{path}?per_page=100")

    def changed_files(self, number: int) -> list[ChangedFile]:
        pages = _FILE_PAGES.validate_json(self._pages(f"pulls/{number}/files"))
        return [
            ChangedFile(
                path=PurePosixPath(file.filename),
                previous_path=None
                if file.previous_filename is None
                else PurePosixPath(file.previous_filename),
                additions=file.additions,
                deletions=file.deletions,
            )
            for page in pages
            for file in page
        ]

    def repository_labels(self) -> set[str]:
        return {
            item.name for page in _LABEL_PAGES.validate_json(self._pages("labels")) for item in page
        }

    def pull_request_labels(self, number: int) -> set[str]:
        pages = _LABEL_PAGES.validate_json(self._pages(f"issues/{number}/labels"))
        return {item.name for page in pages for item in page}

    def create_label(self, name: str) -> None:
        group = label_group(name)
        if group is None:
            raise ValueError(f"Label {name!r} is not in a computed group")
        style = GROUP_STYLES[group]
        self._api(
            "--method",
            "POST",
            f"repos/{self._repo}/labels",
            "-f",
            f"name={name}",
            "-f",
            f"color={style.colour}",
            "-f",
            f"description={style.description}",
        )

    def add_labels(self, number: int, names: list[str]) -> None:
        fields = [part for name in names for part in ("-f", f"labels[]={name}")]
        self._api("--method", "POST", f"repos/{self._repo}/issues/{number}/labels", *fields)

    def remove_label(self, number: int, name: str) -> None:
        path = f"repos/{self._repo}/issues/{number}/labels/{quote(name, safe='')}"
        self._api("--method", "DELETE", path)


def label_pull_request(github: GitHubLabels, number: int, rules: LabelRules) -> LabelChanges:
    wanted = compute_labels(rules, github.changed_files(number))
    current = github.pull_request_labels(number)
    missing = sorted(wanted - github.repository_labels())
    for name in missing:
        github.create_label(name)
    added = sorted(wanted - current)
    if added:
        github.add_labels(number, added)
    removed = sorted(name for name in current - wanted if label_group(name) is not None)
    for name in removed:
        github.remove_label(number, name)
    return LabelChanges(created=tuple(missing), added=tuple(added), removed=tuple(removed))


def _run(arguments: tuple[str, ...]) -> str:
    result = subprocess.run(arguments, check=False, capture_output=True, text=True)
    if result.returncode != 0:
        detail = result.stderr.strip() or f"exit status {result.returncode}"
        raise RuntimeError(f"gh failed ({' '.join(arguments[:4])}): {detail}")
    return result.stdout


def main() -> int:
    arguments = sys.argv[1:]
    dry_run = arguments[-1:] == ["--dry-run"]
    if dry_run:
        arguments.pop()
    if len(arguments) != 3:
        print(USAGE, file=sys.stderr)
        return 2
    repo, number, config_path = arguments[0], int(arguments[1]), Path(arguments[2])
    gh = shutil.which("gh")
    if gh is None:
        print("gh binary not found on PATH", file=sys.stderr)
        return 1
    config = load_project_config_yaml(config_path.read_text(encoding="utf-8"))
    github = GitHubLabels(Path(gh), repo, _run)
    if dry_run:
        print(" ".join(sorted(compute_labels(config.labels, github.changed_files(number)))))
        return 0
    changes = label_pull_request(github, number, config.labels)
    print(f"{repo}#{number}: {changes.model_dump_json()}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
