from collections.abc import Iterable
from pathlib import Path
from uuid import UUID


def check_log(artifacts: Path, run_id: UUID, commit: str) -> Path:
    return artifacts / "checks" / str(run_id) / f"{commit}.log"


def read_check_log(artifacts: Path, run_id: UUID, commit: str) -> str | None:
    try:
        return check_log(artifacts, run_id, commit).read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None


def write_check_log(path: Path, lines: Iterable[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
