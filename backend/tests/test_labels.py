import json
from pathlib import Path, PurePosixPath

import pytest

from repo_checks.github_labels import GitHubLabels, label_pull_request
from repo_checks.labels import (
    GROUP_STYLES,
    LANGUAGES,
    ChangedFile,
    compute_labels,
    label_group,
    size_of,
)
from repo_checks.project_config import is_label, parse_project_config

RULES = parse_project_config(
    {
        "name": "nightdokk",
        "key": "ND",
        "remote": "r",
        "folder": ".",
        "labels": {
            "areas": {
                "ui": ["frontend/**"],
                "backend": ["backend/**"],
                "data": ["backend/src/nightdokk/features/*/sqlite.py"],
                "docs": ["*.md", "docs/**"],
            },
            "features": [
                "frontend/src/features/{feature}/**",
                "backend/src/nightdokk/features/{feature}/**",
            ],
            "shared": ["week-bars"],
            "size_ignores": ["**/package-lock.json"],
        },
    }
).labels


def changed(path: str, lines: int = 1, *, previous: str | None = None) -> ChangedFile:
    return ChangedFile(
        path=PurePosixPath(path),
        previous_path=None if previous is None else PurePosixPath(previous),
        additions=lines,
        deletions=0,
    )


def test_computes_every_group() -> None:
    files = [
        changed("frontend/src/features/boards/Board.tsx"),
        changed("backend/src/nightdokk/features/ai_limits/sqlite.py"),
        changed("README.md"),
    ]
    assert compute_labels(RULES, files) == {
        "area/ui",
        "area/backend",
        "area/data",
        "area/docs",
        "feature/boards",
        "feature/ai-limits",
        "lang/typescript",
        "lang/python",
        "size/xs",
    }


def test_a_change_across_more_than_five_features_gets_one_label_for_them_all() -> None:
    files = [changed(f"frontend/src/features/part-{number}/View.tsx") for number in range(6)]
    assert compute_labels(RULES, files) == {
        "area/ui",
        "feature/cross-cutting",
        "lang/typescript",
        "size/xs",
    }
    five = compute_labels(RULES, files[:5])
    assert "feature/cross-cutting" not in five
    assert len([name for name in five if name.startswith("feature/")]) == 5


def test_rename_across_areas_counts_both_paths() -> None:
    files = [changed("docs/notes.py", previous="backend/src/notes.py")]
    assert compute_labels(RULES, files) == {"area/docs", "area/backend", "lang/python", "size/xs"}


def test_shared_folder_is_not_a_feature() -> None:
    files = [changed("frontend/src/features/week-bars/WeekBars.tsx")]
    assert compute_labels(RULES, files) == {"area/ui", "lang/typescript", "size/xs"}


def test_data_files_have_no_language() -> None:
    files = [changed("docs/a.md"), changed("frontend/package.json"), changed("x.yml")]
    assert not any(name.startswith("lang/") for name in compute_labels(RULES, files))


def test_size_ignores_files() -> None:
    files = [changed("frontend/package-lock.json", 5000), changed("frontend/a.ts", 12)]
    assert "size/s" in compute_labels(RULES, files)


def test_size_ignores_a_renamed_file_by_either_path() -> None:
    files = [changed("frontend/other.json", 5000, previous="frontend/package-lock.json")]
    assert "size/xs" in compute_labels(RULES, files)


def test_size_counts_added_and_deleted_lines() -> None:
    file = ChangedFile(path=PurePosixPath("a.py"), additions=60, deletions=50)
    assert "size/m" in compute_labels(RULES, [file])


@pytest.mark.parametrize(
    ("lines", "size"),
    [
        (0, "xs"),
        (9, "xs"),
        (10, "s"),
        (99, "s"),
        (100, "m"),
        (299, "m"),
        (300, "l"),
        (699, "l"),
        (700, "xl"),
        (100_000, "xl"),
    ],
)
def test_size_boundaries(lines: int, size: str) -> None:
    assert size_of(lines) == size
    assert f"size/{size}" in compute_labels(RULES, [changed("a.txt", lines)])


