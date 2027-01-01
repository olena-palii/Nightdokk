import subprocess
from collections.abc import Iterable
from pathlib import Path

from nightdokk.adapters.sqlite.catalog import SqliteProjectRepository
from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.forbidden import ENV_VAR, MESSAGE_ENV
from nightdokk.core.models import OrchestratorRunState, RoundsExhaustedReason, Session
from nightdokk.core.ports import AddedText
from nightdokk.core.secret_search import FoundSecret
from support import GIT, Lifecycle
from test_orchestrator_runner import (
    WORK,
    DirectRun,
    LoggingNode,
    git,
    start_direct_run_in,
)

NOTE = "Invented note: say it without Rocketry."


class FakeSearch:
    def __init__(self, *, ready: bool = True) -> None:
        self.ready = ready

    def is_ready(self) -> bool:
        return self.ready

    def find(self, texts: Iterable[AddedText]) -> list[FoundSecret]:
        return [FoundSecret("a-rule", text.where) for text in texts if "hunter2" in text.text]


class Setup:
    def __init__(self, direct: DirectRun, execution: LoggingNode, repo: Path) -> None:
        self.direct = direct
        self.execution = execution
        self.repo = repo

    def finish_last(self) -> None:
        self.say("done")

    def say(self, *lines: str) -> None:
        self.execution.lines = list(lines)
        self.direct.service.consume_logs(self.direct.runs.step_sessions(self.direct.run.id)[-1].id)

    def tick(self) -> None:
        self.direct.runner.tick()
        self.direct.branches.tick()
        self.direct.runner.tick()

    def branch_exists(self) -> bool:
        name = self.direct.first().branch_name
        out = subprocess.run(
            [GIT, "branch", "--list", name],
            cwd=self.repo,
            check=True,
            capture_output=True,
            text=True,
        ).stdout
        return bool(out.strip())

    def last_prompt(self) -> str:
        return self.execution.launched[-1].command[-1]


def _environment(tmp_path: Path, *, message: bool = True, listed: bool = True) -> dict[str, str]:
    phrases = tmp_path / "phrases.txt"
    note = tmp_path / "message.txt"
    if listed:
        phrases.write_text("Acme Rocket\n", encoding="utf-8")
    if message:
        note.write_text(NOTE + "\n", encoding="utf-8")
    return {ENV_VAR: str(phrases), MESSAGE_ENV: str(note)}


def _setup(
    lifecycle: Lifecycle,
    stored: tuple[Database, Session],
    environment: dict[str, str],
    secrets: FakeSearch | None = None,
) -> Setup:
    execution = LoggingNode()
    execution.secrets = secrets
    direct = start_direct_run_in(lifecycle[0], stored, execution, (WORK, environment))
    repo = SqliteProjectRepository(stored[0]).get_project(stored[1].project_id).repo_path
    return Setup(direct, execution, repo)


def _commit(setup: Setup, name: str, text: str, message: str) -> None:
    workspace = setup.execution.launched[-1].workspace
    (workspace / name).write_text(text, encoding="utf-8")
    git(workspace, "add", name)
    git(workspace, "commit", "-m", message)


