from datetime import datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from demo.fakes import NOW, FakeClock, FakeConnection, FakeExecutionNode, FakeProvider
from nightdokk.app.background import BackgroundLoop, Jobs
from nightdokk.app.limits import LimitScheduler
from nightdokk.app.node_watch import NodeWatch
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.ports import ContainerInfo
from support import GIT, Lifecycle


class _Node(FakeExecutionNode):
    def __init__(self, answers: bool, lists: bool = True) -> None:
        super().__init__()
        self.answers = answers
        self.lists = lists

    def list_managed_containers(self) -> list[ContainerInfo]:
        if not self.lists:
            raise RuntimeError("The containers cannot be listed")
        return super().list_managed_containers()

    def is_available(self) -> bool:
        return self.answers


def _nothing() -> None:
    return None


@pytest.mark.parametrize(
    ("answers", "lists", "status"),
    [(True, True, "online"), (False, True, "offline"), (True, False, "online")],
)
def test_the_started_app_says_whether_podman_answers(
    tmp_path: Path, answers: bool, lists: bool, status: str
) -> None:
    app = build_app(
        flags=FeatureFlags(),
        database=DatabaseFiles(tmp_path / "dock.db"),
        git_binary=Path(GIT),
        runtime=SessionRuntime(
            connection=FakeConnection(),
            execution=_Node(answers, lists),
            providers={"codex": FakeProvider()},
            storage=SessionStorage(tmp_path / "sessions", tmp_path / "artifacts", 100, 4096),
            image="test-image",
            clock=FakeClock(),
            home=Path("/nonexistent-home"),
        ),
    )
    with TestClient(app) as client:
        (node,) = client.get("/api/nodes").json()

    assert node["status"] == status
    assert datetime.fromisoformat(node["last_heartbeat_at"]) == NOW


def test_every_check_of_podman_saves_what_it_found(lifecycle: Lifecycle) -> None:
    service, _, execution, clock, _ = lifecycle
    saved: list[bool] = []
    loop = BackgroundLoop(
        clock,
        Jobs(
            recover=_nothing,
            scheduler=LimitScheduler(service, clock),
            node=NodeWatch(execution, saved.append),
            refresh_quotas=_nothing,
            keep_database=_nothing,
            fetch_branches=_nothing,
            advance_workflows=_nothing,
            run_checks=_nothing,
            remove_containers=_nothing,
            stop_containers=_nothing,
            carry_out_actions=_nothing,
        ),
    )
    for answers in (True, False, True):
        execution.available = answers
        loop.run_due()
        clock.offset += timedelta(seconds=10)

    assert saved == [True, False, True]
