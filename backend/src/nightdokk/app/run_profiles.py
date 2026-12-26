from uuid import UUID

from pydantic import ValidationError

from nightdokk.core.orchestrator import OrchestratorSpec
from nightdokk.core.ports import SnapshotRepositoryPort


class ProfileUnreadableError(ValueError):
    def __init__(self, cause: LookupError | ValueError) -> None:
        self.error = _one_line(cause)
        super().__init__(f"The run's stored profile could not be read: {self.error}")


def _one_line(cause: LookupError | ValueError) -> str:
    if not isinstance(cause, ValidationError):
        return str(cause)
    return "; ".join(
        ": ".join([*map(str, item["loc"]), item["msg"].removeprefix("Value error, ")])
        for item in cause.errors()
    )


def read_profile(snapshots: SnapshotRepositoryPort, snapshot_id: UUID) -> OrchestratorSpec:
    try:
        snapshot = snapshots.get_snapshot(snapshot_id)
        return OrchestratorSpec.model_validate_json(snapshot.payload_json)
    except (LookupError, ValueError) as exc:
        raise ProfileUnreadableError(exc) from exc
