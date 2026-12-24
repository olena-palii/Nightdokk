import shutil
import subprocess
from pathlib import Path, PurePosixPath

import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError

from nightdokk.adapters.vcs import GitVcsAdapter
from repo_checks.project_config import (
    ProjectConfig,
    check_configs,
    check_project_files,
    feature_folder,
    feature_name,
    is_label,
    label,
    load_project_config_yaml,
    matches,
    parse_project_config,
)
from repo_checks.project_configs import check_repository

GIT = shutil.which("git")

NIGHTDOKK_YAML = """\
name: nightdokk
key: ND
remote: https://example.com/nightdokk.git
folder: .
labels:
  areas:
    ui: [frontend/**]
    docs: ["*.md"]
  features: ["frontend/src/features/{feature}/**"]
  shared: [week-bars]
  size_ignores: ["**/package-lock.json"]
"""

NIGHTDOKK_FILES = (
    "README.md",
    "frontend/package-lock.json",
    "frontend/src/features/boards/Boards.tsx",
    "frontend/src/features/week-bars/WeekBars.tsx",
)


def config(**changes: object) -> ProjectConfig:
    raw: dict[str, object] = {"name": "api", "key": "API", "remote": "git@example.com:api.git"}
    raw["folder"] = "projects/api"
    return parse_project_config({**raw, **changes})


def paths(*names: str) -> list[PurePosixPath]:
    return [PurePosixPath(name) for name in names]


def test_loads_every_group() -> None:
    loaded = load_project_config_yaml(NIGHTDOKK_YAML)
    assert loaded.is_nightdokk
    assert loaded.labels.areas["ui"] == ("frontend/**",)
    assert loaded.labels.shared == ("week-bars",)


def test_every_group_is_optional() -> None:
    assert config().labels.areas == {}
    assert config(labels={}).labels.features == ()


@pytest.mark.parametrize(
    "changes",
    [
        {"team": "core"},
        {"labels": {"langs": ["python"]}},
        {"labels": {"size": {"m": 100}}},
    ],
)
def test_rejects_unknown_key(changes: dict[str, object]) -> None:
    with pytest.raises(ValidationError, match="Extra inputs"):
        config(**changes)


def test_rejects_unknown_area() -> None:
    with pytest.raises(ValidationError, match="'ui', 'backend', 'data', 'infra' or 'docs'"):
        config(labels={"areas": {"frontend": ["src/**"]}})


@pytest.mark.parametrize("name", ["Week-Bars", "week_bars", "week bars", "-bars", ""])
def test_rejects_label_name_not_in_lower_case(name: str) -> None:
    with pytest.raises(ValidationError, match="label value"):
        config(labels={"features": ["src/{feature}/**"], "shared": [name]})
    with pytest.raises(ValidationError, match="label value"):
        config(name=name)


def test_label_is_group_slash_value() -> None:
    assert label("area", "ui") == "area/ui"
    assert is_label("size/m") and not is_label("size/M") and not is_label("feature/a/b")
    with pytest.raises(ValueError, match="group/value"):
        label("feature", "Boards")


@pytest.mark.parametrize(
    ("folder", "ok"),
    [(".", True), ("projects/api", True), ("api", False), ("projects/a/b", False), ("/x", False)],
)
def test_folder_is_root_or_in_projects(folder: str, ok: bool) -> None:
    if ok:
        assert config(folder=folder).folder == folder
    else:
        with pytest.raises(ValidationError, match="must be projects/<name>"):
            config(folder=folder)


@pytest.mark.parametrize(
    ("changes", "message"),
    [
        ({"features": ["src/features/**"]}, "one \\{feature\\}"),
        ({"features": ["{feature}/{feature}/**"]}, "one \\{feature\\}"),
        ({"areas": {"ui": ["src/{feature}/**"]}}, "only as a \\{feature\\}"),
        ({"areas": {"ui": ["/src/**"]}}, "relative path"),
        ({"areas": {"ui": ["../src/**"]}}, "relative path"),
        ({"areas": {"ui": ["src/a**"]}}, "whole path segment"),
        ({"areas": {"ui": []}}, "at least 1"),
        ({"shared": ["a"]}, "needs a features pattern"),
    ],
)
def test_rejects_bad_patterns(changes: dict[str, object], message: str) -> None:
    with pytest.raises(ValidationError, match=message):
        config(labels=changes)


