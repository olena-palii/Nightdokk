from dataclasses import dataclass

from nightdokk.core.flags import FeatureFlags


@dataclass(frozen=True, slots=True)
class HealthStatus:
    status: str
    version: str
    flags: FeatureFlags


class HealthService:
    def __init__(self, *, version: str, flags: FeatureFlags) -> None:
        self._version = version
        self._flags = flags

    def get_health(self) -> HealthStatus:
        return HealthStatus(
            status="ok",
            version=self._version,
            flags=self._flags,
        )
