import shutil
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).parents[1]
VULTURE_FOUND_DEAD_CODE = 3


def run_vulture(folder: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "vulture"], cwd=folder, capture_output=True, text=True, check=False
    )


def test_planted_dead_code_fails_the_check(tmp_path: Path) -> None:
    shutil.copy(BACKEND / "pyproject.toml", tmp_path)
    shutil.copytree(BACKEND / "src", tmp_path / "src")
    clean = run_vulture(tmp_path)
    assert clean.returncode == 0, clean.stdout

    (tmp_path / "src" / "planted.py").write_text("def planted_dead_code() -> None:\n    pass\n")

    result = run_vulture(tmp_path)
    assert result.returncode == VULTURE_FOUND_DEAD_CODE
    assert "unused function 'planted_dead_code'" in result.stdout