@pytest.mark.parametrize(
    ("pattern", "path", "expected"),
    [
        ("frontend/**", "frontend/src/App.tsx", True),
        ("frontend/**", "frontend", False),
        ("*.md", "README.md", True),
        ("*.md", "docs/README.md", False),
        ("**/package-lock.json", "package-lock.json", True),
        ("**/package-lock.json", "a/b/package-lock.json", True),
        ("src/**/test_*.py", "src/test_a.py", True),
        ("src/**/test_*.py", "src/x/y/test_a.py", True),
        ("src/?.py", "src/ab.py", False),
    ],
)
def test_pattern_matching(pattern: str, path: str, expected: bool) -> None:
    assert matches(pattern, PurePosixPath(path)) is expected


def test_feature_folder_comes_from_the_placeholder() -> None:
    pattern = "frontend/src/features/{feature}/**"
    assert (
        feature_folder(pattern, PurePosixPath("frontend/src/features/boards/a/B.tsx")) == "boards"
    )
    assert feature_folder(pattern, PurePosixPath("frontend/src/features/Loose.tsx")) is None


@given(st.from_regex(r"[a-z0-9]{1,8}(-[a-z0-9]{1,8}){0,2}", fullmatch=True))
def test_every_label_value_makes_a_label(value: str) -> None:
    assert is_label(label("feature", value))


def test_rejects_duplicate_name_and_folder() -> None:
    root = config(name="nightdokk", key="ND", folder=".")
    problems = check_configs(
        {
            "nightdokk.yml": root,
            "a.yml": config(),
            "b.yml": config(key="BB", folder="projects/other"),
            "c.yml": config(name="other", key="CC"),
            "d.yml": config(name="web", folder="projects/web"),
        }
    )
    assert problems == [
        "b.yml: name 'api' is also used by a.yml",
        "d.yml: key 'API' is also used by a.yml",
        "c.yml: folder 'projects/api' is also used by a.yml",
    ]


@pytest.mark.parametrize("key", ["A", "ABCDEF", "ad", "A1", "ÄB", "A-B"])
def test_rejects_malformed_key(key: str) -> None:
    with pytest.raises(ValidationError, match="2 to 5 upper-case"):
        config(key=key)


def test_rejects_missing_key() -> None:
    with pytest.raises(ValidationError, match="key"):
        parse_project_config({"name": "api", "remote": "r", "folder": "projects/api"})


def test_needs_exactly_one_nightdokk_config() -> None:
    assert check_configs({"a.yml": config()}) == [
        "Exactly one config must have folder '.', for Nightdokk"
    ]


def test_files_pass_when_every_pattern_matches() -> None:
    loaded = load_project_config_yaml(NIGHTDOKK_YAML)
    roots = ("frontend/src/features",)
    assert check_project_files(loaded, paths(*NIGHTDOKK_FILES), roots) == []


def test_rejects_pattern_that_matches_no_file() -> None:
    loaded = config(
        labels={
            "areas": {"backend": ["server/**"]},
            "features": ["src/{feature}/**"],
            "size_ignores": ["uv.lock"],
        }
    )
    assert check_project_files(loaded, paths("README.md")) == [
        "api: areas.backend pattern 'server/**' matches no file",
        "api: features pattern 'src/{feature}/**' matches no file",
        "api: size_ignores pattern 'uv.lock' matches no file",
    ]


def test_python_feature_folders_use_underscores_for_dashes() -> None:
    assert feature_name("ai_limits") == feature_name("ai-limits") == "ai-limits"
    loaded = config(
        labels={"features": ["web/{feature}/**", "py/{feature}/**"], "shared": ["week-bars"]}
    )
    files = paths("web/ai-limits/a.ts", "py/ai_limits/a.py", "py/week_bars/a.py", "py/__init__.py")
    assert check_project_files(loaded, files, ("web", "py")) == []
    assert check_project_files(
        loaded, paths("web/a/b.ts", "py/Ai_Limits/a.py", "py/week_bars/a.py")
    ) == ["api: feature folder 'Ai_Limits' does not make a label in lower case"]


def test_rejects_feature_folder_that_makes_no_label() -> None:
    loaded = config(labels={"features": ["src/{feature}/**"]})
    assert check_project_files(loaded, paths("src/Boards/a.py", "src/ok/a.py")) == [
        "api: feature folder 'Boards' does not make a label in lower case"
    ]


def test_rejects_shared_that_is_not_a_feature_folder() -> None:
    loaded = config(labels={"features": ["src/{feature}/**"], "shared": ["gone"]})
    assert check_project_files(loaded, paths("src/ok/a.py")) == [
        "api: shared 'gone' is not a feature folder"
    ]


