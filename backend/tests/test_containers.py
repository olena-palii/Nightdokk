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


def test_running_containers_are_kept_and_orphans_removed(lifecycle: Lifecycle) -> None:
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

    execution.running = True
    ContainerCleanup(service).remove_finished()
    assert execution.removed == []

    execution.running = False
    ContainerCleanup(service).remove_finished()
    assert execution.removed == [orphan]
