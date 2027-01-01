import json
import sqlite3
from collections.abc import Callable, Generator
from contextlib import contextmanager
from dataclasses import replace
from pathlib import Path
from threading import Event, Thread
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from demo.fakes import FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.adapters.podman import INSTANCE_LABEL, SESSION_LABEL, PodmanLimits
from nightdokk.adapters.podman_commands import PodmanCommands
from nightdokk.adapters.podman_stats import PodmanContainerLoad
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.sessions import SqliteSessionRepository
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.container_load import ContainerCeiling, ContainerReading
from nightdokk.core.flags import FeatureFlags
from nightdokk.features.resource_usage import feature
from nightdokk.features.resource_usage.models import ContainerLoad
from nightdokk.features.resource_usage.service import ResourceUsage
from nightdokk.features.resource_usage.sqlite import SqliteResourceUsageRepository
from support import GIT, create_session

_SECOND = 1_000_000_000


class _Source:
    def __init__(self) -> None:
        self.readings: list[ContainerReading] = []
        self.broken = False
        self.reads = 0

    def ceiling(self) -> ContainerCeiling:
        return ContainerCeiling(2, 4096)

    def read(self) -> list[ContainerReading]:
        self.reads += 1
        if self.broken:
            raise RuntimeError("podman is gone")
        return self.readings


def _reading(session_id: UUID, seconds: int, cpu: float, memory: int) -> ContainerReading:
    return ContainerReading("c1", session_id, int(cpu * _SECOND), seconds * _SECOND, memory)


def _stored(tmp_path: Path) -> tuple[Database, UUID, ResourceUsage, _Source]:
    database = Database(tmp_path / "test.db")
    database.migrate()
    session = create_session(database, tmp_path)
    source = _Source()
    usage = ResourceUsage(SqliteResourceUsageRepository(database), source, lambda: True)
    return database, session.id, usage, source


def _measured(usage: ResourceUsage, session_id: UUID) -> tuple[object, object]:
    resources = usage.of_run(session_id)
    assert resources is not None
    [load] = resources.sessions
    current = None if load.current is None else (load.current.cpu, load.current.memory_bytes)
    return current, (load.peak.cpu, load.peak.memory_bytes)


def test_the_cpu_is_the_share_since_the_sample_before_and_the_peak_stays(tmp_path: Path) -> None:
    database, session_id, usage, source = _stored(tmp_path)
    assert _measured(usage, session_id) == (None, (None, None))

    source.readings = [_reading(session_id, 10, 1.0, 500)]
    usage.sample()
    assert _measured(usage, session_id) == ((None, 500), (None, 500))

    source.readings = [_reading(session_id, 20, 16.0, 900)]
    usage.sample()
    source.readings = [_reading(session_id, 30, 21.0, 700)]
    usage.sample()
    assert _measured(usage, session_id) == ((0.5, 700), (1.5, 900))

    source.readings = []
    usage.sample()
    assert _measured(usage, session_id) == (None, (1.5, 900))
    again = ResourceUsage(SqliteResourceUsageRepository(database), None, lambda: True)
    assert _measured(again, session_id) == (None, (1.5, 900))


def test_a_new_container_of_a_session_starts_without_a_cpu_number(tmp_path: Path) -> None:
    _, session_id, usage, source = _stored(tmp_path)
    source.readings = [_reading(session_id, 10, 8.0, 500)]
    usage.sample()

    source.readings = [replace(_reading(session_id, 20, 9.0, 300), container_id="c2")]
    usage.sample()

    assert _measured(usage, session_id) == ((None, 300), (None, 500))


