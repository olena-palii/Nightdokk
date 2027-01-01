from pydantic import ValidationError

from nightdokk.core.models import OrchestratorRun
from nightdokk.core.ports import SnapshotRepositoryPort
from nightdokk.core.run_profile import WORK_STEP, RunProfile, parse_profile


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


def read_profile(snapshots: SnapshotRepositoryPort, run: OrchestratorRun) -> RunProfile:
    try:
        snapshot = snapshots.get_snapshot(run.snapshot_id)
        return parse_profile(snapshot.payload_json, run.current_step_id or WORK_STEP)
    except (LookupError, ValueError) as exc:
        raise ProfileUnreadableError(exc) from exc
