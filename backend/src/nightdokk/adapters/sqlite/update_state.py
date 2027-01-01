import logging
import sqlite3
from collections.abc import Mapping
from contextlib import closing
from pathlib import Path
from threading import Lock

from pydantic import BaseModel

from nightdokk.core.ports import PageVersion, PageVersionReader

_logger = logging.getLogger(__name__)
_BUSY_SECONDS = 1


class _Page(BaseModel):
    commit: str
    folder: Path


class _State(BaseModel):
    running: Path | None = None
    page: _Page | None = None


def installed_version(environment: Mapping[str, str], code: Path) -> Path | None:
    file = environment.get("NIGHTDOKK_UPDATE_STATE")
    return code if file is not None and Path(file).parent == code.parent else None


class UpdateState:
    def __init__(self, file: Path, code: Path) -> None:
        self._address = f"{file.as_uri()}?mode=ro"
        self._code = code
        self._last: PageVersion | None = None
        self._reading = Lock()

    @classmethod
    def reader(
        cls, environment: Mapping[str, str], code: Path, project: Path
    ) -> PageVersionReader | None:
        file = environment.get("NIGHTDOKK_UPDATE_STATE")
        return None if file is None or code == project else cls(Path(file), code).page_version

    def page_version(self) -> PageVersion | None:
        with self._reading:
            try:
                self._last = self._read()
            except (sqlite3.Error, ValueError) as exc:
                _logger.warning("The version of the page cannot be read: %s", exc)
            return self._last

    def _read(self) -> PageVersion | None:
        with closing(sqlite3.connect(self._address, uri=True, timeout=_BUSY_SECONDS)) as conn:
            row = conn.execute("SELECT json FROM state").fetchone()
        state = _State() if row is None else _State.model_validate_json(row[0])
        if state.page is None or state.running != self._code:
            return None
        return PageVersion(state.page.commit, state.page.folder)
