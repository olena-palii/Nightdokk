import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from repo_checks.comments import check, comment_lines


@pytest.mark.parametrize(
    "source",
    [
        "# note\n",
        "x = 1  # note\n",
        '"""Module."""\n',
        'def f() -> None:\n    """Docstring."""\n',
        'class A:\n    x = 1\n    """Attribute."""\n',
        'f"{1} as a comment"\n',
        "x = 1  # noqa: E501 because it is long\n",
        "# fmt: skip\n",
    ],
)
def test_comments_and_docstrings_are_found(source: str) -> None:
    assert len(comment_lines(source.encode())) == 1


@pytest.mark.parametrize(
    "source",
    [
        "#!/usr/bin/env python\n",
        "x = 1  # type: ignore[assignment]\n",
        "x = 1  # noqa\n",
        "x = 1  # noqa: E501, F401\n",
        "x = 1  # pyright: ignore[reportPrivateUsage]  # noqa: E501\n",
        'x = """# not a comment"""\n',
        '"a".upper()\n',
    ],
)
def test_directives_and_strings_in_code_pass(source: str) -> None:
    assert comment_lines(source.encode()) == []


def test_a_planted_comment_fails_the_command_before_it_is_staged(tmp_path: Path) -> None:
    git = shutil.which("git")
    assert git is not None
    subprocess.run([git, "init", "-q"], cwd=tmp_path, check=True)
    (tmp_path / "planted.py").write_text("x = 1\n# planted\n")

    assert check(tmp_path) == ["planted.py:2"]
    result = subprocess.run(
        [sys.executable, "-m", "repo_checks.comments", str(tmp_path)],
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 1
    assert "planted.py:2" in result.stderr
