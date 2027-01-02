from collections.abc import Callable
from datetime import timedelta
from itertools import pairwise

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from demo.fakes import LIMIT_QUESTION, NOW, FakeLimitAsker, FakeProvider
from nightdokk.adapters.sqlite.catalog import SqliteNodeRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.usage import SqliteLimitRepository
from nightdokk.api.limits import build_limits_router
from nightdokk.app.catalog import CatalogService
from nightdokk.app.limit_reader import LimitReader, LimitSource
from nightdokk.core.models import LimitWindow, Session
from nightdokk.core.ports import ProviderPort
from nightdokk.core.provider_limits import LimitQuestion, LimitReading, LimitRequest
from support import Lifecycle, log_readers, run_jobs, session_repositories

FIVE_HOURS = LimitReading("5h", 42.0, NOW + timedelta(hours=3))


class AskedProvider(FakeProvider):
    def limit_question(self) -> LimitQuestion:
        return LIMIT_QUESTION


class Limits:
    def __init__(self, lifecycle: Lifecycle, stored: tuple[Database, Session]) -> None:
        self.service, self.session, self.node, self.clock, _ = lifecycle
        self.database = stored[0]
        self.stored = SqliteLimitRepository(self.database)

    def reader(self, asker: FakeLimitAsker, *names: str) -> LimitReader:
        providers: dict[str, ProviderPort] = {name: AskedProvider() for name in names}
        source = LimitSource(asker, providers, "image")
        return LimitReader(session_repositories(self.database), self.service.host, source)

    def minutes_between_questions(self, reader: LimitReader, asker: FakeLimitAsker) -> list[int]:
        asked_at: list[int] = []
        for minute in range(91):
            before = len(asker.asked)
            reader.tick()
            run_jobs(self.service)
            if len(asker.asked) > before:
                asked_at.append(minute)
            self.clock.offset += timedelta(minutes=1)
        return [later - earlier for earlier, later in pairwise(asked_at)]


@pytest.fixture
def world(lifecycle: Lifecycle, stored_session: tuple[Database, Session]) -> Limits:
    return Limits(lifecycle, stored_session)


def test_the_answer_of_a_provider_is_stored_with_the_time_of_the_question(world: Limits) -> None:
    asker = FakeLimitAsker(FIVE_HOURS, LimitReading("7d", 80.5, None))
    world.reader(asker, "claude").tick()
    run_jobs(world.service)

    (request,) = asker.asked
    assert (request.provider, request.image, request.question) == (
        "claude",
        "image",
        LIMIT_QUESTION,
    )
    assert request.hosts == AskedProvider.api_hosts
    assert [
        (window.provider, window.window_kind, window.remaining_pct, window.resets_at)
        for window in world.stored.list_limits()
    ] == [("claude", "5h", 42.0, NOW + timedelta(hours=3)), ("claude", "7d", 80.5, None)]
    assert {(window.source, window.updated_at) for window in world.stored.list_limits()} == {
        ("provider_telemetry", NOW)
    }


def test_an_idle_provider_is_asked_every_half_hour(world: Limits) -> None:
    asker = FakeLimitAsker()
    assert world.minutes_between_questions(world.reader(asker, "claude"), asker) == [30] * 3


def test_a_provider_with_a_working_agent_is_asked_every_five_minutes(world: Limits) -> None:
    world.service.start(world.session, "hello")
    world.node.lines = ["id\n"]
    asker = FakeLimitAsker()
    reader = world.reader(asker, "claude", "codex")
    for _ in range(31):
        reader.tick()
        for job in [job for job in _jobs(world) if "_ask_each" in repr(job)]:
            job()
        world.clock.offset += timedelta(minutes=1)

    asked = [request.provider for request in asker.asked]
    assert (asked.count("codex"), asked.count("claude")) == (7, 2)


def _jobs(world: Limits) -> list[Callable[[], None]]:
    jobs = log_readers(world.service)
    waiting = [*jobs]
    jobs.clear()
    return waiting


def test_a_provider_is_asked_again_a_minute_after_a_window_resets(world: Limits) -> None:
    asker = FakeLimitAsker(LimitReading("5h", 0.0, NOW + timedelta(minutes=10)))
    assert world.minutes_between_questions(world.reader(asker, "claude"), asker)[:2] == [11, 30]


def test_nothing_is_asked_while_podman_does_not_answer(world: Limits) -> None:
    asker = FakeLimitAsker()
    reader = world.reader(asker, "claude")
    world.node.available = False
    reader.tick()
    run_jobs(world.service)
    assert asker.asked == []

    world.node.available = True
    reader.tick()
    run_jobs(world.service)
    assert len(asker.asked) == 1


