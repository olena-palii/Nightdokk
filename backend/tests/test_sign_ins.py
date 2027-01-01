import shutil
import sqlite3
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from nightdokk.adapters.sqlite.database import Database, migration_directories
from nightdokk.adapters.sqlite.sign_ins import SqliteSignInRepository
from nightdokk.api.sign_ins import build_sign_ins_router
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.sign_ins import SignIns
from nightdokk.core.models import Session
from nightdokk.core.sign_ins import SignIn
from support import Lifecycle, open_question, younger


class Agents:
    def __init__(self, lifecycle: Lifecycle, stored: tuple[Database, Session]) -> None:
        self.service, self.session, self.node, self.clock, _ = lifecycle
        self.sign_ins = SqliteSignInRepository(stored[0])
        self.folder = self.service.host.storage.workspaces.parent / "sign-ins"
        self.scheduler = LimitScheduler(self.service, self.clock)

    def start(self) -> Session:
        started = self.service.start(self.session, "Work")
        self.session = younger(self.session)
        return started

    def shows(self, agent: Session, *lines: str) -> SignIn:
        self.node.lines = ["id", *lines]
        self.service.consume_logs(agent.id)
        return self.known()

    def known(self) -> SignIn:
        return self.sign_ins.get_sign_in("codex")

    def mark(self, value: str) -> None:
        self.folder.mkdir(exist_ok=True)
        (self.folder / "codex").write_text(f"{value}\n", encoding="utf-8")


def update_agent_starts(database: Database) -> None:
    migrations = sorted(
        path
        for folder in migration_directories()
        for name in ("*_provider_sign_ins.sql", "*_sign_in_tries.sql", "*_start_pace.sql")
        for path in folder.glob(name)
    )
    with database.connect() as conn:
        conn.executescript("DROP TABLE agent_starts; DROP TABLE provider_sign_ins;")
        for migration in migrations:
            conn.executescript(migration.read_text(encoding="utf-8"))


@pytest.fixture
def agents(lifecycle: Lifecycle, stored_session: tuple[Database, Session]) -> Agents:
    return Agents(lifecycle, stored_session)


@pytest.mark.parametrize(
    ("line", "works"),
    [
        ("signed out", False),
        ("progress", True),
        ("wait", True),
        ("quota", True),
        ("done", True),
        ("new shape", None),
    ],
)
def test_an_agent_shows_whether_its_provider_is_signed_in(
    agents: Agents, line: str, works: bool | None
) -> None:
    assert agents.known().works is None
    assert agents.shows(agents.start(), line).works is works


@pytest.mark.parametrize(
    ("earlier", "later", "works"), [("progress", "signed out", False), ("signed out", "done", True)]
)
def test_an_agent_that_started_earlier_never_overrules_a_later_one(
    agents: Agents, earlier: str, later: str, works: bool
) -> None:
    first, second = agents.start(), agents.start()
    assert agents.shows(second, later).works is works
    assert agents.shows(first, earlier).works is works


def test_an_agent_that_goes_on_counts_from_its_new_start(agents: Agents) -> None:
    first, second = agents.start(), agents.start()
    asked = agents.shows(first, "wait")
    agents.shows(second, "signed out")
    question = agents.service.get_session(first.id).question_id
    assert asked.works
    assert question is not None

    agents.service.reply(first.id, question, "Go on")

    assert agents.shows(first, "done").works is True


def test_what_an_agent_showed_outlives_its_session(
    agents: Agents, stored_session: tuple[Database, Session]
) -> None:
    agent = agents.start()
    agents.shows(agent, "signed out")
    with stored_session[0].write() as conn:
        conn.execute("DELETE FROM events")
        conn.execute("DELETE FROM session_actions")
        conn.execute("DELETE FROM sessions WHERE id = ?", (str(agent.id),))

    assert agents.known().is_signed_out