def test_a_mention_in_a_commit_message_fetches_nothing_and_sends_the_step_back(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    setup = _setup(lifecycle, stored_session, _environment(tmp_path))
    _commit(setup, "a.txt", "fine\n", "feat: add it, like acme-rocket")
    setup.finish_last()

    setup.tick()

    assert not setup.branch_exists()
    first = setup.direct.first()
    assert first.branch_fetch is not None and first.branch_fetch.kind == "forbidden_mention"
    assert len(setup.execution.launched) == 2
    prompt = setup.last_prompt()
    assert prompt.startswith("Implement it.")
    assert 'Forbidden mention of "Acme Rocket" in the message of commit' in prompt
    assert f"{NOTE}\n</forbidden-mentions>" in prompt
    assert "rewrite your own commits" in prompt.lower()
    assert setup.execution.launched[1].workspace == setup.execution.launched[0].workspace


def test_a_new_agent_hears_of_a_mention_that_came_after_the_failed_checks(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    setup = _setup(lifecycle, stored_session, _environment(tmp_path))
    setup.execution.log = "FAILED test_a"
    _commit(setup, "a.txt", "broken\n", "feat: add it")
    handed_over = git(setup.execution.launched[0].workspace, "rev-parse", "HEAD")
    setup.say("id", "done")
    setup.tick()
    with stored_session[0].write() as conn:
        conn.execute("UPDATE run_commits SET checks_passed = 0")
    setup.tick()
    _commit(setup, "a.txt", "fine\n", "fix: do it like acme-rocket")

    setup.say("forgotten")
    setup.tick()

    assert len(setup.direct.runs.step_sessions(setup.direct.run.id)) == 2
    prompt = setup.last_prompt()
    assert "FAILED test_a" in prompt
    assert 'Forbidden mention of "Acme Rocket" in the message of commit' in prompt
    assert f"already has the commits up to {handed_over}" in prompt
    assert "do not amend, rebase or reset that commit or an earlier one" in prompt
    assert "the commits that are already there" not in prompt
    assert len(setup.direct.runs.list_returns(setup.direct.run.id)) == 1


def test_a_new_agent_is_not_told_to_rewrite_commits_that_were_accepted_since(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    setup = _setup(lifecycle, stored_session, _environment(tmp_path))
    _commit(setup, "a.txt", "fine\n", "feat: add it, like acme-rocket")
    setup.say("id", "done")
    setup.tick()
    workspace = setup.execution.launched[1].workspace
    git(workspace, "commit", "--amend", "-m", "feat: add it")
    accepted = git(workspace, "rev-parse", "HEAD")

    setup.say("forgotten")
    setup.tick()

    assert len(setup.direct.runs.step_sessions(setup.direct.run.id)) == 2
    prompt = setup.last_prompt()
    assert f"already has the commits up to {accepted}" in prompt
    assert "- the commits had a secret or something this repository must not mention" in prompt
    assert "were accepted since then" in prompt
    assert "Rewrite your own commits" not in prompt
    assert "Acme Rocket" not in prompt
    assert len(setup.direct.runs.list_returns(setup.direct.run.id)) == 1


def test_the_rewritten_history_is_fetched_and_the_run_goes_on(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    setup = _setup(lifecycle, stored_session, _environment(tmp_path))
    _commit(setup, "a.txt", "fine\n", "feat: add it, like acme-rocket")
    setup.finish_last()
    setup.tick()

    workspace = setup.execution.launched[1].workspace
    git(workspace, "commit", "--amend", "-m", "feat: add it")
    setup.finish_last()
    setup.tick()

    assert setup.branch_exists()
    second = setup.direct.runs.step_sessions(setup.direct.run.id)[1]
    assert second.branch_fetch is not None and second.branch_fetch.kind == "fetched"
    assert len(setup.execution.launched) == 2


def test_an_added_line_and_a_file_name_are_named_with_their_place(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    setup = _setup(lifecycle, stored_session, _environment(tmp_path))
    _commit(setup, "AcmeRocket_notes.txt", "fine\nsee Acme_Rocket here\n", "feat: add notes")
    setup.finish_last()

    setup.tick()

    prompt = setup.last_prompt()
    assert "in the name of AcmeRocket_notes.txt (commit" in prompt
    assert "in AcmeRocket_notes.txt:2 (commit" in prompt
    assert not setup.branch_exists()


def test_without_a_list_nothing_changes(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    setup = _setup(lifecycle, stored_session, _environment(tmp_path, listed=False))
    _commit(setup, "a.txt", "Acme Rocket\n", "feat: Acme Rocket")
    setup.finish_last()
    setup.tick()
    assert setup.branch_exists()
    assert len(setup.execution.launched) == 1


def test_the_fallback_message_is_sent_when_the_message_file_is_missing(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    setup = _setup(lifecycle, stored_session, _environment(tmp_path, message=False))
    _commit(setup, "a.txt", "fine\n", "feat: Acme Rocket")
    setup.finish_last()

    setup.tick()

    advice = "Rewrite the text without it.\n</forbidden-mentions>"
    assert advice in setup.last_prompt()


def test_an_agent_that_keeps_the_mention_fails_the_run_after_the_round_cap(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    setup = _setup(lifecycle, stored_session, _environment(tmp_path))
    _commit(setup, "a.txt", "fine\n", "feat: Acme Rocket")
    for _ in range(7):
        setup.finish_last()
        setup.tick()

    run = setup.direct.runs.get_run(setup.direct.run.id)
    assert run.state == OrchestratorRunState.FAILED
    assert isinstance(run.failure, RoundsExhaustedReason)
    assert run.failure.rounds == 7
    assert run.failure.cause == "forbidden_mention"
    assert len(setup.execution.launched) == 7
    assert not setup.branch_exists()


def test_the_prompt_never_holds_more_than_the_matched_phrase(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    environment = _environment(tmp_path)
    Path(environment[ENV_VAR]).write_text("Acme Rocket\nOther Secret\n", encoding="utf-8")
    setup = _setup(lifecycle, stored_session, environment)
    _commit(setup, "a.txt", "fine\n", "feat: Acme Rocket")
    setup.finish_last()

    setup.tick()

    assert "Other Secret" not in setup.last_prompt()


def test_a_failed_agent_whose_commits_are_refused_fails_the_run(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    setup = _setup(lifecycle, stored_session, _environment(tmp_path))
    _commit(setup, "a.txt", "fine\n", "feat: Acme Rocket")
    setup.execution.lines = ["failure"]
    setup.direct.service.consume_logs(setup.direct.first().id)

    setup.tick()

    assert setup.direct.runs.get_run(setup.direct.run.id).state == OrchestratorRunState.FAILED
    assert len(setup.execution.launched) == 1
    assert not setup.branch_exists()


def test_a_secret_goes_back_to_the_agent_and_never_reaches_the_project(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    environment = _environment(tmp_path, listed=False)
    setup = _setup(lifecycle, stored_session, environment, FakeSearch())
    _commit(setup, "a.txt", "one\nhunter2\n", "feat: add it")
    _commit(setup, "a.txt", "one\n", "fix: take it out")
    setup.finish_last()

    setup.tick()

    assert not setup.branch_exists()
    assert "A secret (a-rule) in a.txt:2 (commit" in setup.last_prompt()
    assert "hunter2" not in setup.last_prompt()

    git(setup.execution.launched[1].workspace, "reset", "--hard", "HEAD~2")
    _commit(setup, "a.txt", "one\n", "feat: add it")
    setup.finish_last()
    setup.tick()
    assert setup.branch_exists()


def test_a_mention_and_a_secret_are_told_together(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    setup = _setup(lifecycle, stored_session, _environment(tmp_path), FakeSearch())
    _commit(setup, "a.txt", "hunter2\n", "feat: Acme Rocket")
    setup.finish_last()

    setup.tick()

    assert 'Forbidden mention of "Acme Rocket"' in setup.last_prompt()
    assert "A secret (a-rule) in a.txt:1" in setup.last_prompt()


def test_commits_wait_while_the_search_is_not_installed(
    lifecycle: Lifecycle, stored_session: tuple[Database, Session], tmp_path: Path
) -> None:
    search = FakeSearch(ready=False)
    environment = _environment(tmp_path, listed=False)
    setup = _setup(lifecycle, stored_session, environment, search)
    _commit(setup, "a.txt", "fine\n", "feat: add it")
    setup.finish_last()

    setup.tick()
    assert not setup.branch_exists()
    assert setup.direct.first().branch_fetch is None
    assert setup.direct.runs.get_run(setup.direct.run.id).state == OrchestratorRunState.RUNNING

    search.ready = True
    setup.tick()
    assert setup.branch_exists()