@pytest.mark.parametrize("refusal", ["unknown reset", "overloaded"])
def test_a_refusal_without_a_reset_is_followed_by_one_question(world: Limits, refusal: str) -> None:
    asker = FakeLimitAsker()
    reader = world.reader(asker, world.session.provider, "other")
    reader.tick()
    run_jobs(world.service)
    asker.asked.clear()
    world.clock.offset += timedelta(seconds=10)
    world.service.start(world.session, "hello")
    world.node.lines = ["id\n", f"{refusal}\n"]
    world.service.consume_logs(world.session.id)
    for _ in range(3):
        world.clock.offset += timedelta(seconds=10)
        reader.tick()
        run_jobs(world.service)
    assert [request.provider for request in asker.asked] == [world.session.provider]


def test_an_answer_that_names_a_window_twice_is_a_failure(world: Limits) -> None:
    world.reader(FakeLimitAsker(FIVE_HOURS), "claude").tick()
    run_jobs(world.service)
    before = world.stored.list_limits()
    world.clock.offset += timedelta(hours=1)
    twice = FakeLimitAsker(LimitReading("5h", 10.0, None), LimitReading("5h", 90.0, None))
    world.reader(twice, "claude").tick()
    run_jobs(world.service)
    assert world.stored.list_limits() == before


def test_podman_is_checked_on_the_thread_of_the_question(world: Limits) -> None:
    asker = FakeLimitAsker()
    world.node.available = False
    world.reader(asker, "claude").tick()
    world.node.available = True
    run_jobs(world.service)
    assert len(asker.asked) == 1


def test_a_window_the_provider_no_longer_reports_is_forgotten(world: Limits) -> None:
    refusal = LimitWindow(
        provider="claude",
        account_id="default",
        window_kind="5h",
        remaining_pct=0.0,
        resets_at=NOW + timedelta(hours=2),
        source="rate_limit_signal",
        updated_at=NOW,
    )
    other = refusal.validated_copy(provider="codex", source="provider_telemetry")
    used_up = other.validated_copy(provider="claude", window_kind="7d")
    for window in (refusal, other, used_up):
        world.stored.upsert_limit(window)
    world.clock.offset += timedelta(minutes=1)

    class Failing(FakeLimitAsker):
        def ask_limits(self, request: LimitRequest) -> tuple[LimitReading, ...]:
            raise RuntimeError("no answer")

    world.reader(Failing(), "claude").tick()
    run_jobs(world.service)
    assert world.stored.list_limits() == [refusal, used_up, other]

    world.reader(FakeLimitAsker(), "claude").tick()
    run_jobs(world.service)
    assert world.stored.list_limits() == [refusal, other]


def test_a_question_that_takes_long_is_not_asked_twice(world: Limits) -> None:
    asker = FakeLimitAsker()
    reader = world.reader(asker, "claude")
    reader.tick()
    world.clock.offset += timedelta(hours=2)
    reader.tick()
    run_jobs(world.service)
    assert len(asker.asked) == 1


def test_a_provider_that_fails_neither_stops_the_others_nor_is_asked_at_once_again(
    world: Limits,
) -> None:
    class Broken(FakeLimitAsker):
        def ask_limits(self, request: LimitRequest) -> tuple[LimitReading, ...]:
            super().ask_limits(request)
            if request.provider == "claude":
                raise RuntimeError("no answer")
            return (FIVE_HOURS,)

    asker = Broken()
    reader = world.reader(asker, "claude", "codex")
    for _ in range(2):
        reader.tick()
        run_jobs(world.service)

    assert [request.provider for request in asker.asked] == ["claude", "codex"]
    assert [window.provider for window in world.stored.list_limits()] == ["codex"]


def test_a_refusal_during_the_question_is_newer_than_its_answer(world: Limits) -> None:
    refusal = LimitWindow(
        provider="claude",
        account_id="default",
        window_kind="5h",
        remaining_pct=0.0,
        resets_at=NOW + timedelta(hours=2),
        source="rate_limit_signal",
        updated_at=NOW + timedelta(seconds=1),
    )

    class Refusing(FakeLimitAsker):
        def ask_limits(self, request: LimitRequest) -> tuple[LimitReading, ...]:
            world.clock.offset += timedelta(seconds=2)
            world.stored.upsert_limit(refusal)
            return (FIVE_HOURS,)

    world.reader(Refusing(), "claude").tick()
    run_jobs(world.service)
    assert world.stored.list_limits() == [refusal]


def test_a_provider_that_cannot_report_is_never_asked(world: Limits) -> None:
    asker = FakeLimitAsker()
    source = LimitSource(asker, {"codex": FakeProvider()}, "image")
    LimitReader(session_repositories(world.database), world.service.host, source).tick()
    run_jobs(world.service)
    assert asker.asked == []


def test_reading_the_limits_asks_no_provider(world: Limits) -> None:
    asker = FakeLimitAsker(FIVE_HOURS)
    world.reader(asker, "claude").tick()
    run_jobs(world.service)
    app = FastAPI()
    nodes = SqliteNodeRepository(world.database)
    app.include_router(build_limits_router(CatalogService(nodes, world.stored)))

    response = TestClient(app).get("/api/limits")

    assert response.json()[0]["remaining_pct"] == 42
    assert len(asker.asked) == 1