def test_every_computed_label_is_a_label() -> None:
    assert all(is_label(f"lang/{language}") for language in LANGUAGES.values())
    assert set(GROUP_STYLES) == {"area", "feature", "lang", "size"}


def test_label_group() -> None:
    assert label_group("area/ui") == "area"
    assert label_group("bug") is None
    assert label_group("priority/high") is None


def test_feature_folder_that_makes_no_label_fails() -> None:
    with pytest.raises(ValueError, match="lower case"):
        compute_labels(RULES, [changed("frontend/src/features/Boards/a.ts")])


class FakeGh:
    def __init__(self, files: list[dict[str, object]], repo: set[str], pr: set[str]) -> None:
        self.files = files
        self.repo = set(repo)
        self.pr = set(pr)
        self.calls: list[tuple[str, ...]] = []

    def __call__(self, arguments: tuple[str, ...]) -> str:
        self.calls.append(arguments)
        assert arguments[:2] == ("/bin/gh", "api")
        rest = arguments[2:]
        if rest[:2] == ("--paginate", "--slurp"):
            path = rest[2].removeprefix("repos/me/app/").removesuffix("?per_page=100")
            if path == "pulls/7/files":
                return json.dumps([self.files[:2], self.files[2:]])
            names = self.repo if path == "labels" else self.pr
            return json.dumps([[{"name": name, "color": "000000"} for name in sorted(names)]])
        method, path, *fields = rest[1:]
        values = [field.split("=", 1) for field in fields if field != "-f"]
        if method == "POST" and path == "repos/me/app/labels":
            self.repo.add(dict(values)["name"])
        elif method == "POST" and path == "repos/me/app/issues/7/labels":
            self.pr.update(value for key, value in values if key == "labels[]")
        elif method == "DELETE":
            self.pr.remove(path.rsplit("/", 1)[1].replace("%2F", "/"))
        else:
            raise AssertionError(arguments)
        return "{}"


def github_file(name: str, lines: int, previous: str | None = None) -> dict[str, object]:
    file: dict[str, object] = {"filename": name, "additions": lines, "deletions": 0}
    if previous is not None:
        file |= {"previous_filename": previous, "status": "renamed"}
    return file


def test_labels_a_pull_request_and_keeps_other_labels() -> None:
    fake = FakeGh(
        files=[
            github_file("frontend/src/features/boards/Board.tsx", 50),
            github_file("frontend/src/features/boards/Card.tsx", 30),
            github_file("docs/guide.md", 40, previous="README.md"),
        ],
        repo={"area/ui", "bug", "size/xs", "lang/python"},
        pr={"bug", "size/xs", "lang/python", "priority/high", "area/ui"},
    )
    changes = label_pull_request(GitHubLabels(Path("/bin/gh"), "me/app", fake), 7, RULES)

    assert fake.pr == {"bug", "priority/high", "area/ui", "area/docs", "feature/boards"} | {
        "lang/typescript",
        "size/m",
    }
    assert changes.created == ("area/docs", "feature/boards", "lang/typescript", "size/m")
    assert changes.added == changes.created
    assert changes.removed == ("lang/python", "size/xs")
    create = next(call for call in fake.calls if call[-1].startswith("description="))
    assert f"color={GROUP_STYLES['area'].colour}" in create
    assert ("/bin/gh", "api", "--method", "DELETE", "repos/me/app/issues/7/labels/size%2Fxs") in (
        fake.calls
    )


def test_relabelling_an_unchanged_pull_request_changes_nothing() -> None:
    files = [github_file("backend/a.py", 3)]
    fake = FakeGh(files, repo=set(), pr={"hand-set"})
    github = GitHubLabels(Path("/bin/gh"), "me/app", fake)
    label_pull_request(github, 7, RULES)
    again = label_pull_request(github, 7, RULES)
    assert (again.created, again.added, again.removed) == ((), (), ())
    assert fake.pr == {"hand-set", "area/backend", "lang/python", "size/xs"}