def test_a_failed_measurement_shows_nothing_now_and_keeps_the_peak(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    _, session_id, usage, source = _stored(tmp_path)
    source.readings = [_reading(session_id, 10, 1.0, 500)]
    usage.sample()

    source.broken = True
    usage.sample()
    usage.sample()

    assert _measured(usage, session_id) == (None, (None, 500))
    assert len(caplog.records) == 1
    source.broken = False
    source.readings = [_reading(session_id, 40, 7.0, 400)]
    usage.sample()
    assert _measured(usage, session_id) == ((None, 400), (None, 500))


def test_a_container_without_a_saved_session_is_not_kept(tmp_path: Path) -> None:
    database, _, usage, source = _stored(tmp_path)
    source.readings = [_reading(uuid4(), 10, 1.0, 500)]

    usage.sample()

    with database.connect() as conn:
        assert conn.execute("SELECT COUNT(*) FROM session_resource_usage").fetchone()[0] == 0


def test_nothing_is_measured_while_no_agent_works(tmp_path: Path) -> None:
    database, _, _, source = _stored(tmp_path)
    usage = ResourceUsage(SqliteResourceUsageRepository(database), source, lambda: False)

    usage.sample()

    assert source.reads == 0


def _podman(
    listed: list[dict[str, object]], stats: str
) -> tuple[list[tuple[str, ...]], PodmanContainerLoad]:
    calls: list[tuple[str, ...]] = []

    def run(arguments: tuple[str, ...]) -> str:
        calls.append(arguments)
        return json.dumps(listed) if arguments[1] == "ps" else stats

    load = PodmanContainerLoad(
        Path("podman"), UUID(int=7), PodmanLimits(cpus=3, memory_mb=4096), PodmanCommands(run=run)
    )
    return calls, load


def test_one_command_measures_all_containers_of_running_sessions() -> None:
    first, second = UUID(int=1), UUID(int=2)
    listed: list[dict[str, object]] = [
        {"Id": "aaa", "Labels": {SESSION_LABEL: str(first)}},
        {"Id": "bbb", "Labels": {SESSION_LABEL: str(second)}},
        {"Id": "proxy", "Labels": {}},
    ]
    calls, load = _podman(listed, "aaa|5|9|1024\nbbb|0|0|0\n")

    assert load.read() == [ContainerReading("aaa", first, 5, 9, 1024)]
    assert load.ceiling() == ContainerCeiling(3, 4096 * 1024 * 1024)
    assert [call[1] for call in calls] == ["ps", "stats"]
    assert f"label={INSTANCE_LABEL}={UUID(int=7)}" in calls[0]
    assert "status=running" in calls[0]
    assert calls[1][-2:] == ("aaa", "bbb")


def test_without_a_session_container_podman_measures_nothing() -> None:
    calls, load = _podman([{"Id": "proxy", "Labels": {}}], "")

    assert load.read() == []
    assert [call[1] for call in calls] == ["ps"]


def _app(root: Path, source: _Source) -> TestClient:
    return TestClient(
        build_app(
            flags=FeatureFlags(),
            database=DatabaseFiles(root / "test.db"),
            git_binary=Path(GIT),
            runtime=SessionRuntime(
                connection=FakeConnection(),
                execution=FakeExecutionNode(),
                providers={"codex": FakeProvider()},
                storage=SessionStorage(root / "sessions", root / "artifacts", 100, 4096),
                image="test-image",
                clock=FakeClock(),
                home=Path("/nonexistent-home"),
                container_load=source,
            ),
        )
    )


def test_a_run_answers_with_its_load(tmp_path: Path) -> None:
    client = _app(tmp_path, _Source())
    database = Database(tmp_path / "test.db")
    with database.write() as conn:
        conn.execute("UPDATE nodes SET name = 'of the app'")
    session = create_session(database, tmp_path)

    answer = client.get(f"/api/runs/{session.id}/resources")

    assert answer.json() == {
        "ceiling": {"cpus": 2, "memory_bytes": 4096},
        "sessions": [
            {
                "session_id": str(session.id),
                "current": None,
                "peak": {"cpu": None, "memory_bytes": None},
            }
        ],
    }
    assert client.get(f"/api/runs/{uuid4()}/resources").status_code == 404


def test_it_measures_while_the_app_is_served(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    started, ended = Event(), Event()

    def run(usage: ResourceUsage, stopped: Event) -> None:
        started.set()
        if stopped.wait(10):
            ended.set()

    monkeypatch.setattr(ResourceUsage, "run", run)

    with _app(tmp_path, _Source()):
        assert started.wait(10)
        assert not ended.is_set()

    assert ended.is_set()


def test_a_step_of_a_workflow_is_not_a_run_of_its_own(tmp_path: Path) -> None:
    database, session_id, usage, _ = _stored(tmp_path)
    run_id = uuid4()
    with database.write() as conn:
        conn.execute(
            """
            INSERT INTO orchestrator_runs
                (id, project_id, node_id, snapshot_id, name, state, created_at, updated_at)
            SELECT ?, project_id, node_id, snapshot_id, 'Run', 'running', created_at, created_at
            FROM sessions
            """,
            (str(run_id),),
        )
        conn.execute("UPDATE sessions SET orchestrator_run_id = ?", (str(run_id),))

    assert usage.of_run(session_id) is None
    resources = usage.of_run(run_id)
    assert resources is not None
    assert [load.session_id for load in resources.sessions] == [session_id]


def test_a_reading_is_not_shown_before_its_peak_is_saved(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, session_id, usage, source = _stored(tmp_path)
    source.readings = [_reading(session_id, 10, 1.0, 500)]
    saving, release = Event(), Event()
    save = SqliteResourceUsageRepository.raise_peaks

    def slow(repository: SqliteResourceUsageRepository, loads: dict[UUID, ContainerLoad]) -> None:
        saving.set()
        assert release.wait(10)
        save(repository, loads)

    monkeypatch.setattr(SqliteResourceUsageRepository, "raise_peaks", slow)
    seen: list[tuple[object, object]] = []
    sampling = Thread(target=usage.sample)
    sampling.start()
    assert saving.wait(10)
    asking = Thread(target=lambda: seen.append(_measured(usage, session_id)))
    asking.start()
    asking.join(0.2)

    release.set()
    sampling.join(10)
    asking.join(10)

    assert seen == [((None, 500), (None, 500))]


def test_a_peak_that_could_not_be_saved_is_not_shown_as_current(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, session_id, usage, source = _stored(tmp_path)
    source.readings = [_reading(session_id, 10, 1.0, 500)]

    def full(repository: SqliteResourceUsageRepository, loads: dict[UUID, ContainerLoad]) -> None:
        raise OSError("disk full")

    monkeypatch.setattr(SqliteResourceUsageRepository, "raise_peaks", full)
    usage.sample()

    assert _measured(usage, session_id) == (None, (None, None))


class _Timed(Event):
    def __init__(self, clock: list[float], waits: int) -> None:
        super().__init__()
        self.asked: list[float] = []
        self._clock = clock
        self._waits = waits

    def wait(self, timeout: float | None = None) -> bool:
        assert timeout is not None
        self.asked.append(timeout)
        self._clock[0] += timeout
        return len(self.asked) > self._waits


def test_samples_start_ten_seconds_apart_however_long_they_take(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, _, usage, _ = _stored(tmp_path)
    clock = [0.0]
    takes = iter([3.0, 14.0, 1.0])

    def sample(usage: ResourceUsage) -> None:
        clock[0] += next(takes)

    monkeypatch.setattr(ResourceUsage, "sample", sample)
    stopped = _Timed(clock, waits=3)

    usage.run(stopped, lambda: clock[0])

    assert stopped.asked == [10, 7, 6, 9]


@pytest.mark.parametrize(
    "ask",
    [SqliteSessionRepository.has_working_session, SqliteSessionRepository.list_running_sessions],
)
def test_asking_which_agents_work_does_not_read_every_session(
    tmp_path: Path, ask: Callable[[SqliteSessionRepository], object]
) -> None:
    database, _, _, _ = _stored(tmp_path)
    connect = database.connect
    statements: list[str] = []

    @contextmanager
    def traced() -> Generator[sqlite3.Connection]:
        with connect() as conn:
            conn.set_trace_callback(statements.append)
            yield conn

    database.connect = traced
    ask(SqliteSessionRepository(database))
    database.connect = connect
    [query] = [statement for statement in statements if "FROM sessions" in statement]

    with connect() as conn:
        plan = [str(row["detail"]) for row in conn.execute(f"EXPLAIN QUERY PLAN {query}")]

    assert any("sessions_by_state" in step for step in plan)
    assert "SCAN sessions" not in plan


def test_the_app_waits_for_the_measurement_without_a_limit_before_it_closes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    order: list[str] = []

    class Sampler(Thread):
        def join(self, timeout: float | None = None) -> None:
            order.append(f"waited {timeout}")
            super().join(timeout)

    close = Database.close

    def closed(database: Database) -> None:
        order.append("closed")
        close(database)

    monkeypatch.setattr(feature, "Thread", Sampler)

    def run(usage: ResourceUsage, stopped: Event) -> None:
        return None

    monkeypatch.setattr(ResourceUsage, "run", run)
    monkeypatch.setattr(Database, "close", closed)

    with _app(tmp_path, _Source()):
        pass

    assert order == ["waited None", "closed"]


def test_a_failure_is_not_logged_again_after_a_time_without_agents(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    database, _, _, source = _stored(tmp_path)
    working = [True]
    usage = ResourceUsage(SqliteResourceUsageRepository(database), source, lambda: working[0])
    source.broken = True
    usage.sample()

    working[0] = False
    usage.sample()
    working[0] = True
    usage.sample()

    assert len(caplog.records) == 1
