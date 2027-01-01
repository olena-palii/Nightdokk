import socket
from collections.abc import Callable
from datetime import timedelta

import pytest

from demo.fakes import NOW, FakeClock, FakeConnection, FakeProvider
from nightdokk.adapters.connection import TlsConnection
from nightdokk.app.connections import ConnectionWatch
from support import Jobs

SECOND = timedelta(seconds=1)


class Watched:
    def __init__(self) -> None:
        self.connection, self.clock, self.jobs = FakeConnection(), FakeClock(), Jobs()
        providers = {"codex": FakeProvider(), "claude": FakeProvider()}
        self.watch = ConnectionWatch(self.connection, providers, self.clock, self.jobs)

    def answer(self) -> None:
        while self.jobs.waiting:
            self.jobs.waiting.pop(0)()

    def pass_time(self, seconds: int) -> None:
        for _ in range(seconds):
            self.clock.offset += SECOND
            self.watch.check(["codex"])
            self.answer()


@pytest.fixture
def watched() -> Watched:
    return Watched()


def test_the_connection_holds_after_one_minute_of_good_checks(watched: Watched) -> None:
    watched.pass_time(60)
    assert not watched.watch.holds("codex")
    watched.pass_time(1)
    assert watched.watch.holds("codex")
    assert not watched.watch.holds("claude")


def test_the_checks_themselves_have_to_cover_the_minute(watched: Watched) -> None:
    watched.pass_time(60)
    watched.clock.offset += 5 * SECOND
    assert not watched.watch.holds("codex")


def test_a_check_without_an_answer_yet_holds_nothing(watched: Watched) -> None:
    watched.pass_time(90)
    watched.clock.offset += 10 * SECOND
    watched.connection.up = False
    watched.watch.check(["codex"])
    assert not watched.watch.check_now("codex")
    assert not watched.watch.holds("codex")
    watched.answer()
    assert not watched.watch.holds("codex")


def test_a_check_right_now_does_not_wait_for_the_next_one(watched: Watched) -> None:
    watched.pass_time(90)
    watched.connection.up = False
    assert watched.watch.check_now("codex")
    assert not watched.watch.holds("codex")
    assert watched.watch.broke_since("codex", watched.clock.now() - SECOND)


def test_a_failed_check_starts_the_minute_again(watched: Watched) -> None:
    watched.pass_time(90)
    watched.connection.up = False
    watched.pass_time(10)
    assert not watched.watch.holds("codex")
    watched.connection.up = True
    watched.pass_time(60)
    assert not watched.watch.holds("codex")
    watched.pass_time(10)
    assert watched.watch.holds("codex")


def test_a_sleep_starts_the_minute_again(watched: Watched) -> None:
    watched.pass_time(90)
    assert watched.watch.holds("codex")
    watched.clock.offset += timedelta(minutes=20)
    assert not watched.watch.holds("codex")
    slept = watched.clock.now() - timedelta(minutes=20)
    watched.pass_time(59)
    assert not watched.watch.holds("codex")
    assert watched.watch.broke_since("codex", slept)
    assert not watched.watch.broke_since("codex", watched.clock.now())
    watched.pass_time(10)
    assert watched.watch.holds("codex")


@pytest.mark.parametrize("seconds", [2, 5, 15, 40, 59, 3600])
@pytest.mark.parametrize("since_the_check", [0, 9])
def test_a_sleep_of_any_length_starts_the_minute_again(
    watched: Watched, seconds: int, since_the_check: int
) -> None:
    watched.pass_time(91 + since_the_check)
    last_output = watched.clock.now()
    assert watched.watch.holds("codex")
    watched.clock.sleep(seconds * SECOND)
    assert not watched.watch.holds("codex")
    watched.pass_time(59)
    assert not watched.watch.holds("codex")
    assert watched.watch.broke_since("codex", last_output)
    watched.pass_time(12)
    assert watched.watch.holds("codex")


def test_checks_that_were_missed_start_the_minute_again(watched: Watched) -> None:
    watched.pass_time(91)
    watched.clock.offset += 30 * SECOND
    assert not watched.watch.holds("codex")
    watched.pass_time(59)
    assert not watched.watch.holds("codex")


