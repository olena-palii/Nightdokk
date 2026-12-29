from datetime import timedelta
from uuid import uuid4

import pytest

from nightdokk.app.container_cleanup import ContainerCleanup
from nightdokk.core.egress import EgressPolicy
from nightdokk.core.ports import ContainerInfo, ContainerSpec
from nightdokk.core.state_machine import SessionState
from support import Lifecycle


def test_a_container_stays_until_its_session_has_read_it(lifecycle: Lifecycle) -> None:
    service, session, execution, _, _ = lifecycle
    cleanup = ContainerCleanup(service)
    service.start(session, "hello")
    execution.lines = ["id\n", "progress\n", "done\n"]

    cleanup.remove_finished()
    assert execution.removed == []

    service.consume_logs(session.id)
    assert service.get_session(session.id).state is SessionState.COMPLETED
    cleanup.remove_finished()
    assert execution.removed == ["1"]
    assert execution.list_managed_containers() == []


def test_a_container_without_a_session_is_discarded_unless_it_is_in_use(
    lifecycle: Lifecycle,
) -> None:
    service, session, execution, _, _ = lifecycle
    service.start(session, "hello")
    owner = uuid4()
    folder = service.artifact_directory(session.id)
    policy = EgressPolicy(frozenset())
    check = execution.start_container(
        ContainerSpec(owner, session.node_id, "image", folder, folder, ("sh",), "x", policy)
    )
    cleanup = ContainerCleanup(service)

    with service.host.in_use.using(owner):
        for unstarted, exited in ((True, False), (False, False), (False, True)):
            execution.unstarted = {check} if unstarted else set()
            execution.exited = {check} if exited else set()
            cleanup.stop_unneeded()
            cleanup.remove_finished()
    assert (execution.discarded, execution.stopped, execution.removed) == ([], [], [])

    cleanup.stop_unneeded()
    assert (execution.discarded, execution.stopped) == ([check], [])


def test_a_check_that_begins_after_the_containers_are_listed_is_left_alone(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, session, execution, _, _ = lifecycle
    owner = uuid4()
    folder = service.artifact_directory(session.id)
    policy = EgressPolicy(frozenset())
    spec = ContainerSpec(owner, session.node_id, "image", folder, folder, ("sh",), "x", policy)
    listed = execution.list_managed_containers
    check = service.host.in_use.using(owner)

    def begin_a_check_first() -> list[ContainerInfo]:
        check.__enter__()
        execution.start_container(spec)
        return listed()

    monkeypatch.setattr(execution, "list_managed_containers", begin_a_check_first)
    ContainerCleanup(service).stop_unneeded()

    assert len(listed()) == 1
    assert execution.discarded == []


def test_abandoned_networks_are_looked_for_again_after_a_failure(
    lifecycle: Lifecycle, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, _, execution, clock, _ = lifecycle
    cleanup = ContainerCleanup(service)

    def refuse() -> None:
        raise RuntimeError("podman rm failed")

    with monkeypatch.context() as patch:
        patch.setattr(execution, "remove_abandoned_networks", refuse)
        cleanup.stop_unneeded()
    assert cleanup.sessions_not_stopped() == frozenset()
    clock.offset += timedelta(seconds=10)
    cleanup.stop_unneeded()

    assert execution.networks_swept == 1
