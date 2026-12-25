from uuid import uuid4

from nightdokk.app.container_cleanup import ContainerCleanup
from nightdokk.core.egress import EgressPolicy
from nightdokk.core.ports import ContainerSpec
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


def test_a_container_without_a_session_is_removed_when_it_is_seen_ended_twice(
    lifecycle: Lifecycle,
) -> None:
    service, session, execution, _, _ = lifecycle
    orphan = execution.start_container(
        ContainerSpec(
            uuid4(),
            session.node_id,
            "image",
            service.artifact_directory(session.id),
            service.artifact_directory(session.id),
            ("provider",),
            "codex",
            egress=EgressPolicy(frozenset()),
        )
    )

    cleanup = ContainerCleanup(service)

    execution.running = True
    cleanup.remove_finished()
    execution.running = False
    cleanup.remove_finished()
    assert execution.removed == []

    cleanup.remove_finished()
    assert execution.removed == [orphan]