@pytest.mark.parametrize("seconds", [2, 15, 24, 40])
@pytest.mark.parametrize("idle", [0, 3600])
def test_a_sleep_between_the_start_of_an_agent_and_the_first_check_is_a_break(
    watched: Watched, seconds: int, idle: int
) -> None:
    if idle:
        watched.pass_time(91)
        watched.clock.offset += idle * SECOND
    watched.watch.note_start("codex")
    last_output = watched.clock.now()
    watched.clock.sleep(seconds * SECOND)
    watched.pass_time(91)
    assert watched.watch.broke_since("codex", last_output)


@pytest.mark.parametrize("idle", [0, 3600])
def test_a_first_check_right_after_the_start_is_no_break(watched: Watched, idle: int) -> None:
    if idle:
        watched.pass_time(91)
        watched.clock.offset += idle * SECOND
    watched.watch.note_start("codex")
    last_output = watched.clock.now()
    assert not watched.watch.holds("codex")
    watched.pass_time(91)
    assert not watched.watch.broke_since("codex", last_output)


def test_a_start_hides_no_break_from_an_agent_that_already_runs(watched: Watched) -> None:
    watched.pass_time(91)
    last_output = watched.clock.now()
    watched.clock.sleep(15 * SECOND)
    watched.watch.note_start("codex")
    watched.pass_time(91)
    assert watched.watch.broke_since("codex", last_output)


def test_a_start_between_two_checks_keeps_the_minute(watched: Watched) -> None:
    watched.pass_time(91)
    watched.watch.note_start("codex")
    assert watched.watch.holds("codex")


def test_slow_answers_do_not_start_the_minute_again(watched: Watched) -> None:
    for _ in range(80):
        watched.clock.offset += SECOND
        watched.watch.check(["codex"])
        if watched.clock.offset.seconds % 11 == 10:
            watched.answer()
    watched.answer()
    assert watched.watch.holds("codex")


def test_a_sleep_during_a_check_starts_the_minute_again(watched: Watched) -> None:
    watched.pass_time(90)
    watched.clock.offset += 10 * SECOND
    watched.watch.check(["codex"])
    watched.clock.offset += timedelta(minutes=20)
    watched.answer()
    assert not watched.watch.holds("codex")


def test_a_break_is_known_only_after_its_time(watched: Watched) -> None:
    watched.pass_time(90)
    later = NOW + 30 * SECOND
    assert not watched.watch.broke_since("codex", later)
    watched.connection.up = False
    watched.pass_time(10)
    assert watched.watch.broke_since("codex", later)
    assert not watched.watch.broke_since("claude", later)


def test_one_check_at_a_time_runs_every_ten_seconds(watched: Watched) -> None:
    for _ in range(30):
        watched.watch.check(["codex", "unknown"])
        watched.clock.offset += SECOND
    assert len(watched.jobs.waiting) == 1
    watched.answer()
    watched.pass_time(20)
    assert watched.connection.asked == ["api.provider.test"] * 3


def test_a_check_that_breaks_counts_as_a_break(
    watched: Watched, monkeypatch: pytest.MonkeyPatch
) -> None:
    def fail(_: str) -> bool:
        raise RuntimeError("no certificates")

    watched.pass_time(90)
    with monkeypatch.context() as patch:
        patch.setattr(watched.connection, "reaches", fail)
        watched.pass_time(10)
        assert not watched.watch.holds("codex")
    watched.pass_time(80)
    assert watched.watch.holds("codex")


def _refused(*_: object) -> socket.socket:
    raise ConnectionRefusedError


def _unknown_host(*_: object) -> socket.socket:
    raise socket.gaierror


def _too_slow(*_: object) -> socket.socket:
    raise TimeoutError


@pytest.mark.parametrize("connect", [_refused, _unknown_host, _too_slow])
def test_a_host_that_cannot_be_reached_is_not_reached(
    monkeypatch: pytest.MonkeyPatch, connect: Callable[..., socket.socket]
) -> None:
    monkeypatch.setattr(socket, "create_connection", connect)
    assert not TlsConnection().reaches("api.provider.test")


def _returns(connected: socket.socket) -> Callable[[object, object], socket.socket]:
    def connect(_: object, __: object) -> socket.socket:
        return connected

    return connect


def test_a_host_that_does_not_speak_tls_is_not_reached(monkeypatch: pytest.MonkeyPatch) -> None:
    ours, theirs = socket.socketpair()
    theirs.sendall(b"HTTP/1.1 302 Found\r\n\r\n")
    monkeypatch.setattr(socket, "create_connection", _returns(ours))
    with theirs:
        assert not TlsConnection().reaches("api.provider.test")