def test_rejects_feature_root_folder_that_is_not_covered() -> None:
    loaded = config(labels={"features": ["src/features/{feature}/*.py"]})
    files = paths("src/features/boards/a.py", "src/features/stats/deep/a.py")
    assert check_project_files(loaded, files, ("src/features",)) == [
        "api: src/features/stats is neither a feature nor listed in shared"
    ]


@pytest.fixture
def vcs() -> GitVcsAdapter:
    assert GIT is not None
    return GitVcsAdapter(Path(GIT))


def write(root: Path, name: str, text: str = "x\n") -> None:
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    assert GIT is not None
    subprocess.run([GIT, "init", "--quiet", str(tmp_path)], check=True)
    write(tmp_path, ".gitignore", "/projects/\n")
    write(tmp_path, "projects-configs/nightdokk.yml", NIGHTDOKK_YAML)
    for name in NIGHTDOKK_FILES:
        write(tmp_path, name)
    return tmp_path


def test_repository_passes(repo: Path, vcs: GitVcsAdapter) -> None:
    assert check_repository(repo, vcs) == []


def test_repository_rejects_wrong_label_name(repo: Path, vcs: GitVcsAdapter) -> None:
    write(repo, "projects-configs/nightdokk.yml", NIGHTDOKK_YAML.replace("week-bars", "WeekBars"))
    [problem, *_] = check_repository(repo, vcs)
    assert problem.startswith("projects-configs/nightdokk.yml: labels.shared.0:")


def test_repository_rejects_pattern_that_matches_no_folder(repo: Path, vcs: GitVcsAdapter) -> None:
    write(repo, "projects-configs/nightdokk.yml", NIGHTDOKK_YAML.replace("frontend/**", "web/**"))
    assert check_repository(repo, vcs) == ["nightdokk: areas.ui pattern 'web/**' matches no file"]


def test_repository_rejects_uncovered_feature_folder(repo: Path, vcs: GitVcsAdapter) -> None:
    write(
        repo,
        "projects-configs/nightdokk.yml",
        NIGHTDOKK_YAML.replace("{feature}/**", "{feature}/*.ts"),
    )
    assert check_repository(repo, vcs) == [
        "nightdokk: features pattern 'frontend/src/features/{feature}/*.ts' matches no file",
        "nightdokk: shared 'week-bars' is not a feature folder",
        "nightdokk: frontend/src/features/boards is neither a feature nor listed in shared",
        "nightdokk: frontend/src/features/week-bars is neither a feature nor listed in shared",
    ]


def test_repository_rejects_clone_without_config(repo: Path, vcs: GitVcsAdapter) -> None:
    (repo / "projects" / "api").mkdir(parents=True)
    assert check_repository(repo, vcs) == ["projects/api has no config in projects-configs/"]


def test_repository_checks_only_the_format_of_projects_not_cloned(
    repo: Path, vcs: GitVcsAdapter
) -> None:
    write(
        repo,
        "projects-configs/api.yml",
        "name: api\nkey: API\nremote: git@example.com:api.git\nfolder: projects/api\n"
        "labels:\n  areas:\n    backend: [server/**]\n",
    )
    assert check_repository(repo, vcs) == []


def test_repository_checks_clone_patterns(repo: Path, vcs: GitVcsAdapter) -> None:
    assert GIT is not None
    write(
        repo,
        "projects-configs/api.yml",
        "name: api\nkey: API\nremote: git@example.com:api.git\nfolder: projects/api\n"
        "labels:\n  areas:\n    backend: [server/**]\n",
    )
    clone = repo / "projects" / "api"
    subprocess.run([GIT, "init", "--quiet", str(clone)], check=True)
    write(clone, "README.md")
    assert check_repository(repo, vcs) == ["api: areas.backend pattern 'server/**' matches no file"]
    write(clone, "server/main.py")
    assert check_repository(repo, vcs) == []


def test_repository_rejects_other_files_and_bad_yaml(repo: Path, vcs: GitVcsAdapter) -> None:
    write(repo, "projects-configs/api.yaml", "name: api\n")
    write(repo, "projects-configs/web.yml", "name: [web\n")
    problems = check_repository(repo, vcs)
    assert problems[0] == "projects-configs/api.yaml: only .yml files belong in projects-configs/"
    assert problems[1].startswith("projects-configs/web.yml: Invalid project config YAML")
