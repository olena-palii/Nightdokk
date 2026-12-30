from pathlib import Path
from tempfile import TemporaryDirectory

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from nightdokk.adapters.sqlite.database import Database
from nightdokk.app.stream_files import SavedLog
from nightdokk.core.models import Session
from support import create_session

LOG = (b"event 0\n", b"text 1\n", b"text 1\n", b"event 3")
ERRORS = (b"Error: gone\n", b"half a line")


class _CutShortError(Exception):
    pass


class _FailingLog(SavedLog):
    written: int | None = None

    def append(self, added: bytes) -> None:
        super().append(added[: self.written])
        if self.written is not None:
            raise _CutShortError


@st.composite
def reads(draw: st.DrawFn) -> tuple[int, tuple[bytes, ...], str]:
    return (
        draw(st.integers(0, len(LOG))),
        tuple(draw(st.lists(st.sampled_from(ERRORS), max_size=1))),
        draw(st.sampled_from(("goes on", "is not saved", "is cut short"))),
    )


def _read(
    folder: Path, session: Session, read: tuple[int, tuple[bytes, ...], str]
) -> tuple[Session, int]:
    lines, errors, end = read
    saved = _FailingLog(folder / "stream.jsonl", folder / "stream.pending")
    saved.open(session)
    known = 0
    output = [*LOG[:lines], *errors]
    for index, raw in enumerate(output):
        if index < session.stream_line_offset:
            continue
        last = index == len(output) - 1
        if last and end == "is cut short":
            saved.written = len(raw) // 2
        size, growth = saved.size(), saved.grows_by(raw, session)
        try:
            saved.save(raw, session)
        except _CutShortError:
            break
        assert saved.size() == size + growth, "the check and the write disagree"
        known = max(known, min(index + 1, lines))
        if raw.startswith(b"event") and not (last and end == "is not saved"):
            session = session.validated_copy(stream_line_offset=index + 1)
    return session, known


@settings(max_examples=5 * settings().max_examples)
@given(stories=st.lists(reads(), max_size=5))
def test_every_saved_line_is_kept_once_and_counted_as_written(
    stories: list[tuple[int, tuple[bytes, ...], str]], session: Session
) -> None:
    with TemporaryDirectory() as name:
        folder, known = Path(name), 0
        for read in [*stories, (len(LOG), (), "goes on")]:
            session, seen = _read(folder, session, read)
            known = max(known, seen)
            saved = (folder / "stream.jsonl").read_bytes().splitlines() if known else []
            agent = [line for line in saved if line.startswith((b"event", b"text"))]
            whole = [line.rstrip(b"\n") for line in LOG]
            assert agent[:known] == whole[:known]


def test_an_unfinished_write_of_the_version_before_is_removed(
    session: Session, tmp_path: Path
) -> None:
    session = session.validated_copy(container_id="1", stream_line_offset=1)
    stream, pending = tmp_path / "stream.jsonl", tmp_path / "stream.pending"
    stream.write_bytes(b"event 0\nevent")
    pending.write_text("1\n1\n8\n", encoding="utf-8")
    saved = SavedLog(stream, pending)

    saved.open(session)
    saved.save(b"event 1\n", session)

    assert stream.read_bytes() == b"event 0\nevent 1\n"


@pytest.fixture(scope="module")
def session(tmp_path_factory: pytest.TempPathFactory) -> Session:
    folder = tmp_path_factory.mktemp("session")
    database = Database(folder / "one.db")
    database.migrate()
    created = create_session(database, folder)
    database.close()
    return created.validated_copy(container_id="1")
