import shutil
import sys
from pathlib import Path

from pydantic import ValidationError

from nightdokk.adapters.vcs import GitVcsAdapter
from nightdokk.core.ports import VcsError
from repo_checks.project_config import (
    PROJECTS_FOLDER,
    ProjectConfig,
    check_configs,
    check_project_files,
    check_project_folders,
    load_project_config_yaml,
)

CONFIGS_FOLDER = "projects-configs"
CONFIG_SUFFIX = ".yml"
NIGHTDOKK_FEATURE_ROOTS = (
    "frontend/src/features",
    "backend/src/nightdokk/features",
    "server/src/features",
)


def _describe(error: ValidationError) -> str:
    return "; ".join(
        f"{'.'.join(str(part) for part in item['loc']) or '(top)'}: {item['msg']}"
        for item in error.errors()
    )


def _load_configs(folder: Path) -> tuple[dict[str, ProjectConfig], list[str]]:
    problems: list[str] = []
    configs: dict[str, ProjectConfig] = {}
    for path in sorted(folder.iterdir()):
        file = f"{CONFIGS_FOLDER}/{path.name}"
        if path.suffix != CONFIG_SUFFIX or not path.is_file():
            problems.append(f"{file}: only {CONFIG_SUFFIX} files belong in {CONFIGS_FOLDER}/")
            continue
        try:
            configs[file] = load_project_config_yaml(path.read_text(encoding="utf-8"))
        except ValidationError as exc:
            problems.append(f"{file}: {_describe(exc)}")
        except ValueError as exc:
            problems.append(f"{file}: {exc}")
    return configs, problems


def _check_files(root: Path, config: ProjectConfig, vcs: GitVcsAdapter) -> list[str]:
    project = root / config.folder
    if not project.is_dir():
        return []
    try:
        files = vcs.list_files(project)
    except VcsError as exc:
        return [f"{config.name}: {exc}"]
    roots = NIGHTDOKK_FEATURE_ROOTS if config.is_nightdokk else ()
    return check_project_files(config, files, roots)


def check_repository(root: Path, vcs: GitVcsAdapter) -> list[str]:
    folder = root / CONFIGS_FOLDER
    if not folder.is_dir():
        return [f"{CONFIGS_FOLDER}/ is missing"]

    configs, problems = _load_configs(folder)
    problems.extend(check_configs(configs))
    projects = root / PROJECTS_FOLDER
    if projects.is_dir():
        clones = [path.name for path in projects.iterdir() if path.is_dir()]
        problems.extend(check_project_folders(configs.values(), clones))

    for config in configs.values():
        problems.extend(_check_files(root, config, vcs))
    return problems


def main() -> int:
    git = shutil.which("git")
    if git is None:
        print("git binary not found on PATH", file=sys.stderr)
        return 1
    root = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path.cwd()
    problems = check_repository(root, GitVcsAdapter(Path(git)))
    for problem in problems:
        print(problem, file=sys.stderr)
    if problems:
        return 1
    print(f"{CONFIGS_FOLDER}/: all configs are valid")
    return 0


if __name__ == "__main__":
    sys.exit(main())