def test_a_sign_out_is_saved_together_with_the_end_it_causes(
    agents: Agents, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(*_: object) -> None:
        raise sqlite3.OperationalError("disk full")

    agent = agents.start()
    with monkeypatch.context() as broken:
        broken.setattr(SqliteSignInRepository, "note_shown", refuse)
        with pytest.raises(sqlite3.OperationalError):
            agents.shows(agent, "signed out")
    assert agents.service.get_session(agent.id).state == "running"

    assert agents.shows(agent, "signed out").is_signed_out
    assert agents.service.get_session(agent.id).state == "paused_limit"


def test_a_sign_in_counts_once_and_only_for_agents_that_started_before_it(agents: Agents) -> None:
    before = agents.start()
    agents.mark("first")
    agents.scheduler.tick()
    assert agents.shows(before, "signed out").may_try

    after = agents.start()
    agents.scheduler.tick()
    LimitScheduler(agents.service, agents.clock).tick()
    assert not agents.shows(after, "signed out").may_try

    agents.mark("second")
    agents.scheduler.tick()
    assert agents.known().may_try
    assert agents.known().is_signed_out


def test_a_sign_in_that_is_read_late_does_not_count_for_a_later_agent(agents: Agents) -> None:
    agents.shows(agents.start(), "progress")
    agents.mark("before the next agent")
    after = agents.start()
    agents.shows(after, "signed out")

    agents.scheduler.tick()

    assert not agents.known().may_try


def test_a_mark_written_while_nightdokk_did_not_run_counts_after_the_start(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session]
) -> None:
    agents = Agents(lifecycle, stored_session)
    agents.shows(agents.start(), "signed out")
    agents.mark("while it was off")
    agents.service.sign_ins.read_marks()
    signed_in = agents.known().signed_in_at
    assert agents.known().may_try

    SignIns(agents.service.host, agents.sign_ins, ["codex"]).read_marks()
    assert agents.known().signed_in_at == signed_in


def test_a_mark_that_cannot_be_read_or_saved_is_tried_again(
    agents: Agents, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def refuse(*_: object) -> None:
        raise sqlite3.OperationalError("disk full")

    agents.shows(agents.start(), "signed out")
    (agents.folder / "codex").mkdir(parents=True)
    agents.scheduler.tick()
    agents.scheduler.tick()
    assert caplog.text.count("The mark of a sign-in to codex is tried again") == 1
    shutil.rmtree(agents.folder / "codex")

    agents.mark("new")
    with monkeypatch.context() as broken:
        broken.setattr(SqliteSignInRepository, "note_mark", refuse)
        agents.scheduler.tick()
    assert not agents.known().may_try

    agents.scheduler.tick()
    assert agents.known().may_try


def test_the_api_names_every_provider_and_whether_it_is_signed_in(agents: Agents) -> None:
    app = FastAPI()
    app.include_router(
        build_sign_ins_router(SignIns(agents.service.host, agents.sign_ins, ["codex", "claude"]))
    )
    unknown = {"provider": "claude", "works": None, "may_try": True}
    agents.shows(agents.start(), "signed out")
    with TestClient(app) as client:
        signed_out = client.get("/api/sign-ins").json()
        agents.mark("new")
        agents.scheduler.tick()
        signed_in = client.get("/api/sign-ins").json()

    assert signed_out == [unknown, {"provider": "codex", "works": False, "may_try": False}]
    assert signed_in == [unknown, {"provider": "codex", "works": False, "may_try": True}]


def test_try_again_counts_as_a_sign_in_and_the_same_mark_does_not_count_after_it(
    agents: Agents,
) -> None:
    app = FastAPI()
    app.include_router(build_sign_ins_router(agents.service.sign_ins))
    agents.mark("old")
    agents.shows(agents.start(), "signed out")
    with TestClient(app) as client:
        assert client.post("/api/sign-ins/codex/try-again").json()["may_try"]
        assert client.post("/api/sign-ins/other/try-again").status_code == 404
    agents.shows(agents.start(), "signed out")

    SignIns(agents.service.host, agents.sign_ins, ["codex"]).read_marks()

    assert not agents.known().may_try


def test_try_again_during_a_running_try_counts_for_the_next_one(agents: Agents) -> None:
    agents.shows(agents.start(), "signed out")
    agents.service.sign_ins.try_again("codex")
    running = agents.start()

    agents.service.sign_ins.try_again("codex")
    agents.shows(running, "signed out")

    assert agents.known().may_try


def test_no_agent_starts_before_an_earlier_sign_in_is_saved(
    agents: Agents, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(*_: object) -> None:
        raise sqlite3.OperationalError("disk full")

    agents.mark("earlier")
    started = len(agents.node.launched)
    with monkeypatch.context() as broken:
        broken.setattr(SqliteSignInRepository, "note_mark", refuse)
        with pytest.raises(sqlite3.OperationalError):
            agents.start()

    assert len(agents.node.launched) == started


def test_agents_that_already_run_during_the_update_keep_their_order(
    agents: Agents, stored_session: tuple[Database, Session]
) -> None:
    newer, older = agents.start(), agents.start()
    agents.shows(newer, "wait")
    agents.service.reply(newer.id, open_question(agents.service, newer.id), "Go on")
    update_agent_starts(stored_session[0])

    agents.shows(newer, "signed out")
    assert agents.shows(older, "progress").is_signed_out
    assert agents.shows(agents.start(), "progress").works


def test_nothing_is_known_of_a_provider_without_an_agent(tmp_path: Path) -> None:
    database = Database(tmp_path / "empty.db")
    database.migrate()
    unknown = SqliteSignInRepository(database).get_sign_in("claude")
    assert (unknown.works, unknown.may_try) == (None, True)
