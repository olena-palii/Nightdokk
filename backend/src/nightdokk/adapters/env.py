import os
from collections.abc import Mapping

from nightdokk.adapters.podman import PodmanLimits
from nightdokk.core.flags import FeatureFlags

_LIMIT_VARIABLES = {"cpus": "NIGHTDOKK_SESSION_CPUS", "memory_mb": "NIGHTDOKK_SESSION_MEMORY_MB"}


def load_feature_flags_from_env() -> FeatureFlags:
    return FeatureFlags.from_env_mapping(os.environ)


def _whole_number(name: str, raw: str) -> int:
    if not (raw.isascii() and raw.isdigit()):
        raise ValueError(f"{name} must be a whole number, got {raw!r}")
    return int(raw)


def load_podman_limits_from_env(environment: Mapping[str, str]) -> PodmanLimits:
    return PodmanLimits(
        **{
            field: _whole_number(name, environment[name])
            for field, name in _LIMIT_VARIABLES.items()
            if name in environment
        }
    )
